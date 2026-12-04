import { Prisma, PrismaClient } from '@prisma/client';
import { parseArgs } from 'node:util';
import { normalizeEducacionStage } from '../../src/modules/crm-educacion/educacion-stages';

/**
 * Lee la copia de WhatsApp en 127.0.0.1:5435 y prepara la importación
 * para mali_one_crm_test en 127.0.0.1:5433. Requiere CRM_IMPORT_WA_URL y
 * CRM_IMPORT_ONE_URL. Por defecto emite el plan en solo lectura.
 * --apply-local escribe el plan completo como una transacción de ensayo.
 */

type WaCycle = {
  id: number;
  person_id: number;
  contact_id: number;
  category: string;
  one_person_id: string | null;
  name: string | null;
  last_name: string | null;
  phone: string | null;
  email: string | null;
  dni: string | null;
  advisor_email: string | null;
  stage: string | null;
  requires_review: boolean;
  started_at: Date;
  last_interaction_at: Date;
  closed_at: Date | null;
  close_reason: string | null;
  promise_at: Date | null;
  lost_reason: string | null;
};
type WaEntry = {
  id: number;
  cycle_id: number;
  channel: string;
  source_label: string | null;
  occurred_at: Date;
  classification: string;
  course: string | null;
};
type WaConversation = { cycle_id: number; conversation_id: number; linked_at: Date; unlinked_at: Date | null };

const batchSize = 500;
const clean = (value: string | null | undefined) => value?.trim() || null;
const numericKey = (value: string | null | undefined) => value?.replace(/\D/g, '') || null;
const emailKey = (value: string | null | undefined) => clean(value)?.toLowerCase() ?? null;
const phoneKey = (value: string | null | undefined) => {
  const digits = numericKey(value);
  return digits && /^9\d{8}$/.test(digits) ? `51${digits}` : digits;
};

function addKey<K, V>(map: Map<K, Set<V>>, key: K | null | undefined, value: V) {
  if (key == null) return;
  const values = map.get(key) ?? new Set<V>();
  values.add(value);
  map.set(key, values);
}

function groupBy<T, K>(values: T[], keyOf: (value: T) => K) {
  const groups = new Map<K, T[]>();
  for (const value of values) {
    const key = keyOf(value);
    const group = groups.get(key);
    if (group) group.push(value);
    else groups.set(key, [value]);
  }
  return groups;
}

function union<T>(sets: Iterable<Iterable<T> | undefined>) {
  const result = new Set<T>();
  for (const items of sets) {
    for (const item of items ?? []) result.add(item);
  }
  return result;
}

function requireLocalUrl(name: string, port: string, database?: string) {
  const raw = process.env[name];
  if (!raw) throw new Error(`Falta ${name}`);
  const url = new URL(raw);
  if (url.protocol !== 'postgresql:' || url.hostname !== '127.0.0.1' || url.port !== port
    || !url.pathname.slice(1) || (database && url.pathname !== `/${database}`)
    || url.search || url.hash) {
    throw new Error(`Destino local inválido en ${name}`);
  }
  return raw;
}

async function readWhatsApp(client: PrismaClient) {
  return client.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const [cycles, entries, conversations] = await Promise.all([
      tx.$queryRaw<WaCycle[]>`
        SELECT c.id, c.person_id, c.contact_id, p.mali_one_person_id AS one_person_id,
          COALESCE(NULLIF(TRIM(p.name), ''), t.name) AS name,
          COALESCE(NULLIF(TRIM(p.last_name), ''), t.last_name) AS last_name,
          COALESCE(p.phone, t.phone) AS phone, COALESCE(p.email, t.email) AS email,
          COALESCE(p.dni, t.dni) AS dni, u.email AS advisor_email, s.slug AS stage,
          COALESCE(pr.slug, CASE c.area WHEN 'educacion_ca' THEN 'ca' WHEN 'educacion_ep' THEN 'ep' ELSE 'general' END) AS category,
          c.requires_review, c.started_at, c.last_interaction_at, c.closed_at, c.close_reason,
          c.promise_at, c.lost_reason
        FROM education_lead_cycles c
        JOIN people p ON p.id = c.person_id
        JOIN contacts t ON t.id = c.contact_id
        LEFT JOIN users u ON u.id = c.assigned_user_id
        LEFT JOIN lead_status_definitions s ON s.id = c.lead_status_id
        LEFT JOIN business_programs pr ON pr.id = c.program_id
        WHERE c.area IN ('educacion', 'educacion_ca', 'educacion_ep')
        ORDER BY c.id`,
      tx.$queryRaw<WaEntry[]>`
        SELECT e.id, e.cycle_id, e.channel, COALESCE(e.source_label, o.source_label) AS source_label, e.occurred_at, e.classification,
          COALESCE(o.payload->>'curso', o.payload->>'course', o.payload->>'interest_course') AS course
        FROM education_lead_entries e
        JOIN education_lead_cycles c ON c.id = e.cycle_id
        LEFT JOIN contact_origins o ON o.id = e.origin_id
        WHERE c.area IN ('educacion', 'educacion_ca', 'educacion_ep')
        ORDER BY e.occurred_at, e.id`,
      tx.$queryRaw<WaConversation[]>`
        SELECT l.cycle_id, l.conversation_id, l.linked_at, l.unlinked_at
        FROM education_lead_conversation_links l
        JOIN education_lead_cycles c ON c.id = l.cycle_id
        WHERE c.area IN ('educacion', 'educacion_ca', 'educacion_ep')
        ORDER BY l.linked_at, l.id`,
    ]);
    return { cycles, entries, conversations };
  }, { isolationLevel: 'RepeatableRead', timeout: 120_000 });
}

function cycleState(cycle: WaCycle, paymentConfirmed: boolean) {
  const stage = normalizeEducacionStage(cycle.stage);
  if (stage === 'venta_exitosa' && (!paymentConfirmed || !cycle.closed_at)) {
    return { stageSlug: 'venta_por_verificar', closeReason: cycle.closed_at ? 'venta_por_verificar' : null };
  }
  if (!cycle.closed_at) return { stageSlug: stage, closeReason: null };
  if (cycle.close_reason === 'expired') return { stageSlug: 'inactividad', closeReason: 'inactividad' };
  if (['venta_exitosa', 'no_interesado', 'sin_respuesta', 'inactividad'].includes(stage)) {
    return { stageSlug: stage, closeReason: stage };
  }
  return { stageSlug: 'cierre_historico', closeReason: 'cierre_historico' };
}

async function inBatches<T>(items: T[], write: (batch: T[]) => Promise<{ count: number }>) {
  let count = 0;
  for (let offset = 0; offset < items.length; offset += batchSize) {
    count += (await write(items.slice(offset, offset + batchSize))).count;
  }
  if (count !== items.length) {
    throw new Error('La copia cambió durante el ensayo. La transacción se revertirá.');
  }
}

async function planAndImport(tx: Prisma.TransactionClient, source: Awaited<ReturnType<typeof readWhatsApp>>, apply: boolean) {
  if (apply) {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(593010, 17)`;
  } else {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  }
  const [people, refs, existing, captures, reviews, sales] = await Promise.all([
    tx.educacionPerson.findMany({ select: { id: true, waContactId: true, phone: true, phones: true, email: true, documentId: true } }),
    tx.educacionPersonChannelRef.findMany({ where: { channel: 'wa_person' }, select: { externalId: true, personId: true } }),
    tx.educacionOpportunity.findMany({ where: { OR: [{ waCycleId: { not: null } }, { waContactId: { not: null } }] }, select: { id: true, waCycleId: true, waContactId: true, personId: true } }),
    tx.educacionCapture.findMany({ where: { sourceChannel: 'wa_entry' }, select: { externalId: true } }),
    tx.educacionPersonMatchReview.findMany({ where: { reason: { startsWith: 'wa_import_' } }, select: { id: true } }),
    tx.educacionSale.findMany({
      where: { waCycleId: { not: null }, status: 'won', applications: { some: { reversedAt: null } } },
      select: { waCycleId: true },
    }),
  ]);
  const knownPeople = new Set(people.map(person => person.id));
  const refsByPerson = new Map(refs.map(ref => [ref.externalId, ref.personId]));
  const directContacts = new Map<number, Set<string>>();
  const looseIdentity = new Map<string, Set<string>>();
  for (const person of people) {
    addKey(directContacts, person.waContactId, person.id);
    const phones = [person.phone, ...(Array.isArray(person.phones) ? person.phones.filter((p): p is string => typeof p === 'string') : [])];
    for (const phone of phones) insertIdentity('phone', phoneKey(phone), person.id);
    insertIdentity('email', emailKey(person.email), person.id);
    insertIdentity('document', numericKey(person.documentId), person.id);
  }
  function insertIdentity(type: string, key: string | null, id: string) {
    if (key) addKey(looseIdentity, `${type}:${key}`, id);
  }
  function candidatesByIdentity(cycle: WaCycle) {
    const keys = [`phone:${phoneKey(cycle.phone)}`, `email:${emailKey(cycle.email)}`, `document:${numericKey(cycle.dni)}`];
    return union(keys.map(key => looseIdentity.get(key)));
  }
  for (const cycle of existing) addKey(directContacts, cycle.waContactId, cycle.personId);
  const existingByCycle = groupBy(existing.filter(row => row.waCycleId !== null), row => row.waCycleId!);
  const entriesByCycle = groupBy(source.entries, entry => entry.cycle_id);
  const conversationsByCycle = groupBy(source.conversations, conversation => conversation.cycle_id);
  const captureIds = new Set(captures.map(row => row.externalId));
  const reviewIds = new Set(reviews.map(row => row.id));
  const confirmedCycleIds = new Set(sales.map(row => row.waCycleId));

  const newPeople: Prisma.EducacionPersonCreateManyInput[] = [];
  const newRefs: Prisma.EducacionPersonChannelRefCreateManyInput[] = [];
  const newCycles: Prisma.EducacionOpportunityCreateManyInput[] = [];
  const newCaptures: Prisma.EducacionCaptureCreateManyInput[] = [];
  const newReviews: Prisma.EducacionPersonMatchReviewCreateManyInput[] = [];
  const report = { sourceCycles: source.cycles.length, sourcePeople: 0, linkedCycles: 0,
    unmatchedCyclesForReview: 0, ambiguousPeople: 0, newPeople: 0, existingPeople: 0,
    newCycles: 0, openCyclesToImport: 0, closedCyclesToImport: 0,
    historicalSalesForReview: 0, newCaptures: 0, newReviews: 0 };

  for (const [waPersonId, cycles] of groupBy(source.cycles, cycle => cycle.person_id)) {
    report.sourcePeople++;
    const externalId = String(waPersonId);
    const ref = refsByPerson.get(externalId);
    const explicit = union(cycles.flatMap(cycle => [
      directContacts.get(cycle.contact_id),
      existingByCycle.get(cycle.id)?.map(row => row.personId),
      cycle.one_person_id && knownPeople.has(cycle.one_person_id) ? [cycle.one_person_id] : undefined,
    ]));
    if (ref) explicit.add(ref);
    const loose = union(cycles.map(candidatesByIdentity));
    const conflictingCycleLink = cycles.some(cycle => (existingByCycle.get(cycle.id)?.length ?? 0) > 1);
    const conflict = conflictingCycleLink || explicit.size > 1 || (explicit.size === 0 && loose.size > 0);
    const first = cycles[0];
    const reviewId = `waimport-review-${externalId}`;
    let personId = explicit.size === 1 ? [...explicit][0] : null;
    if (conflict) {
      report.ambiguousPeople++;
      if (!reviewIds.has(reviewId)) newReviews.push({
        id: reviewId,
        candidatePersonId: explicit.size + loose.size === 1 ? [...explicit, ...loose][0] : null,
        phone: clean(first.phone), email: emailKey(first.email),
        reason: conflictingCycleLink ? 'wa_import_multiple_cycle_links' :
          explicit.size > 1 ? 'wa_import_conflicting_links' : 'wa_import_identity_requires_review',
        payload: { waPersonId, waCycleIds: cycles.map(cycle => cycle.id), candidatePersonIds: [...new Set([...explicit, ...loose])] },
      });
    } else {
      if (!personId) {
        personId = `waimport-person-${externalId}`;
        newPeople.push({
          id: personId, waContactId: first.contact_id,
          name: clean(first.name), lastName: clean(first.last_name),
          phone: phoneKey(first.phone) ? `+${phoneKey(first.phone)}` : null,
          email: emailKey(first.email), documentId: clean(first.dni),
        });
        report.newPeople++;
      } else {
        report.existingPeople++;
      }
      if (!ref) newRefs.push({ channel: 'wa_person', externalId, personId, label: 'Importación histórica de mali-whatsapp' });
    }

    for (const cycle of cycles) {
      const existingCycle = existingByCycle.get(cycle.id) ?? [];
      const entries = entriesByCycle.get(cycle.id) ?? [];
      let opportunityId: string;
      let contactPersonId: string;
      if (existingCycle.length === 1) {
        report.linkedCycles++;
        ({ id: opportunityId, personId: contactPersonId } = existingCycle[0]);
      } else if (conflict || !personId) {
        report.unmatchedCyclesForReview++;
        continue;
      } else {
        opportunityId = `waimport-cycle-${cycle.id}`;
        contactPersonId = personId;
        const state = cycleState(cycle, confirmedCycleIds.has(cycle.id));
        if (state.stageSlug === 'venta_por_verificar') report.historicalSalesForReview++;
        if (cycle.closed_at) report.closedCyclesToImport++;
        else report.openCyclesToImport++;
        const latestCourse = entries.reduce<string | null>((course, entry) => clean(entry.course) ?? course, null);
        newCycles.push({
          id: opportunityId, personId, channel: 'wa_mirror', externalId: String(cycle.id),
          category: ['ca', 'ep'].includes(cycle.category) ? cycle.category : 'general',
          commercialAuthority: 'wa', advisorEmail: emailKey(cycle.advisor_email),
          waCycleId: cycle.id, waContactId: cycle.contact_id,
          ...state, requiresReview: cycle.requires_review || state.stageSlug === 'venta_por_verificar',
          createdAt: cycle.started_at, lastInteractionAt: cycle.last_interaction_at,
          closedAt: cycle.closed_at, sourceLabel: entries[0]?.source_label || entries[0]?.channel || 'mali-whatsapp',
          interestCourse: clean(latestCourse),
          inactivitySide: null,
          payload: {
            waImport: {
              personId: waPersonId, areaCategory: cycle.category, stage: cycle.stage,
              closeReason: cycle.close_reason, lostReason: cycle.lost_reason, promiseAt: cycle.promise_at?.toISOString() ?? null,
              conversations: (conversationsByCycle.get(cycle.id) ?? []).map(item => ({
                id: item.conversation_id, linkedAt: item.linked_at.toISOString(),
                unlinkedAt: item.unlinked_at?.toISOString() ?? null,
              })),
            },
          },
        });
      }
      for (const entry of entries) {
        const entryId = String(entry.id);
        if (!captureIds.has(entryId)) newCaptures.push({
          sourceChannel: 'wa_entry', externalId: entryId, personId: contactPersonId, opportunityId,
          createdAt: entry.occurred_at,
          payload: { waCycleId: cycle.id, channel: entry.channel, sourceLabel: entry.source_label, classification: entry.classification },
        });
      }
    }
  }
  report.newCycles = newCycles.length;
  report.newCaptures = newCaptures.length;
  report.newReviews = newReviews.length;
  if (report.linkedCycles + report.newCycles + report.unmatchedCyclesForReview !== report.sourceCycles) {
    throw new Error('El conteo de ciclos de origen no concilia');
  }
  if (apply) {
    await inBatches(newPeople, data => tx.educacionPerson.createMany({ data }));
    await inBatches(newRefs, data => tx.educacionPersonChannelRef.createMany({ data }));
    await inBatches(newCycles, data => tx.educacionOpportunity.createMany({ data }));
    await inBatches(newCaptures, data => tx.educacionCapture.createMany({ data }));
    await inBatches(newReviews, data => tx.educacionPersonMatchReview.createMany({ data }));
  }
  return report;
}

async function main() {
  const { values } = parseArgs({ options: { 'apply-local': { type: 'boolean' } } });
  const apply = values['apply-local'] ?? false;
  const waUrl = requireLocalUrl('CRM_IMPORT_WA_URL', '5435');
  const oneUrl = requireLocalUrl('CRM_IMPORT_ONE_URL', '5433', 'mali_one_crm_test');
  const wa = new PrismaClient({ datasourceUrl: waUrl });
  const one = new PrismaClient({ datasourceUrl: oneUrl });
  try {
    const source = await readWhatsApp(wa);
    const report = await one.$transaction(tx => planAndImport(tx, source, apply), {
      isolationLevel: 'Serializable', timeout: 180_000,
    });
    console.log(JSON.stringify({ mode: apply ? 'apply-local' : 'plan-local', ...report }, null, 2));
  } finally {
    await Promise.all([wa.$disconnect(), one.$disconnect()]);
  }
}

void main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Error de importación');
  process.exitCode = 1;
});
