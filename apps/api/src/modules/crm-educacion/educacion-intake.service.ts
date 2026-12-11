import {
  BadRequestException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../../core/prisma/prisma.service';
import { normalizeEducacionStage } from './educacion-stages';

export type IntakeCaptureInput = {
  sourceChannel: 'widget' | 'meta' | 'tiktok' | 'web' | 'manual' | 'prospectia';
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
  payload?: Record<string, unknown>;
  advisorEmail?: string | null;
  waCycleId?: number;
  waContactId?: number;
};

function phoneVariants(phone?: string | null): string[] {
  const raw = String(phone ?? '').trim();
  if (!raw) return [];
  const digits = raw.replace(/\D/g, '');
  if (!digits) return [];
  return [...new Set([raw.startsWith('+') ? raw : `+${digits}`, `+${digits}`, digits])];
}

@Injectable()
export class EducacionIntakeService {
  private readonly logger = new Logger(EducacionIntakeService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Alta atómica e idempotente: captura → persona → ciclo «Por contactar» + pendiente primer contacto.
   * Reintentos con el mismo (sourceChannel, externalId) reutilizan el mismo pendiente.
   */
  async ingestCapture(input: IntakeCaptureInput) {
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

    return this.prisma.$transaction(async (tx) => {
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

      const { person, ambiguous } = await this.resolvePerson(tx, {
        phone,
        email,
        name: input.name,
        lastName: input.lastName,
        channel: sourceChannel,
        externalId,
      });

      let beneficiaryPersonId: string | null = null;
      if (input.beneficiary) {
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
      }

      const category = input.category ?? 'general';
      const openSameDecision = !input.forceNewCycle
        ? await tx.educacionOpportunity.findFirst({
            where: {
              personId: person.id,
              closedAt: null,
              category,
              ...(input.interestCourse
                ? { interestCourse: input.interestCourse.trim() }
                : {}),
              // Otro participante para el mismo curso = otro ciclo del mismo lead.
              ...(beneficiaryPersonId
                ? { OR: [{ beneficiaryPersonId }, { beneficiaryPersonId: null }] }
                : {}),
            },
            orderBy: { createdAt: 'desc' },
            include: { person: true, beneficiary: true },
          })
        : null;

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
            interestCourse: input.interestCourse?.trim() || openSameDecision.interestCourse,
            interestSede: input.interestSede?.trim() || openSameDecision.interestSede,
            interestOptions: options as Prisma.InputJsonValue,
            beneficiaryPersonId: beneficiaryPersonId ?? openSameDecision.beneficiaryPersonId,
            lastInteractionAt: new Date(),
          },
          include: { person: true, beneficiary: true },
        });
        const capture = await tx.educacionCapture.upsert({
          where: { sourceChannel_externalId: { sourceChannel, externalId } },
          create: {
            id: randomUUID(),
            sourceChannel,
            externalId,
            personId: person.id,
            opportunityId: updated.id,
            sourceLabel: input.sourceLabel ?? sourceChannel,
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
      const existingByChannel = await tx.educacionOpportunity.findUnique({
        where: {
          channel_externalId: { channel: sourceChannel, externalId: channelExternal },
        },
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
      const created = await tx.educacionOpportunity.create({
        data: {
          personId: person.id,
          beneficiaryPersonId,
          channel: sourceChannel,
          externalId: channelExternal,
          category,
          stageSlug: 'por_contactar',
          commercialAuthority: 'one',
          advisorEmail: input.advisorEmail?.trim() || null,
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
          waContactId: input.waContactId ?? null,
          nextActionType: 'primer_contacto',
          nextActionAt: now,
          nextActionOwnerEmail: input.advisorEmail?.trim() || null,
          deadlineStartedAt: now,
          inactivitySide: 'team',
          lastInteractionAt: now,
          requiresReview: ambiguous,
          payload: (input.payload ?? {}) as Prisma.InputJsonValue,
        },
        include: { person: true, beneficiary: true },
      });

      const capture = await tx.educacionCapture.upsert({
        where: { sourceChannel_externalId: { sourceChannel, externalId } },
        create: {
          id: randomUUID(),
          sourceChannel,
          externalId,
          personId: person.id,
          opportunityId: created.id,
          sourceLabel: input.sourceLabel ?? sourceChannel,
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
  }

  /** Abre un segundo ciclo (otra matrícula / otro beneficiario) sobre la misma ficha de contacto. */
  async openAdditionalCycle(input: {
    personId: string;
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
    });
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
      const exists = list.some((item) => item.course === c && item.sede === s);
      if (!exists) list.push({ course: c, sede: s });
    };
    push(course, sede);
    for (const item of extra ?? []) push(item.course, item.sede);
    return list;
  }

  private async resolvePerson(
    tx: Prisma.TransactionClient,
    input: {
      phone?: string | null;
      email?: string | null;
      name?: string | null;
      lastName?: string | null;
      documentId?: string | null;
      channel: string;
      externalId: string;
      preferCreateIfSamePhoneAs?: string;
    },
  ): Promise<{ person: { id: string }; ambiguous: boolean }> {
    const variants = phoneVariants(input.phone);
    const email = input.email?.trim().toLowerCase() || null;

    const channelRef = await tx.educacionPersonChannelRef.findUnique({
      where: {
        channel_externalId: { channel: input.channel, externalId: input.externalId },
      },
    });
    if (channelRef) {
      const person = await tx.educacionPerson.findUniqueOrThrow({
        where: { id: channelRef.personId },
      });
      return { person, ambiguous: false };
    }

    let person = null as Awaited<ReturnType<typeof tx.educacionPerson.findFirst>>;
    let ambiguous = false;

    if (input.documentId?.trim()) {
      person = await tx.educacionPerson.findFirst({
        where: { documentId: input.documentId.trim() },
      });
    }
    if (!person && email) {
      person = await tx.educacionPerson.findFirst({ where: { email } });
    }
    if (!person && variants.length) {
      const matches = await tx.educacionPerson.findMany({
        where: { phone: { in: variants } },
        take: 5,
      });
      if (matches.length === 1) {
        if (
          input.preferCreateIfSamePhoneAs &&
          matches[0].id === input.preferCreateIfSamePhoneAs
        ) {
          // Teléfono compartido con el contacto: no fusionar beneficiario.
          ambiguous = true;
          await tx.educacionPersonMatchReview.create({
            data: {
              id: randomUUID(),
              candidatePersonId: matches[0].id,
              phone: variants[0],
              email,
              reason: 'telefono_compartido_beneficiario',
              payload: {
                channel: input.channel,
                externalId: input.externalId,
              } as Prisma.InputJsonValue,
            },
          });
          person = await tx.educacionPerson.create({
            data: {
              id: randomUUID(),
              phone: variants[0] ?? null,
              email,
              name: input.name?.trim() || null,
              lastName: input.lastName?.trim() || null,
              documentId: input.documentId?.trim() || null,
              phones: variants.length ? (variants as Prisma.InputJsonValue) : Prisma.JsonNull,
            },
          });
        } else {
          person = matches[0];
        }
      } else if (matches.length > 1) {
        ambiguous = true;
        await tx.educacionPersonMatchReview.create({
          data: {
            id: randomUUID(),
            candidatePersonId: matches[0].id,
            phone: variants[0],
            email,
            reason: 'telefono_ambiguo',
            payload: {
              candidates: matches.map((m) => m.id),
              channel: input.channel,
              externalId: input.externalId,
            } as Prisma.InputJsonValue,
          },
        });
        // No fusionar: crear provisional y marcar revisión.
        person = await tx.educacionPerson.create({
          data: {
            id: randomUUID(),
            phone: variants[0] ?? null,
            email,
            name: input.name?.trim() || null,
            lastName: input.lastName?.trim() || null,
            documentId: input.documentId?.trim() || null,
            phones: variants.length ? (variants as Prisma.InputJsonValue) : Prisma.JsonNull,
          },
        });
      }
    }

    if (!person) {
      person = await tx.educacionPerson.create({
        data: {
          id: randomUUID(),
          phone: variants[0] ?? null,
          email,
          name: input.name?.trim() || null,
          lastName: input.lastName?.trim() || null,
          documentId: input.documentId?.trim() || null,
          phones: variants.length ? (variants as Prisma.InputJsonValue) : Prisma.JsonNull,
        },
      });
    } else if (!ambiguous) {
      const phones = Array.isArray(person.phones)
        ? person.phones.map((item) => String(item)).filter(Boolean)
        : [];
      for (const v of variants) if (!phones.includes(v)) phones.push(v);
      person = await tx.educacionPerson.update({
        where: { id: person.id },
        data: {
          name: input.name?.trim() || person.name,
          lastName: input.lastName?.trim() || person.lastName,
          email: email || person.email,
          phone: variants[0] || person.phone,
          documentId: input.documentId?.trim() || person.documentId,
          phones: phones.length ? (phones as Prisma.InputJsonValue) : Prisma.JsonNull,
        },
      });
    }

    await tx.educacionPersonChannelRef.upsert({
      where: {
        channel_externalId: { channel: input.channel, externalId: input.externalId },
      },
      create: {
        id: randomUUID(),
        personId: person.id,
        channel: input.channel,
        externalId: input.externalId,
      },
      update: { personId: person.id },
    });

    return { person, ambiguous };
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
