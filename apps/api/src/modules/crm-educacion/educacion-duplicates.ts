import type { Prisma } from '@prisma/client';
import { findPersonIdsByPhone, phoneKey } from './educacion-person-phone';
import { normalizeEducacionStage } from './educacion-stages';

type Db = Prisma.TransactionClient;
type Signals = { id: string; phone: string | null; phones: Prisma.JsonValue; email: string | null; documentId: string | null };

/** Decisión del coordinador: son personas distintas aunque compartan teléfono o correo. */
export const DISTINCT = 'personas_distintas';
export const pairKey = (a: string, b: string) => [a, b].sort().join(' ');
export const phonesOf = (person: Pick<Signals, 'phone' | 'phones'>) =>
  [person.phone, ...(Array.isArray(person.phones) ? person.phones.map(String) : [])].filter((value): value is string => Boolean(phoneKey(value)));
export const email = (value?: string | null) => value?.trim().toLowerCase() || '';

/** Dos documentos distintos son dos personas, aunque compartan teléfono o correo. */
export const otherDocument = (a: string | null, b: string | null) =>
  Boolean(a?.trim() && b?.trim() && a.trim().toUpperCase() !== b.trim().toUpperCase());

export async function distinctPairs(db: Db) {
  const rows = await db.educacionPersonMatchReview.findMany({ where: { reason: DISTINCT, status: 'dismissed' }, select: { payload: true } });
  return new Set(rows.map(row => (row.payload as { pair?: string } | null)?.pair));
}

/**
 * Otras fichas que escribieron por su cuenta con el mismo teléfono, correo o documento, y sus ciclos abiertos.
 * Un alumno que solo usa los datos del papá no cuenta: no es contacto de ningún ciclo.
 */
export async function possibleDuplicates(db: Db, person: Signals) {
  const mail = email(person.email);
  const documentId = person.documentId?.trim();
  const phoneKeys = [...new Set(phonesOf(person).map(value => phoneKey(value)!))];
  const byPhone = (await Promise.all(phoneKeys.map(key => findPersonIdsByPhone(db, key)))).flat();
  const rows = await db.educacionPerson.findMany({
    where: {
      id: { not: person.id }, mergedIntoId: null, opportunitiesAsContact: { some: {} },
      OR: [
        { id: { in: byPhone } },
        ...(mail.includes('@') ? [{ email: { equals: mail, mode: 'insensitive' as const } }] : []),
        ...(documentId ? [{ documentId: { equals: documentId, mode: 'insensitive' as const } }] : []),
      ],
    },
    orderBy: { createdAt: 'asc' }, take: 10,
    select: {
      id: true, name: true, lastName: true, documentId: true,
      opportunitiesAsContact: { where: { closedAt: null }, select: { id: true, category: true, advisorEmail: true, stageSlug: true } },
    },
  });
  if (!rows.length) return [];
  const distinct = await distinctPairs(db);
  return rows.filter(row => !otherDocument(person.documentId, row.documentId) && !distinct.has(pairKey(person.id, row.id))).map(row => ({
    id: row.id,
    name: [row.name, row.lastName].filter(Boolean).join(' ') || 'Sin nombre',
    open_cycles: row.opportunitiesAsContact.map(cycle => ({
      id: cycle.id, category: cycle.category, advisor_email: cycle.advisorEmail, stage_slug: normalizeEducacionStage(cycle.stageSlug),
    })),
  }));
}

type Duplicate = Awaited<ReturnType<typeof possibleDuplicates>>[number];

/** Aviso para quien va a reportar un pago en `category`; null si ninguna ficha repetida tiene un ciclo abierto ahí. */
export function duplicateNotice(duplicates: Duplicate[], category: string): string | null {
  for (const duplicate of duplicates) {
    const cycles = duplicate.open_cycles.filter(row => [row.category, category].includes('general') || row.category === category);
    const cycle = cycles.find(row => row.stage_slug === 'pago_reportado') ?? cycles[0];
    if (cycle) return `Este cliente ya tiene otra ficha (${duplicate.name}) con un ciclo abierto de ${cycle.advisor_email ?? 'nadie aún'}`
      + `${cycle.stage_slug === 'pago_reportado' ? ' y un pago reportado' : ''}. `
      + 'Pide a coordinación que lo resuelva en «Fichas repetidas» antes de reportar el pago.';
  }
  return null;
}
