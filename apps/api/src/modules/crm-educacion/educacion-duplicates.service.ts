import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Prisma, type EducacionPerson } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { advisorsForCategory, assignGroup, linesOf, lockProgram, withProspectiaAccount } from './educacion-advisor';
import { prospectiaConversationUrl, whatsappConversationUrl } from './educacion-cycle.service';
import { DISTINCT, distinctPairs, email, otherDocument, pairKey, phonesOf } from './educacion-duplicates';
import { joinFamily } from './educacion-family.service';
import { ALIAS } from './educacion-person-identity';
import { phoneKey } from './educacion-person-phone';
import { normalizeEducacionStage } from './educacion-stages';
import { EducacionWaQueueService } from './educacion-wa-queue.service';
import { ProspectiaClientService } from './prospectia/prospectia-client.service';

type Db = Prisma.TransactionClient;

const personFields = {
  id: true, createdAt: true, name: true, lastName: true, phone: true, phones: true, email: true, documentId: true,
  opportunitiesAsContact: {
    orderBy: { createdAt: 'desc' }, take: 20,
    select: {
      id: true, createdAt: true, waCycleId: true, waProgram: true, category: true, stageSlug: true, advisorEmail: true, closedAt: true,
      interestCourse: true, interestSede: true, paymentReviewPending: true, sales: { select: { id: true }, take: 1 },
      prospectiaConversationId: true, lastInteractionAt: true,
      conversations: { where: { system: 'mali_whatsapp' }, orderBy: { createdAt: 'desc' }, select: { externalId: true, createdAt: true } },
    },
  },
} satisfies Prisma.EducacionPersonSelect;
type PersonRow = Prisma.EducacionPersonGetPayload<{ select: typeof personFields }>;

@Injectable()
export class EducacionDuplicatesService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly waQueue?: EducacionWaQueueService,
    @Optional() private readonly prospectia?: ProspectiaClientService,
  ) {}

  /** Pares de fichas con el mismo teléfono, correo o documento que coordinación aún no decidió. */
  async list() {
    const pairs = await this.prisma.$queryRaw<Array<{ a: string; b: string }>>`
      WITH contact AS (
        SELECT p.id, p.phone, p.phones, p.email, p."documentId" FROM "EducacionPerson" p
        WHERE p."mergedIntoId" IS NULL AND EXISTS (SELECT 1 FROM "EducacionOpportunity" o WHERE o."personId" = p.id)
      ), phone AS (
        SELECT id, phone AS value FROM contact
        UNION ALL
        SELECT id, extra.value FROM contact, jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(phones) = 'array' THEN phones ELSE '[]'::jsonb END) AS extra(value)
      ), signal AS (
        SELECT id, 't' || right(regexp_replace(value, '\\D', '', 'g'), 9) AS key FROM phone
        WHERE length(regexp_replace(value, '\\D', '', 'g')) >= 9
        UNION SELECT id, 'c' || lower(btrim(email)) FROM contact WHERE email LIKE '%@%'
        UNION SELECT id, 'd' || upper(btrim("documentId")) FROM contact WHERE btrim("documentId") <> ''
      )
      SELECT DISTINCT x.id AS a, y.id AS b FROM signal x JOIN signal y ON y.key = x.key AND x.id < y.id LIMIT 500`;
    const distinct = await distinctPairs(this.prisma);
    const pending = pairs.filter(pair => !distinct.has(pairKey(pair.a, pair.b)));
    return (await this.describe(pending)).filter(({ persons: [a, b] }) => !otherDocument(a.document_id, b.document_id));
  }

  /** Dos fichas elegidas a mano: la misma persona sin ningún dato en común (WhatsApp ya no siempre da el número). */
  async pair(personId: string, otherId: string) {
    if (personId === otherId) throw new BadRequestException('Elige a otra persona');
    const [item] = await this.describe([{ a: personId, b: otherId }]);
    if (!item) throw new NotFoundException('Persona no encontrada');
    return item;
  }

  private async describe(pairs: Array<{ a: string; b: string }>) {
    if (!pairs.length) return [];
    const directory = await this.waQueue?.advisorDirectory().catch(() => []) ?? [];
    const lineByCycle = await this.waQueue?.lineByCycle().catch(() => undefined);
    const people = new Map((await this.prisma.educacionPerson.findMany({
      where: { id: { in: [...new Set(pairs.flatMap(pair => [pair.a, pair.b]))] }, mergedIntoId: null }, select: personFields,
    })).map(row => [row.id, row]));
    const lastChats = new Map(((await this.waQueue?.readLast())?.rows ?? []).map(row => [row.id, row.conversation_id]));
    /** Chats de todos sus ciclos, también los cerrados: el coordinador lee la historia antes de decidir. */
    const chatsOf = (row: PersonRow) => {
      const links = row.opportunitiesAsContact.flatMap(cycle => [
        ...(cycle.conversations.length ? cycle.conversations.map(chat => ({ id: Number(chat.externalId), date: chat.createdAt }))
          : [{ id: cycle.waCycleId ? lastChats.get(cycle.waCycleId) : null, date: cycle.createdAt }]
        ).map(chat => ({ kind: 'whatsapp' as const, url: whatsappConversationUrl(chat.id), date: chat.date.toISOString() })),
        { kind: 'prospectia' as const, url: prospectiaConversationUrl(cycle.prospectiaConversationId), date: cycle.createdAt.toISOString() },
      ]).filter(link => link.url);
      return [...new Map(links.map(link => [link.url, link])).values()];
    };
    return pairs.flatMap(({ a, b }) => {
      const persons = [people.get(a), people.get(b)].filter((row): row is PersonRow => Boolean(row)).sort((x, y) => +x.createdAt - +y.createdAt);
      if (persons.length < 2) return [];
      const [x, y] = persons;
      const keys = new Set(phonesOf(x).map(phoneKey));
      const open = persons.flatMap(row => row.opportunitiesAsContact).filter(row => !row.closedAt);
      return [{
        id: pairKey(a, b),
        shared: [
          ...(phonesOf(y).some(value => keys.has(phoneKey(value))) ? ['teléfono'] : []),
          ...(email(x.email) && email(x.email) === email(y.email) ? ['correo'] : []),
          ...(x.documentId && x.documentId.toUpperCase() === y.documentId?.toUpperCase() ? ['documento'] : []),
        ],
        persons: persons.map(row => ({
          id: row.id, name: [row.name, row.lastName].filter(Boolean).join(' ') || 'Sin nombre', created_at: row.createdAt.toISOString(),
          phones: [...new Map(phonesOf(row).map(value => [phoneKey(value), value])).values()], email: row.email, document_id: row.documentId,
          conversations: chatsOf(row),
          cycles: row.opportunitiesAsContact.map(cycle => ({
            id: cycle.id, wa_cycle_id: cycle.waCycleId, created_at: cycle.createdAt.toISOString(), category: cycle.category,
            stage_slug: normalizeEducacionStage(cycle.stageSlug), advisor_email: cycle.advisorEmail, closed: Boolean(cycle.closedAt),
            interest: [cycle.interestCourse, cycle.interestSede].filter(Boolean).join(' · ') || null,
            payment: Boolean(cycle.paymentReviewPending || cycle.sales.length),
            /** Asesores que pueden atenderlo (programa, sede y línea del chat). */
            eligible: cycle.closedAt ? [] : advisorsForCategory(directory, cycle.category, [cycle.waProgram], linesOf([cycle], lineByCycle)),
          })),
        })),
        last_activity: open.length ? new Date(Math.max(...open.map(row => +(row.lastInteractionAt ?? row.createdAt)))).toISOString() : null,
      }];
    }).sort((x, y) => (y.last_activity ?? '').localeCompare(x.last_activity ?? ''));
  }

  /** Son personas distintas: no se vuelve a avisar por este par. */
  async dismiss(personId: string, otherId: string, actorEmail: string) {
    await this.pair(personId, otherId);
    await this.prisma.educacionPersonMatchReview.create({ data: {
      id: randomUUID(), candidatePersonId: personId, reason: DISTINCT, status: 'dismissed',
      payload: { pair: pairKey(personId, otherId) }, resolvedAt: new Date(), resolvedByEmail: actorEmail,
    } });
    return { ok: true };
  }

  /**
   * Une la ficha `otherId` en `keepId`: ciclos, ventas, alumnos, llegadas e identificadores pasan a una sola persona.
   * La ficha repetida no se borra: queda vacía, apunta a la otra y sus datos se guardan en la revisión.
   */
  async merge(keepId: string, otherId: string, input: {
    /** Ciclos abiertos de la misma compra: se cierran como duplicados. */
    closeCycleIds?: string[];
    /** Asesor que queda en cada programa. Obligatorio si las fichas tienen asesores distintos. */
    advisors?: Array<{ category: string; email: string }>;
    actorEmail: string;
  }) {
    if (keepId === otherId) throw new BadRequestException('Elige a otra persona');
    const directory = await this.waQueue?.advisorDirectory() ?? [];
    const lineByCycle = await this.waQueue?.lineByCycle().catch(() => undefined);
    const agents = await this.prospectia?.agentEmails();
    const result = await this.prisma.$transaction(async tx => {
      const ids = [keepId, otherId].sort();
      // Una llegada o un reparto a la vez espera: si no, su ciclo quedaría en la ficha que se vacía.
      for (const id of ids) for (const category of ['ca', 'ep', 'general']) await lockProgram(tx, id, category);
      await tx.$queryRaw`SELECT id FROM "EducacionPerson" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
      const people = await tx.educacionPerson.findMany({ where: { id: { in: ids }, mergedIntoId: null } });
      const keep = people.find(row => row.id === keepId);
      const other = people.find(row => row.id === otherId);
      if (!keep || !other) throw new ConflictException('Una de las fichas ya se unió. Actualiza la lista');
      if (otherDocument(keep.documentId, other.documentId)) {
        throw new BadRequestException('Tienen documentos distintos: corrige el equivocado o marca que son personas distintas');
      }

      const open = await tx.educacionOpportunity.findMany({
        where: { personId: { in: ids }, closedAt: null },
        select: {
          id: true, category: true, advisorEmail: true, waCycleId: true, waProgram: true, prospectiaConversationId: true,
          paymentReviewPending: true, sales: { select: { id: true }, take: 1 },
        },
      });
      const closing = new Set(input.closeCycleIds ?? []);
      const closed = open.filter(row => closing.has(row.id));
      if (closed.length !== closing.size) throw new ConflictException('Los ciclos cambiaron. Actualiza la lista');
      const staying = open.filter(row => !closing.has(row.id));
      for (const row of closed) {
        if (row.paymentReviewPending || row.sales.length) throw new BadRequestException('Un ciclo con pago no se cierra como duplicado');
        if (!staying.some(item => item.category === row.category)) throw new BadRequestException('Deja abierto al menos un ciclo del programa');
      }

      await this.moveEverything(tx, keep, other, input.actorEmail);

      if (closed.length) await tx.educacionOpportunity.updateMany({ where: { id: { in: [...closing] } }, data: {
        stageSlug: 'inactividad', closeReason: 'inactividad', closedAt: new Date(),
        stageChangeActor: input.actorEmail, stageChangeSource: 'mali_one', stageChangeNote: 'Ciclo duplicado: sigue en otro ciclo del mismo cliente',
        nextActionType: null, nextActionAt: null, nextActionOwnerEmail: null, deadlineStartedAt: null,
      } });

      for (const category of new Set(staying.map(row => row.category))) {
        const rows = staying.filter(row => row.category === category);
        const owners = [...new Set(rows.map(row => email(row.advisorEmail)).filter(Boolean))];
        const target = email(input.advisors?.find(row => row.category === category)?.email) || (owners.length === 1 ? owners[0] : '');
        if (!target && owners.length > 1) throw new BadRequestException(`Elige qué asesor se queda con ${category.toUpperCase()}`);
        if (!target || rows.every(row => email(row.advisorEmail) === target)) continue;
        const eligible = withProspectiaAccount(
          advisorsForCategory(directory, category, rows.map(row => row.waProgram), linesOf(rows, lineByCycle)), rows, agents);
        if (!eligible.includes(target)) throw new BadRequestException(`${target} no puede atender todos los ciclos de ${category.toUpperCase()}: elige otro asesor`);
        await assignGroup(tx, rows, target, input.actorEmail, 'Fichas repetidas unidas');
      }

      await tx.educacionPersonMatchReview.create({ data: {
        id: randomUUID(), candidatePersonId: keepId, phone: other.phone, email: other.email, reason: 'misma_persona', status: 'linked',
        payload: JSON.parse(JSON.stringify({ merged: other, kept_before: keep, closed_cycles: [...closing] })) as Prisma.InputJsonValue,
        resolvedAt: new Date(), resolvedByEmail: input.actorEmail,
      } });
      return { person_id: keepId };
    }, { timeout: 20_000 });
    this.waQueue?.invalidate();
    return result;
  }

  private async moveEverything(tx: Db, keep: EducacionPerson, other: EducacionPerson, actorEmail: string) {
    const from = { personId: other.id };
    const to = { personId: keep.id };
    if (other.familyId) await joinFamily(tx, [keep.id, other.id], { source: 'manual', actorEmail });
    const opportunities = await tx.educacionOpportunity.findMany({ where: from, select: { id: true } });
    await tx.educacionOpportunity.updateMany({ where: { id: { in: opportunities.map(row => row.id) } }, data: to });
    await tx.educacionOpportunity.updateMany({ where: { beneficiaryPersonId: other.id }, data: { beneficiaryPersonId: keep.id } });
    // El contacto como participante se guarda como «sin beneficiario».
    await tx.educacionOpportunity.updateMany({ where: { personId: keep.id, beneficiaryPersonId: keep.id }, data: { beneficiaryPersonId: null } });
    await tx.educacionPaymentReport.updateMany({ where: { participantId: other.id }, data: { participantId: keep.id } });
    await tx.educacionCapture.updateMany({ where: from, data: to });
    await tx.educacionPersonChannelRef.updateMany({ where: from, data: to });

    const known = new Set(phonesOf(keep).map(phoneKey));
    const phones = [...phonesOf(keep), ...phonesOf(other).filter(value => !known.has(phoneKey(value)))];
    const aliases = [
      { channel: ALIAS.waContact, externalId: other.waContactId?.toString(), kept: keep.waContactId?.toString() },
      { channel: ALIAS.prospectia, externalId: other.prospectiaContactId, kept: keep.prospectiaContactId },
      { channel: ALIAS.email, externalId: email(other.email), kept: email(keep.email) },
    ].flatMap(row => row.externalId && row.kept && row.externalId !== row.kept
      ? [{ id: randomUUID(), personId: keep.id, channel: row.channel, externalId: row.externalId }] : []);
    if (aliases.length) await tx.educacionPersonChannelRef.createMany({ data: aliases, skipDuplicates: true });
    await tx.educacionPerson.update({ where: { id: other.id }, data: {
      phone: null, phones: Prisma.DbNull, email: null, documentId: null, waContactId: null, prospectiaContactId: null,
      familyId: null, familyRole: null, mergedIntoId: keep.id,
    } });
    await tx.educacionPerson.update({ where: { id: keep.id }, data: {
      // Nombre y apellido van juntos: los perfiles de WhatsApp ponen todo en el nombre.
      ...(keep.name ? {} : { name: other.name, lastName: other.lastName }),
      phone: keep.phone || other.phone, phones: phones.length ? [...new Set(phones)] : Prisma.DbNull,
      email: keep.email || other.email, documentId: keep.documentId || other.documentId,
      documentType: keep.documentId ? keep.documentType : other.documentType ?? keep.documentType,
      gender: keep.gender || other.gender, address: keep.address || other.address, birthDate: keep.birthDate ?? other.birthDate,
      // Distrito y departamento van juntos: no se mezclan los de una ficha con los de la otra.
      ...(keep.district || keep.department ? {} : { district: other.district, department: other.department }),
      waContactId: keep.waContactId ?? other.waContactId, prospectiaContactId: keep.prospectiaContactId ?? other.prospectiaContactId,
      familyRole: keep.familyRole || other.familyRole,
    } });
  }
}
