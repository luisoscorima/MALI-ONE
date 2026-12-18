import { initialAdvisor, lockProgram } from './educacion-advisor';
import { EducacionWaQueueService } from './educacion-wa-queue.service';
import {
  BadRequestException,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../../core/prisma/prisma.service';
import { normalizeEducacionStage } from './educacion-stages';
import { resolvePersonBySignals, type PersonSignals } from './educacion-person-identity';
import { joinFamily } from './educacion-family.service';
import { EducacionCaptacionService } from './educacion-captacion.service';

export type IntakeCaptureInput = {
  sourceChannel: 'widget' | 'meta' | 'tiktok' | 'web' | 'manual' | 'prospectia' | 'wa_mirror' | 'anura';
  /** ID estable del origen; reintentos con el mismo ID no duplican ciclo. */
  externalId: string;
  category?: 'ca' | 'ep' | 'general';
  name?: string;
  lastName?: string;
  phone?: string;
  email?: string;
  interestCourse?: string;
  interestSede?: string;
  /** Otras opciones comparadas (mismo ciclo). */
  interestOptions?: Array<{ course?: string; sede?: string }>;
  /** Beneficiario distinto del contacto. */
  beneficiary?: {
    name?: string;
    lastName?: string;
    phone?: string;
    email?: string;
    documentId?: string;
  };
  /** Si true, fuerza un ciclo nuevo aunque haya uno abierto (otra decisión de matrícula). */
  forceNewCycle?: boolean;
  sourceLabel?: string;
  /** Fuente elegida por el asesor o columna «fuente» del archivo importado (EducacionLeadSource.slug). */
  leadSource?: string;
  payload?: Record<string, unknown>;
  advisorEmail?: string | null;
  waCycleId?: number;
  /** Programa del ciclo en mali-whatsapp (ca, ep, norte, centro, sur). */
  waProgram?: string;
  /** phone_number_id de la línea por la que llegó: el asesor debe poder abrirla. */
  waLine?: string;
  waContactId?: number;
  /** Más señales para reconocer al contacto (WhatsApp sin teléfono, Prospectia, DNI). */
  documentId?: string;
  waUserId?: string;
  waUsername?: string;
  prospectiaContactId?: string;
};

/** «Pintura», «PINTURA » y «pintúra» son el mismo curso. */
const foldCourse = (value?: string | null) =>
  (value ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/**
 * Ciclo abierto al que se une una llegada de la misma persona y línea: el del mismo curso o, si alguno de los dos
 * no tiene curso, el que falta definir. Otro curso = otro ciclo (null).
 */
export function matchOpenCycle<T extends { interestCourse: string | null }>(open: T[], course?: string | null): T | null {
  const wanted = foldCourse(course);
  if (!wanted) return open[0] ?? null;
  return open.find(cycle => foldCourse(cycle.interestCourse) === wanted)
    ?? open.find(cycle => !foldCourse(cycle.interestCourse)) ?? null;
}

@Injectable()
export class EducacionIntakeService {
  private readonly logger = new Logger(EducacionIntakeService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly captacion?: EducacionCaptacionService,
    @Optional() private readonly waQueue?: EducacionWaQueueService,
  ) {}

  /**
   * Alta atómica e idempotente: captura → persona → ciclo «Por contactar» + pendiente primer contacto.
   * Reintentos con el mismo (sourceChannel, externalId) reutilizan el mismo pendiente.
   */
  async ingestCapture(input: IntakeCaptureInput, family?: { contactId: string; memberId?: string }) {
    const sourceChannel = String(input.sourceChannel ?? '').trim();
    const externalId = String(input.externalId ?? '').trim();
    if (!sourceChannel || !externalId) {
      throw new BadRequestException('sourceChannel y externalId son obligatorios');
    }
    const phone = input.phone?.trim() || null;
    const email = input.email?.trim().toLowerCase() || null;
    if (!phone && !email && !input.forceNewCycle) {
      // Permitimos capturas solo con externalId (p.ej. Meta sin teléfono legible) → revisión.
    }

    const leadSource = input.leadSource?.trim() || undefined;
    const directory = await this.waQueue?.advisorDirectory().catch(() => []) ?? [];
    const waArrival = sourceChannel === 'wa_mirror' && !input.forceNewCycle;
    const result = await this.prisma.$transaction(async (tx) => {
      // El enlace previo (linkCycle), el outbox y su reintento pueden concurrir.
      // Compartimos el bloqueo de linkCycle hasta que queden guardados ciclo y llegada.
      if (waArrival) await tx.$executeRaw`SELECT pg_advisory_xact_lock(20261120, 1)`;
      const existingCapture = await tx.educacionCapture.findUnique({
        where: {
          sourceChannel_externalId: { sourceChannel, externalId },
        },
      });
      if (existingCapture?.opportunityId) {
        const opp = await tx.educacionOpportunity.findUnique({
          where: { id: existingCapture.opportunityId },
          include: { person: true, beneficiary: true },
        });
        if (opp) {
          return {
            created: false,
            capture_id: existingCapture.id,
            opportunity: this.toOpportunityDto(opp),
            note: 'Reintento: se conserva un solo pendiente',
          };
        }
      }

      if (waArrival && input.waCycleId) {
        const linked = await tx.educacionOpportunity.findFirst({
          where: { waCycleId: input.waCycleId }, orderBy: { createdAt: 'desc' },
          include: { person: true, beneficiary: true },
        });
        if (linked) {
          const capture = await tx.educacionCapture.create({
            data: {
              sourceChannel, externalId, personId: linked.personId, opportunityId: linked.id,
              sourceLabel: input.sourceLabel, payload: (input.payload ?? {}) as Prisma.InputJsonValue,
            },
          });
          return { created: false, joined: true, capture_id: capture.id, opportunity: this.toOpportunityDto(linked) };
        }
      }

      const contact = family ? await tx.educacionPerson.findUniqueOrThrow({ where: { id: family.contactId } }) : null;
      const { person, ambiguous } = contact
        ? { person: contact, ambiguous: false }
        : await this.resolvePerson(tx, {
        phone,
        email,
        name: input.name,
        lastName: input.lastName,
        documentId: input.documentId,
        waContactId: input.waContactId,
        waUserId: input.waUserId,
        waUsername: input.waUsername,
        prospectiaContactId: input.prospectiaContactId,
        channel: sourceChannel,
        externalId,
      });

      let beneficiaryPersonId: string | null = null;
      if (family?.memberId) {
        if (family.memberId !== person.id) {
          if (!contact?.familyId || !await tx.educacionPerson.findFirst({
            where: { id: family.memberId, familyId: contact.familyId },
          })) throw new BadRequestException('El participante no pertenece a la familia');
          beneficiaryPersonId = family.memberId;
        }
      } else if (input.beneficiary) {
        const b = await this.resolvePerson(tx, {
          phone: input.beneficiary.phone,
          email: input.beneficiary.email,
          name: input.beneficiary.name,
          lastName: input.beneficiary.lastName,
          documentId: input.beneficiary.documentId,
          channel: `${sourceChannel}_beneficiary`,
          externalId: `${externalId}:beneficiary`,
          // Teléfono familiar compartido NO fusiona contacto con beneficiario.
          preferCreateIfSamePhoneAs: person.id,
        });
        beneficiaryPersonId = b.person.id;
        if (b.person.id === person.id && (input.beneficiary.phone || input.beneficiary.email)) {
          // Misma ficha solo si son la misma persona explícitamente (sin teléfono distinto).
          beneficiaryPersonId = person.id;
        }
        // Contacto y participante quedan en la misma familia (si el hijo ya era de otra, se unen).
        if (beneficiaryPersonId !== person.id) {
          await joinFamily(tx, [person.id, beneficiaryPersonId], { source: 'participante' });
        }
      }

      const category = input.category ?? 'general';
      const redirected = waArrival && input.payload?.channel === 'mali_one_link'
        && input.sourceLabel?.toLowerCase() === 'redireccionamiento';
      await lockProgram(tx, person.id, category);
      let openSameDecision = !input.forceNewCycle
        ? matchOpenCycle(await tx.educacionOpportunity.findMany({
            where: {
              personId: person.id,
              closedAt: null,
              category,
              // Otro participante para el mismo curso = otro ciclo del mismo lead.
              ...(beneficiaryPersonId
                ? { OR: [{ beneficiaryPersonId }, { beneficiaryPersonId: null }] }
                : {}),
            },
            orderBy: { createdAt: 'desc' },
            include: { person: true, beneficiary: true },
          }), redirected ? null : input.interestCourse)
        : null;

      // Un cambio de número puede llegar por otra línea. Solo unir sin categoría
      // cuando hay un único ciclo abierto de la persona; CA y EP no se unen: son intereses distintos.
      if (redirected && !openSameDecision) {
        const candidates = await tx.educacionOpportunity.findMany({
          where: { personId: person.id, closedAt: null }, take: 2,
          include: { person: true, beneficiary: true },
        });
        if (candidates.length === 1 && (category === 'general' || candidates[0].category === 'general')) {
          openSameDecision = candidates[0];
        }
      }

      // Comparar cursos/sedes para la misma matrícula → un solo ciclo (amplía options).
      if (openSameDecision && !input.forceNewCycle) {
        const options = this.mergeInterestOptions(
          openSameDecision.interestOptions,
          input.interestCourse,
          input.interestSede,
          input.interestOptions,
        );
        const updated = await tx.educacionOpportunity.update({
          where: { id: openSameDecision.id },
          data: {
            ...(waArrival && input.waCycleId && !openSameDecision.waCycleId
              ? { waCycleId: input.waCycleId, waProgram: input.waProgram ?? null, waContactId: input.waContactId ?? openSameDecision.waContactId }
              : {}),
            interestCourse: openSameDecision.interestCourse?.trim() || input.interestCourse?.trim() || null,
            interestSede: input.interestSede?.trim() || openSameDecision.interestSede,
            interestOptions: options as Prisma.InputJsonValue,
            beneficiaryPersonId: beneficiaryPersonId ?? openSameDecision.beneficiaryPersonId,
            lastInteractionAt: new Date(),
          },
          include: { person: true, beneficiary: true },
        });
        if (!openSameDecision.waCycleId && updated.waCycleId && updated.advisorEmail) {
          await tx.educacionWaStageSync.upsert({
            where: { opportunityId: updated.id }, create: { opportunityId: updated.id },
            update: { revision: { increment: 1 }, nextAttemptAt: new Date() },
          });
        }
        const capture = await tx.educacionCapture.upsert({
          where: { sourceChannel_externalId: { sourceChannel, externalId } },
          create: {
            id: randomUUID(),
            sourceChannel,
            externalId,
            personId: person.id,
            opportunityId: updated.id,
            sourceLabel: input.sourceLabel ?? sourceChannel,
            sourceSlug: leadSource,
            payload: (input.payload ?? {}) as Prisma.InputJsonValue,
          },
          update: {
            opportunityId: updated.id,
            payload: (input.payload ?? {}) as Prisma.InputJsonValue,
          },
        });
        return {
          created: false,
          capture_id: capture.id,
          opportunity: this.toOpportunityDto(updated),
          ambiguous_match: ambiguous,
          note: 'Misma decisión de matrícula: se conserva un ciclo',
        };
      }

      const channelExternal = `${sourceChannel}:${externalId}`;
      const existingByChannel = await tx.educacionOpportunity.findFirst({
        where: { channel: sourceChannel, externalId: channelExternal },
        orderBy: { createdAt: 'desc' },
        include: { person: true, beneficiary: true },
      });
      if (existingByChannel) {
        const capture = await tx.educacionCapture.upsert({
          where: { sourceChannel_externalId: { sourceChannel, externalId } },
          create: {
            id: randomUUID(),
            sourceChannel,
            externalId,
            personId: person.id,
            opportunityId: existingByChannel.id,
            sourceLabel: input.sourceLabel ?? sourceChannel,
            sourceSlug: leadSource,
            payload: (input.payload ?? {}) as Prisma.InputJsonValue,
          },
          update: { opportunityId: existingByChannel.id },
        });
        return {
          created: false,
          capture_id: capture.id,
          opportunity: this.toOpportunityDto(existingByChannel),
          note: 'Reintento por canal+externalId',
        };
      }

      const now = new Date();
      const advisorEmail = await initialAdvisor(tx, person.id, category, directory, input.advisorEmail, input.waProgram, input.waLine);
      const created = await tx.educacionOpportunity.create({
        data: {
          personId: person.id,
          beneficiaryPersonId,
          channel: sourceChannel,
          externalId: channelExternal,
          category,
          stageSlug: 'por_contactar',
          advisorEmail,
          interestCourse: input.interestCourse?.trim() || null,
          interestSede: input.interestSede?.trim() || null,
          interestOptions: this.mergeInterestOptions(
            null,
            input.interestCourse,
            input.interestSede,
            input.interestOptions,
          ) as Prisma.InputJsonValue,
          sourceLabel: input.sourceLabel?.trim() || sourceChannel,
          cameWithInbound: false,
          waCycleId: input.waCycleId ?? null,
          waProgram: input.waProgram ?? null,
          waContactId: input.waContactId ?? null,
          nextActionType: 'primer_contacto',
          nextActionAt: now,
          nextActionOwnerEmail: advisorEmail,
          deadlineStartedAt: now,
          inactivitySide: 'team',
          lastInteractionAt: now,
          requiresReview: ambiguous,
          payload: (input.payload ?? {}) as Prisma.InputJsonValue,
        },
        include: { person: true, beneficiary: true },
      });

      if (created.waCycleId && advisorEmail) {
        await tx.educacionWaStageSync.create({ data: { opportunityId: created.id } });
      }
      const capture = await tx.educacionCapture.upsert({
        where: { sourceChannel_externalId: { sourceChannel, externalId } },
        create: {
          id: randomUUID(),
          sourceChannel,
          externalId,
          personId: person.id,
          opportunityId: created.id,
          sourceLabel: input.sourceLabel ?? sourceChannel,
          sourceSlug: leadSource,
          payload: (input.payload ?? {}) as Prisma.InputJsonValue,
        },
        update: {
          opportunityId: created.id,
          personId: person.id,
        },
      });

      return {
        created: true,
        capture_id: capture.id,
        opportunity: this.toOpportunityDto(created),
        ambiguous_match: ambiguous,
      };
    });
    // La llegada se clasifica en el acto; si falla, la pasada periódica la completa.
    await this.captacion?.fillOne(String(result.opportunity.id)).catch(error => this.logger.warn(`Captación: ${error}`));
    return result;
  }

  /** Abre un segundo ciclo (otra matrícula / otro beneficiario) sobre la misma ficha de contacto. */
  async openAdditionalCycle(input: {
    personId: string;
    memberId?: string;
    category: 'ca' | 'ep' | 'general';
    beneficiary?: IntakeCaptureInput['beneficiary'];
    interestCourse?: string;
    interestSede?: string;
    interestOptions?: Array<{ course?: string; sede?: string }>;
    sourceLabel?: string;
    actorEmail?: string;
  }) {
    const person = await this.prisma.educacionPerson.findUnique({
      where: { id: input.personId },
    });
    if (!person) throw new BadRequestException('Persona no encontrada');

    return this.ingestCapture({
      sourceChannel: 'manual',
      externalId: `extra:${input.personId}:${randomUUID()}`,
      category: input.category,
      name: person.name ?? undefined,
      lastName: person.lastName ?? undefined,
      phone: person.phone ?? undefined,
      email: person.email ?? undefined,
      beneficiary: input.beneficiary,
      interestCourse: input.interestCourse,
      interestSede: input.interestSede,
      interestOptions: input.interestOptions,
      forceNewCycle: true,
      sourceLabel: input.sourceLabel ?? 'ciclo_adicional',
      advisorEmail: input.actorEmail,
    }, { contactId: person.id, memberId: input.memberId });
  }

  private mergeInterestOptions(
    current: unknown,
    course?: string | null,
    sede?: string | null,
    extra?: Array<{ course?: string; sede?: string }>,
  ): Array<{ course?: string; sede?: string }> {
    const list: Array<{ course?: string; sede?: string }> = Array.isArray(current)
      ? (current as Array<{ course?: string; sede?: string }>).map((item) => ({
          course: item?.course,
          sede: item?.sede,
        }))
      : [];
    const push = (courseVal?: string | null, sedeVal?: string | null) => {
      const c = courseVal?.trim() || undefined;
      const s = sedeVal?.trim() || undefined;
      if (!c && !s) return;
      const exists = list.some((item) => foldCourse(item.course) === foldCourse(c) && item.sede === s);
      if (!exists) list.push({ course: c, sede: s });
    };
    push(course, sede);
    for (const item of extra ?? []) push(item.course, item.sede);
    return list;
  }

  private async resolvePerson(
    tx: Prisma.TransactionClient,
    input: PersonSignals & {
      channel: string;
      externalId: string;
      /** Participante que comparte teléfono con el contacto: es otra persona. */
      preferCreateIfSamePhoneAs?: string;
    },
  ): Promise<{ person: { id: string }; ambiguous: boolean }> {
    // Reintento del mismo origen: misma persona.
    const channelRef = await tx.educacionPersonChannelRef.findUnique({
      where: {
        channel_externalId: { channel: input.channel, externalId: input.externalId },
      },
    });
    if (channelRef) return { person: { id: channelRef.personId }, ambiguous: false };

    const { personId, ambiguous } = await resolvePersonBySignals(tx, input, {
      channel: input.channel,
      externalId: input.externalId,
      notSameAs: input.preferCreateIfSamePhoneAs,
    });
    await tx.educacionPersonChannelRef.upsert({
      where: {
        channel_externalId: { channel: input.channel, externalId: input.externalId },
      },
      create: {
        id: randomUUID(),
        personId,
        channel: input.channel,
        externalId: input.externalId,
      },
      update: { personId },
    });
    return { person: { id: personId }, ambiguous };
  }

  private toOpportunityDto(row: {
    id: string;
    channel: string;
    externalId: string;
    category: string;
    stageSlug: string;
    advisorEmail: string | null;
    interestCourse: string | null;
    interestSede?: string | null;
    interestOptions?: unknown;
    beneficiaryPersonId?: string | null;
    nextActionType?: string | null;
    nextActionAt?: Date | null;
    closedAt: Date | null;
    requiresReview: boolean;
    person: {
      id: string;
      phone: string | null;
      email: string | null;
      name: string | null;
      lastName: string | null;
    };
    beneficiary?: {
      id: string;
      phone: string | null;
      email: string | null;
      name: string | null;
      lastName: string | null;
    } | null;
  }) {
    return {
      id: row.id,
      channel: row.channel,
      external_id: row.externalId,
      category: row.category,
      stage_slug: normalizeEducacionStage(row.stageSlug),
      advisor_email: row.advisorEmail,
      interest_course: row.interestCourse,
      interest_sede: row.interestSede ?? null,
      interest_options: row.interestOptions ?? [],
      next_action_type: row.nextActionType ?? null,
      next_action_at: row.nextActionAt?.toISOString() ?? null,
      closed_at: row.closedAt?.toISOString() ?? null,
      requires_review: row.requiresReview,
      person: {
        id: row.person.id,
        phone: row.person.phone,
        email: row.person.email,
        name: row.person.name,
        last_name: row.person.lastName,
      },
      beneficiary: row.beneficiary
        ? {
            id: row.beneficiary.id,
            phone: row.beneficiary.phone,
            email: row.beneficiary.email,
            name: row.beneficiary.name,
            last_name: row.beneficiary.lastName,
          }
        : row.beneficiaryPersonId
          ? { id: row.beneficiaryPersonId }
          : null,
    };
  }

  /** Hash estable opcional para orígenes sin ID nativo. */
  static stableId(parts: string[]): string {
    return createHash('sha256').update(parts.filter(Boolean).join('|')).digest('hex').slice(0, 32);
  }
}
