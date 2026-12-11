import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../core/prisma/prisma.service';
import { EducacionIntakeService } from './educacion-intake.service';
import { normalizeEducacionStage } from './educacion-stages';
import { recordTouch, type TouchChannel } from './educacion-touch';

/** Últimos 9 dígitos: así se reconoce un número con o sin +51 (la misma regla que la vinculación). */
export function phoneKey(phone?: string | null): string | null {
  const digits = String(phone ?? '').replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : null;
}

type Category = 'ca' | 'ep' | 'general';

export type ImportRow = {
  phone?: string; name?: string; last_name?: string; email?: string;
  category?: string; course?: string; sede?: string;
};

@Injectable()
export class EducacionLeadEntryService {
  constructor(private readonly prisma: PrismaService, private readonly intake: EducacionIntakeService) {}

  /** Persona de ONE con ese número (y sus ciclos abiertos), o null. */
  async lookup(phone: string) {
    const key = phoneKey(phone);
    if (!key) throw new BadRequestException('Escribe un teléfono de al menos 9 dígitos');
    const person = await this.findPerson(key);
    if (!person) return { person: null, cycles: [] };
    const cycles = await this.prisma.educacionOpportunity.findMany({
      where: { personId: person.id, closedAt: null },
      orderBy: { createdAt: 'desc' },
      select: { id: true, interestCourse: true, interestSede: true, stageSlug: true, advisorEmail: true, category: true },
    });
    return {
      person: { id: person.id, name: person.name, last_name: person.lastName, phone: person.phone },
      cycles: cycles.map(cycle => ({
        id: cycle.id, course: cycle.interestCourse, sede: cycle.interestSede, category: cycle.category,
        stage_slug: normalizeEducacionStage(cycle.stageSlug), advisor_email: cycle.advisorEmail,
      })),
    };
  }

  /**
   * Asesor añade un lead por teléfono. Si ya hay un ciclo abierto de ese curso, registra el toque en él.
   * Si la persona existe con otro curso, abre otro ciclo del mismo lead (mismo asesor). Si no existe, la crea.
   */
  async add(input: {
    phone: string; name?: string; lastName?: string; email?: string; category: Category;
    course?: string; sede?: string; channel: TouchChannel;
  }, actorEmail: string) {
    const key = phoneKey(input.phone);
    if (!key) throw new BadRequestException('Escribe un teléfono de al menos 9 dígitos');
    const person = await this.findPerson(key);
    const course = input.course?.trim() || undefined;
    if (person) {
      const open = await this.prisma.educacionOpportunity.findMany({
        where: { personId: person.id, closedAt: null },
        orderBy: { createdAt: 'desc' },
        select: { id: true, interestCourse: true, advisorEmail: true },
      });
      const same = open.find(cycle => !course || !cycle.interestCourse
        || cycle.interestCourse.trim().toLowerCase() === course.toLowerCase());
      if (same) {
        const touch = await this.prisma.$transaction(tx => recordTouch(tx, {
          opportunityId: same.id, channel: input.channel, platform: 'manual', actorEmail, notes: 'Añadido desde ONE',
        }));
        return { action: 'touch' as const, opportunity_id: same.id, touch };
      }
      // Un asesor por lead: el ciclo nuevo hereda el de los demás ciclos abiertos.
      const advisor = open.find(cycle => cycle.advisorEmail)?.advisorEmail ?? actorEmail;
      const created = await this.create({ ...input, course }, advisor, true);
      return { action: 'new_cycle' as const, opportunity_id: created.opportunity.id };
    }
    const created = await this.create({ ...input, course }, actorEmail, false);
    return { action: 'new_lead' as const, opportunity_id: created.opportunity.id };
  }

  /** Coordinador: importa filas. Un número que ya existe en ONE se ignora; los nuevos quedan sin asesor (para repartir). */
  async import(rows: ImportRow[]) {
    const result = { created: 0, skipped_existing: 0, invalid: [] as Array<{ row: number; reason: string }> };
    const seen = new Set<string>();
    for (const [index, row] of rows.entries()) {
      const line = index + 2; // fila 1 = encabezados
      const key = phoneKey(row.phone);
      if (!key) { result.invalid.push({ row: line, reason: 'Teléfono inválido' }); continue; }
      if (!row.name?.trim()) { result.invalid.push({ row: line, reason: 'Falta el nombre' }); continue; }
      if (seen.has(key) || await this.findPerson(key)) { result.skipped_existing += 1; seen.add(key); continue; }
      seen.add(key);
      await this.intake.ingestCapture({
        sourceChannel: 'manual',
        externalId: `import:${key}`,
        category: toCategory(row.category),
        name: row.name.trim(), lastName: row.last_name?.trim() || undefined,
        phone: row.phone!.trim(), email: row.email?.trim() || undefined,
        interestCourse: row.course?.trim() || undefined, interestSede: row.sede?.trim() || undefined,
        sourceLabel: 'Importación',
        advisorEmail: null,
      });
      result.created += 1;
    }
    return result;
  }

  private create(input: {
    phone: string; name?: string; lastName?: string; email?: string; category: Category; course?: string; sede?: string;
  }, advisorEmail: string, forceNewCycle: boolean) {
    return this.intake.ingestCapture({
      sourceChannel: 'manual',
      externalId: `asesor:${randomUUID()}`,
      category: input.category,
      name: input.name?.trim() || undefined, lastName: input.lastName?.trim() || undefined,
      phone: input.phone.trim(), email: input.email?.trim() || undefined,
      interestCourse: input.course, interestSede: input.sede?.trim() || undefined,
      sourceLabel: 'Añadido por asesor',
      advisorEmail,
      forceNewCycle,
    });
  }

  private async findPerson(key: string) {
    const [row] = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "EducacionPerson"
      WHERE right(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 9) = ${key}
      ORDER BY "createdAt" ASC LIMIT 1`;
    return row ? this.prisma.educacionPerson.findUnique({ where: { id: row.id } }) : null;
  }
}

export function toCategory(value?: string | null): Category {
  const text = String(value ?? '').trim().toLowerCase();
  return text === 'ca' || text === 'ep' ? text : 'general';
}
