import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { phoneKey } from './educacion-person-phone';
import { personSearch, searchWords } from './educacion-search';
import { possibleDuplicates } from './educacion-duplicates';
import { ALIAS, rememberSignals } from './educacion-person-identity';
import { DOCUMENT_PATTERN, documentProblem } from './educacion-sale-data';
import { prospectiaConversationUrl, whatsappConversationUrl } from './educacion-cycle.service';
import { EducacionWaQueueService } from './educacion-wa-queue.service';

type Db = Prisma.TransactionClient;
type FamilySource = 'participante' | 'manual';

/**
 * Une a estas personas (y a sus familias completas) en una sola familia: la más antigua.
 * shortcut: dos uniones simultáneas pueden dejar dos familias; se arregla uniendo de nuevo a mano.
 */
export async function joinFamily(
  db: Db,
  personIds: string[],
  context: { source: FamilySource; actorEmail?: string | null },
): Promise<string> {
  const ids = [...new Set(personIds.filter(Boolean))];
  const people = await db.educacionPerson.findMany({
    where: { id: { in: ids } }, select: { id: true, familyId: true }, orderBy: { createdAt: 'asc' },
  });
  if (people.length !== ids.length) throw new NotFoundException('Persona no encontrada');
  const target = people.find((row) => row.familyId)?.familyId ?? randomUUID();
  const others = [...new Set(people.map((row) => row.familyId).filter((id): id is string => Boolean(id) && id !== target))];
  // Sin NOT en SQL: «familyId <> x» deja fuera a quien aún no tiene familia (NULL).
  const moving = (await db.educacionPerson.findMany({
    where: { OR: [{ id: { in: ids } }, ...(others.length ? [{ familyId: { in: others } }] : [])] },
    select: { id: true, familyId: true },
  })).filter((row) => row.familyId !== target);
  if (moving.length) {
    await db.educacionPerson.updateMany({ where: { id: { in: moving.map((row) => row.id) } }, data: { familyId: target } });
    await db.educacionFamilyChange.createMany({
      data: moving.map((row) => ({
        familyId: target, personId: row.id, action: 'join', source: context.source,
        fromFamilyId: row.familyId, actorEmail: context.actorEmail ?? null,
      })),
    });
  }
  return target;
}

const personName = (row: { name: string | null; lastName: string | null } | null) =>
  [row?.name, row?.lastName].filter(Boolean).join(' ') || null;

@Injectable()
export class EducacionFamilyService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly waQueue?: EducacionWaQueueService,
  ) {}

  /** Participante del ciclo: el mismo contacto, alguien que ya existe o una persona nueva (por DNI si lo hay). */
  async setParticipant(opportunityId: string, input: {
    sameAsContact?: boolean;
    personId?: string;
    person?: {
      name?: string; lastName?: string; documentId?: string; documentType?: string; gender?: string;
      /** El asesor confirmó usar la ficha que ya tiene ese documento. */
      useExisting?: boolean;
    };
  }, actorEmail: string) {
    return this.prisma.$transaction(async (tx) => {
      const opp = await tx.educacionOpportunity.findUnique({
        where: { id: opportunityId },
        include: { sales: { include: { applications: { where: { reversedAt: null }, select: { id: true } } } } },
      });
      if (!opp) throw new NotFoundException('Ciclo no encontrado');
      if (opp.closedAt) throw new BadRequestException('El ciclo está cerrado: su participante ya no se cambia');
      if (opp.paymentReviewPending && (opp.sales.length || (opp.waCycleId && await tx.educacionSale.findUnique({
        where: { waCycleId: opp.waCycleId }, select: { id: true },
      })))) throw new BadRequestException('Caja está revisando el pago. No se puede cambiar de participante.');
      if (opp.sales.some((sale) => sale.applications.length)) {
        throw new BadRequestException('Caja ya validó un pago de este ciclo: su participante ya no se cambia');
      }
      let participantId: string | null = null;
      if (input.personId) {
        participantId = (await tx.educacionPerson.findUnique({ where: { id: input.personId }, select: { id: true } }))?.id ?? null;
        if (!participantId) throw new NotFoundException('Persona no encontrada');
      } else if (input.person) {
        const name = input.person.name?.trim();
        const documentId = input.person.documentId?.trim().toUpperCase() || null;
        if (!name) throw new BadRequestException('Indica el nombre del participante');
        if (documentId && !DOCUMENT_PATTERN.test(documentId)) throw new BadRequestException('Documento: 8 a 12 letras o números');
        const problem = documentProblem(input.person.documentType, documentId);
        if (problem) throw new BadRequestException(problem);
        // Mismo DNI = mismo participante, aunque esta vez escriba otro familiar.
        const known = documentId
          ? await tx.educacionPerson.findFirst({
            where: { documentId: { equals: documentId, mode: 'insensitive' } }, orderBy: { createdAt: 'asc' },
            select: { id: true, name: true, lastName: true },
          })
          : null;
        if (known && !input.person.useExisting) throw new ConflictException({
          code: 'document_exists',
          message: `Ya existe una ficha con el documento ${documentId}: ${personName(known) ?? 'Sin nombre'}. ¿Usar esa ficha?`,
        });
        participantId = known?.id ?? (await tx.educacionPerson.create({
          data: { id: randomUUID(), name, lastName: input.person.lastName?.trim() || null, documentId,
            documentType: input.person.documentType, gender: input.person.gender },
          select: { id: true },
        })).id;
        if (known) await rememberSignals(tx, known.id, { name, lastName: input.person.lastName, documentId });
      } else if (!input.sameAsContact) {
        throw new BadRequestException('Elige al participante');
      }
      // El contacto como participante se guarda como «sin beneficiario» (así lo leen Caja y los reportes).
      if (participantId === opp.personId) participantId = null;
      await tx.educacionOpportunity.update({ where: { id: opp.id }, data: { beneficiaryPersonId: participantId } });
      if (participantId) await joinFamily(tx, [opp.personId, participantId], { source: 'participante', actorEmail });
      return { participant_id: participantId ?? opp.personId };
    });
  }

  joinManual(personId: string, otherPersonId: string, actorEmail: string) {
    if (personId === otherPersonId) throw new BadRequestException('Elige a otra persona');
    return this.prisma.$transaction(async (tx) => ({
      family_id: await joinFamily(tx, [personId, otherPersonId], { source: 'manual', actorEmail }),
    }));
  }

  async setRole(contactId: string, memberId: string, role: string) {
    const contact = await this.prisma.educacionPerson.findUnique({ where: { id: contactId } });
    if (!contact?.familyId) throw new BadRequestException('El contacto no tiene familia');
    const saved = await this.prisma.educacionPerson.updateMany({
      where: { id: memberId, familyId: contact.familyId }, data: { familyRole: role || null },
    });
    if (!saved.count) throw new BadRequestException('La persona no pertenece a esta familia');
    return { ok: true };
  }

  async leave(personId: string, actorEmail: string) {
    return this.prisma.$transaction(async (tx) => {
      const person = await tx.educacionPerson.findUnique({ where: { id: personId }, select: { familyId: true } });
      if (!person) throw new NotFoundException('Persona no encontrada');
      if (!person.familyId) return { ok: true };
      await tx.educacionPerson.update({ where: { id: personId }, data: { familyId: null, familyRole: null } });
      await tx.educacionFamilyChange.create({
        data: { familyId: person.familyId, personId, action: 'leave', source: 'manual', actorEmail },
      });
      return { ok: true };
    });
  }

  /** Buscar a quién unir: teléfono (cualquier formato), DNI, correo o nombre. */
  async search(q: string) {
    const text = q.trim();
    if (text.length < 3) return [];
    const words = searchWords(text);
    const rows = await this.prisma.educacionPerson.findMany({
      where: { ...personSearch(words), mergedIntoId: null },
      take: 10, orderBy: { updatedAt: 'desc' },
      select: { id: true, name: true, lastName: true, phone: true, documentId: true, familyId: true },
    });
    return rows.map((row) => ({
      id: row.id, name: row.name, last_name: row.lastName, phone: row.phone, document_id: row.documentId, family_id: row.familyId,
    }));
  }

  /** Trazabilidad: miembros de la familia y todos los ciclos donde alguno es contacto o participante. */
  async family(personId: string) {
    const person = await this.prisma.educacionPerson.findUnique({ where: { id: personId } });
    if (!person) throw new NotFoundException('Persona no encontrada');
    const members = person.familyId
      ? await this.prisma.educacionPerson.findMany({ where: { familyId: person.familyId }, orderBy: { createdAt: 'asc' } })
      : [person];
    const ids = members.map((row) => row.id);
    const otherEmails = await this.prisma.educacionPersonChannelRef.findMany({
      where: { personId: { in: ids }, channel: ALIAS.email }, select: { personId: true, externalId: true },
    });
    const cycles = await this.prisma.educacionOpportunity.findMany({
      where: { OR: [{ personId: { in: ids } }, { beneficiaryPersonId: { in: ids } }] },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        person: { select: { id: true, name: true, lastName: true } },
        beneficiary: { select: { id: true, name: true, lastName: true } },
        sales: {
          include: {
            items: { select: { label: true, version: true, modality: true, schedule: true, sede: true } },
            applications: {
              where: { reversedAt: null }, orderBy: { createdAt: 'asc' },
              select: { id: true, amountApplied: true, receiptNumber: true, paidAt: true, createdAt: true },
            },
            paymentReports: {
              where: { status: { in: ['pending', 'observed', 'confirmed'] } }, orderBy: { createdAt: 'asc' },
              select: { amount: true, status: true, createdAt: true, applicationId: true, soldItem: true, soldItems: true, receiptType: true },
            },
          },
        },
      },
    });
    // Titular: el primer contacto que llegó; no cambia aunque después escriba otro familiar.
    const contactIds = new Set(cycles.map((row) => row.personId));
    const titular = members.find((row) => contactIds.has(row.id)) ?? members[0];
    const chats = cycles.some((row) => row.waCycleId)
      ? new Map(((await this.waQueue?.readLast())?.rows ?? []).map((row) => [row.id, row.conversation_id]))
      : new Map<number, number | null | undefined>();
    return {
      family_id: person.familyId,
      /** Fichas que parecen ser esta misma persona; las une el coordinador. */
      duplicates: await possibleDuplicates(this.prisma, person),
      members: members.map((row) => {
        const conversations = cycles.filter((cycle) => cycle.personId === row.id).flatMap((cycle) => [
          { kind: 'whatsapp' as const, url: whatsappConversationUrl(cycle.waCycleId ? chats.get(cycle.waCycleId) : null), date: cycle.createdAt },
          { kind: 'prospectia' as const, url: prospectiaConversationUrl(cycle.prospectiaConversationId), date: cycle.createdAt },
        ]).filter((item): item is { kind: 'whatsapp' | 'prospectia'; url: string; date: Date } => Boolean(item.url));
        const key = phoneKey(row.phone);
        return {
          id: row.id, name: row.name, last_name: row.lastName, phone: row.phone, email: row.email, document_id: row.documentId,
          /** Otros números de la misma persona (no de otros familiares). */
          other_phones: (Array.isArray(row.phones) ? row.phones.map(String) : []).filter((value, index, list) =>
            phoneKey(value) && phoneKey(value) !== key && list.findIndex((item) => phoneKey(item) === phoneKey(value)) === index),
          /** Correos de otras fichas suyas que se unieron a esta. */
          other_emails: otherEmails.filter((item) => item.personId === row.id).map((item) => item.externalId),
          family_role: row.familyRole,
          titular: row.id === titular.id,
          is_contact: contactIds.has(row.id),
          conversations: [...new Map(conversations.map((item) => [item.url, item])).values()]
            .map((item) => ({ kind: item.kind, url: item.url, date: item.date.toISOString() })),
        };
      }),
      cycles: cycles.map((row) => {
        const sale = row.sales[0];
        const participant = row.beneficiary ?? row.person;
        return {
          id: row.id,
          created_at: row.createdAt.toISOString(),
          category: row.category,
          interest_course: row.interestCourse,
          interest_sede: row.interestSede,
          stage_slug: row.stageSlug,
          payment_pending: row.paymentReviewPending,
          closed_at: row.closedAt?.toISOString() ?? null,
          advisor_email: row.advisorEmail,
          contact: { id: row.person.id, name: personName(row.person) },
          participant: { id: participant.id, name: personName(participant) },
          sold: sale?.items.length ? sale.items.map((item) => [item.label, item.version, item.modality, item.schedule, item.sede]
            .filter(Boolean).join(' · ')).join(' | ') : null,
          amount_agreed: sale ? Number(sale.amountAgreed) : null,
          // Cada pago con su estado en Caja; las validaciones sin reporte (antiguas o de WhatsApp) cuentan como validadas.
          payments: [
            ...(sale?.paymentReports ?? []).map((report) => {
              const app = sale!.applications.find((row) => row.id === report.applicationId);
              const items = (report.soldItems ?? (report.soldItem ? [report.soldItem] : [])) as Array<{ label?: string; schedule?: string | null }>;
              return {
                amount: Number(app?.amountApplied ?? report.amount),
                receipt_number: app?.receiptNumber ?? null,
                paid_at: (app?.paidAt ?? report.createdAt).toISOString(),
                status: report.status,
                receipt_type: report.receiptType,
                courses: items.map((item) => [item.label, item.schedule].filter(Boolean).join(' · ')),
              };
            }),
            ...(sale?.applications ?? []).filter((app) => !sale!.paymentReports.some((report) => report.applicationId === app.id))
              .map((app) => ({
                amount: Number(app.amountApplied), receipt_number: app.receiptNumber,
                paid_at: (app.paidAt ?? app.createdAt).toISOString(), status: 'confirmed', receipt_type: null, courses: [] as string[],
              })),
          ],
        };
      }),
    };
  }
}
