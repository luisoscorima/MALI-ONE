import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../core/prisma/prisma.service';
import { EducacionIntakeService } from './educacion-intake.service';
import { limaDayKey, normalizeEducacionStage } from './educacion-stages';
import { canTouchCycle, recordTouch, type TouchChannel } from './educacion-touch';
import { findPersonIdsByPhone, phoneKey } from './educacion-person-phone';

export { phoneKey };

type Category = 'ca' | 'ep' | 'general';

export type ImportRow = {
  phone?: string; name?: string; last_name?: string; email?: string;
  category?: string; course?: string; sede?: string; source?: string;
};

@Injectable()
export class EducacionLeadEntryService {
  constructor(private readonly prisma: PrismaService, private readonly intake: EducacionIntakeService) {}

  /** Persona de ONE con ese número (y sus ciclos abiertos), o null. */
  async lookup(phone: string, actorEmail = '') {
    const key = phoneKey(phone);
    if (!key) throw new BadRequestException('Escribe un teléfono de al menos 9 dígitos');
    const person = await this.findPerson(key);
    if (!person) return { person: null, cycles: [] };
    const cycles = await this.prisma.educacionOpportunity.findMany({
      where: { personId: person.id, closedAt: null },
      orderBy: { createdAt: 'desc' },
      select: { id: true, interestCourse: true, interestSede: true, stageSlug: true, advisorEmail: true, nextActionOwnerEmail: true, category: true },
    });
    const absent = new Set((await this.prisma.educacionAdvisorAvailability.findMany({
      where: { dayKey: limaDayKey(), available: false }, select: { advisorEmail: true },
    })).map(r => r.advisorEmail.toLowerCase()));
    return {
      person: { id: person.id, name: person.name, last_name: person.lastName, phone: person.phone },
      cycles: cycles.map(cycle => ({
        can_touch: canTouchCycle(cycle, actorEmail, absent),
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
    course?: string; sede?: string; channel: TouchChannel; source?: string;
  }, actorEmail: string) {
    const key = phoneKey(input.phone);
    if (!key) throw new BadRequestException('Escribe un teléfono de al menos 9 dígitos');
    const person = await this.findPerson(key);
    const course = input.course?.trim() || undefined;
    if (person) {
      const open = await this.prisma.educacionOpportunity.findMany({
        where: { personId: person.id, category: input.category, closedAt: null },
        orderBy: { createdAt: 'desc' },
        select: { id: true, interestCourse: true },
      });
      if (!course && open.length > 1) throw new BadRequestException('Indica el curso para identificar el ciclo.');
      const same = open.find(cycle => cycle.interestCourse?.trim().toLowerCase() === course?.toLowerCase())
        ?? open.find(cycle => !course || !cycle.interestCourse);
      if (same) {
        const touch = await this.prisma.$transaction(tx => recordTouch(tx, {
          opportunityId: same.id, channel: input.channel, platform: 'manual', actorEmail, requireOwner: true, notes: 'Añadido desde ONE',
        }));
        return { action: 'touch' as const, opportunity_id: same.id, touch };
      }
      const { opportunity } = await this.create({ ...input, course, source: await this.sourceSlug(input.source) }, actorEmail, true);
      return { action: 'new_cycle' as const, opportunity_id: opportunity.id, advisor_email: opportunity.advisor_email };
    }
    const { opportunity } = await this.create({ ...input, course, source: await this.sourceSlug(input.source) }, actorEmail, false);
    return { action: 'new_lead' as const, opportunity_id: opportunity.id, advisor_email: opportunity.advisor_email };
  }

  /** Coordinador: importa filas. Un número que ya existe en ONE se ignora; los nuevos quedan sin asesor (para repartir). */
  async import(rows: ImportRow[]) {
    const result = { created: 0, skipped_existing: 0, invalid: [] as Array<{ row: number; reason: string }> };
    const sources = await this.prisma.educacionLeadSource.findMany();
    const seen = new Set<string>();
    for (const [index, row] of rows.entries()) {
      const line = index + 2; // fila 1 = encabezados
      const key = phoneKey(row.phone);
      if (!key) { result.invalid.push({ row: line, reason: 'Teléfono inválido' }); continue; }
      if (!row.name?.trim()) { result.invalid.push({ row: line, reason: 'Falta el nombre' }); continue; }
      if (!['', 'ca', 'ep', 'general'].includes(row.category?.trim().toLowerCase() ?? '')) {
        result.invalid.push({ row: line, reason: `Programa desconocido: «${row.category!.trim()}». Usa ca, ep o general` });
        continue;
      }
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
        leadSource: matchSource(row.source, sources),
        advisorEmail: null,
      });
      result.created += 1;
    }
    return result;
  }

  private create(input: {
    phone: string; name?: string; lastName?: string; email?: string; category: Category; course?: string; sede?: string;
    source?: string;
  }, advisorEmail: string, forceNewCycle: boolean) {
    return this.intake.ingestCapture({
      sourceChannel: 'manual',
      externalId: `asesor:${randomUUID()}`,
      category: input.category,
      name: input.name?.trim() || undefined, lastName: input.lastName?.trim() || undefined,
      phone: input.phone.trim(), email: input.email?.trim() || undefined,
      interestCourse: input.course, interestSede: input.sede?.trim() || undefined,
      sourceLabel: 'Añadido por asesor',
      leadSource: input.source,
      advisorEmail,
      forceNewCycle,
    });
  }

  private async sourceSlug(value?: string) {
    return value?.trim() ? matchSource(value, await this.prisma.educacionLeadSource.findMany()) : undefined;
  }

  private async findPerson(key: string) {
    const [id] = await findPersonIdsByPhone(this.prisma, key, 1);
    return id ? this.prisma.educacionPerson.findUnique({ where: { id } }) : null;
  }
}

export function toCategory(value?: string | null): Category {
  const text = String(value ?? '').trim().toLowerCase();
  return text === 'ca' || text === 'ep' ? text : 'general';
}

/** Fuente escrita por el asesor o en el archivo: se acepta el código o el nombre; si no existe, «Sin dato». */
export function matchSource(value: string | null | undefined, sources: Array<{ slug: string; label: string }>) {
  const wanted = value?.trim().toLowerCase();
  if (!wanted) return undefined;
  const fold = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return sources.find(s => s.slug === wanted || fold(s.label) === fold(wanted))?.slug ?? 'sin_dato';
}
