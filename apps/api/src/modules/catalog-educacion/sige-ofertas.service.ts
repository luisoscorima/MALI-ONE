import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { createConnection, type RowDataPacket } from 'mysql2/promise';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { isBackgroundProcess } from '../../core/process-role';
import { horarioSinEdad, ofertaCodigo, SIGE_OFERTAS_SQL } from './sige-ofertas';

type SigeRow = RowDataPacket & {
  id: number; cursoId: number; curso: string; sedeId: number | null; sede: string | null; periodo: string;
  edad: string | null; horario: string | null; docente: string | null;
  fechaInicio: string; fechaFin: string; matriculados: number | null; cupos: number | null;
};

const day = (value: string) => new Date(`${value.slice(0, 10)}T00:00:00Z`);

/** Copia de SIGE las ofertas vigentes de Cursos de Arte. En SIGE solo se lee (sesión READ ONLY). */
@Injectable()
export class SigeOfertasService {
  private readonly logger = new Logger(SigeOfertasService.name);
  private running = false;

  constructor(private readonly prisma: PrismaService) {}

  private config() {
    const host = process.env.SIGE_MYSQL_HOST?.trim();
    const password = process.env.SIGE_MYSQL_PASSWORD;
    if (!host || !password) return null;
    return {
      host, password, port: Number(process.env.SIGE_MYSQL_PORT || 3306),
      user: process.env.SIGE_MYSQL_USER?.trim() || 'usuariomigracion2',
      database: process.env.SIGE_MYSQL_DATABASE?.trim() || 'sige2',
    };
  }

  @Cron('0 */15 * * * *')
  async cronSync() {
    if (!isBackgroundProcess() || !this.config()) return;
    try {
      await this.sync();
    } catch (err) {
      this.logger.warn(`Ofertas SIGE: ${err instanceof Error ? err.message : err}`);
    }
  }

  async sync() {
    const config = this.config();
    if (!config) throw new ServiceUnavailableException('Falta configurar la conexión a SIGE (SIGE_MYSQL_HOST y SIGE_MYSQL_PASSWORD)');
    if (this.running) return { skipped: true, reason: 'en_curso' };
    this.running = true;
    try {
      const conn = await createConnection({ ...config, connectTimeout: 10_000, dateStrings: true });
      let rows: SigeRow[];
      try {
        await conn.query('SET SESSION TRANSACTION READ ONLY');
        [rows] = await conn.query<SigeRow[]>(SIGE_OFERTAS_SQL);
      } finally {
        await conn.end();
      }
      // Sin filas es más probable un fallo de SIGE que cero ofertas: no se da de baja nada.
      if (!rows.length) return { skipped: true, reason: 'sige_sin_filas' };
      return await this.apply(rows);
    } finally {
      this.running = false;
    }
  }

  private async apply(rows: SigeRow[]) {
    const now = new Date();
    const [cursos, sedes, existing] = await Promise.all([
      this.prisma.educacionCatalogCurso.findMany({ where: { sigeCursoId: { not: null } }, select: { id: true, sigeCursoId: true } }),
      this.prisma.educacionCatalogSede.findMany({ where: { sigeSedeId: { not: null } }, select: { id: true, sigeSedeId: true } }),
      this.prisma.educacionCatalogOferta.findMany({
        select: { sigeId: true, cursoId: true, sedeId: true, horario: true, edad: true, docente: true, periodo: true,
          matriculados: true, libres: true, vigente: true, fechaInicio: true, fechaFin: true },
      }),
    ]);
    const cursoBySige = new Map(cursos.map(row => [row.sigeCursoId, row.id]));
    const sedeBySige = new Map(sedes.map(row => [row.sigeSedeId, row.id]));
    const known = new Map(existing.map(row => [row.sigeId, row]));
    const created: Prisma.EducacionCatalogOfertaCreateManyInput[] = [];
    let updated = 0;
    for (const row of rows) {
      const edad = row.edad?.trim() || null;
      const data = {
        sigeCursoId: row.cursoId, sigeSedeId: row.sedeId, cursoNombre: row.curso.trim(), sedeNombre: row.sede?.trim() || null,
        cursoId: cursoBySige.get(row.cursoId) ?? null, sedeId: row.sedeId == null ? null : sedeBySige.get(row.sedeId) ?? null,
        periodo: row.periodo.trim(), edad, horario: horarioSinEdad(row.horario ?? '', edad), docente: row.docente?.trim() || null,
        fechaInicio: day(row.fechaInicio), fechaFin: day(row.fechaFin),
        matriculados: Number(row.matriculados ?? 0), libres: Number(row.cupos ?? 0), vigente: true, syncedAt: now,
      };
      const before = known.get(row.id);
      if (!before) { created.push({ sigeId: row.id, ...data }); continue; }
      const same = before.cursoId === data.cursoId && before.sedeId === data.sedeId && before.horario === data.horario
        && before.edad === data.edad && before.docente === data.docente && before.periodo === data.periodo
        && before.matriculados === data.matriculados && before.libres === data.libres && before.vigente
        && before.fechaInicio.getTime() === data.fechaInicio.getTime() && before.fechaFin.getTime() === data.fechaFin.getTime();
      if (same) continue;
      await this.prisma.educacionCatalogOferta.update({ where: { sigeId: row.id }, data });
      updated += 1;
    }
    if (created.length) await this.prisma.educacionCatalogOferta.createMany({ data: created, skipDuplicates: true });
    const { count: closed } = await this.prisma.educacionCatalogOferta.updateMany({
      where: { vigente: true, sigeId: { notIn: rows.map(row => row.id) } }, data: { vigente: false },
    });
    // syncedAt marca la última lectura buena aunque nada haya cambiado.
    await this.prisma.educacionCatalogOferta.updateMany({ where: { vigente: true }, data: { syncedAt: now } });
    return { total: rows.length, created: created.length, updated, closed };
  }

  async list(params: { sedeId?: string; periodo?: string }) {
    const rows = await this.prisma.educacionCatalogOferta.findMany({
      // fechaFin: si SIGE no conecta, la copia no sigue ofreciendo horarios que ya terminaron (fecha de Lima).
      where: { vigente: true, fechaFin: { gte: day(new Date(Date.now() - 5 * 3600000).toISOString()) }, ...(params.sedeId ? { sedeId: params.sedeId } : {}), ...(params.periodo ? { periodo: params.periodo } : {}) },
      orderBy: [{ fechaInicio: 'asc' }, { cursoNombre: 'asc' }, { horario: 'asc' }],
      include: {
        curso: { select: { nombre: true, codigo: true, area: { select: { codigo: true } } } },
        sede: { select: { nombre: true, slug: true } },
      },
    });
    const last = await this.prisma.educacionCatalogOferta.aggregate({ _max: { syncedAt: true } });
    return {
      syncedAt: last._max.syncedAt, enabled: Boolean(this.config()),
      items: rows.map(row => ({
        id: row.id, sigeId: row.sigeId, periodo: row.periodo, edad: row.edad, horario: row.horario, docente: row.docente,
        fechaInicio: row.fechaInicio.toISOString().slice(0, 10), fechaFin: row.fechaFin.toISOString().slice(0, 10),
        matriculados: row.matriculados, libres: row.libres,
        cursoId: row.cursoId, curso: row.curso?.nombre ?? row.cursoNombre,
        sedeId: row.sedeId, sede: row.sede?.nombre ?? row.sedeNombre,
        codigo: ofertaCodigo({ linea: row.curso?.area?.codigo, curso: row.curso?.codigo, sedeSlug: row.sede?.slug, fechaInicio: row.fechaInicio }),
      })),
    };
  }
}
