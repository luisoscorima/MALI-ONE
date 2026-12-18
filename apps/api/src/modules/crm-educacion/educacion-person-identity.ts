import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { findPersonIdsByPhone, phoneKey } from './educacion-person-phone';
import { DOCUMENT_PATTERN } from './educacion-sale-data';

/** Todo lo que un canal sabe de quien escribe. Cualquiera puede faltar (p. ej. WhatsApp solo con @usuario). */
export type PersonSignals = {
  waContactId?: number | null;
  /** BSUID de WhatsApp: estable por negocio, existe aunque no haya teléfono. */
  waUserId?: string | null;
  waUsername?: string | null;
  prospectiaContactId?: string | null;
  documentId?: string | null;
  email?: string | null;
  phone?: string | null;
  name?: string | null;
  lastName?: string | null;
};

/** De la más fuerte a la más débil. El @usuario se puede cambiar o reutilizar: nunca decide contra otra señal. */
export type SignalName = 'wa_contact' | 'wa_user' | 'prospectia' | 'documento' | 'correo' | 'telefono' | 'wa_username';

export type SignalMatch = {
  personId: string | null;
  matchedBy: SignalName | null;
  /** Coincidencias por señal (ids, la persona más antigua primero). */
  hits: Partial<Record<SignalName, string[]>>;
  /** La señal ganadora apunta a varias personas o alguna señal fuerte apunta a otra persona. */
  ambiguous: boolean;
};

type Db = Prisma.TransactionClient;
const WA_USER = 'wa_user';
const WA_USERNAME = 'wa_username';
/** Identificadores de una ficha unida a otra que no caben en sus columnas: siguen llevando a la ficha que quedó. */
export const ALIAS = { waContact: 'alias_wa_contact', prospectia: 'alias_prospectia', email: 'alias_correo' } as const;

function normalize(signals: PersonSignals) {
  const text = (value?: string | null) => value?.trim() || null;
  const email = text(signals.email)?.toLowerCase() ?? null;
  const documentId = text(signals.documentId)?.toUpperCase() ?? null;
  return {
    waContactId: Number.isSafeInteger(signals.waContactId) ? signals.waContactId! : null,
    waUserId: text(signals.waUserId),
    waUsername: text(signals.waUsername)?.replace(/^@/, '').toLowerCase() || null,
    prospectiaContactId: text(signals.prospectiaContactId),
    documentId: documentId && DOCUMENT_PATTERN.test(documentId) ? documentId : null,
    email: email?.includes('@') ? email : null,
    phone: phoneKey(signals.phone) ? text(signals.phone) : null,
    name: text(signals.name),
    lastName: text(signals.lastName),
  };
}

const ids = (rows: Array<{ id?: string; personId?: string }>) => rows.map((row) => (row.id ?? row.personId)!);
const oldest = { orderBy: { createdAt: 'asc' as const }, take: 3, select: { id: true } };

/** Busca a la persona con todas las señales a la vez y elige la más fuerte que coincide. */
export async function matchPersonBySignals(db: Db, signals: PersonSignals): Promise<SignalMatch> {
  const s = normalize(signals);
  const ref = (channel: string, externalId: string) => db.educacionPersonChannelRef.findMany({
    where: { channel, externalId }, select: { personId: true },
  });
  const [waContact, waUser, prospectia, documento, correo, telefono, waContactAlias, prospectiaAlias, correoAlias] = await Promise.all([
    s.waContactId != null ? db.educacionPerson.findMany({ where: { waContactId: s.waContactId }, ...oldest }) : [],
    s.waUserId ? ref(WA_USER, s.waUserId) : [],
    s.prospectiaContactId ? db.educacionPerson.findMany({ where: { prospectiaContactId: s.prospectiaContactId }, ...oldest }) : [],
    s.documentId ? db.educacionPerson.findMany({ where: { documentId: { equals: s.documentId, mode: 'insensitive' } }, ...oldest }) : [],
    s.email ? db.educacionPerson.findMany({ where: { email: { equals: s.email, mode: 'insensitive' } }, ...oldest }) : [],
    s.phone ? findPersonIdsByPhone(db, s.phone) : [],
    s.waContactId != null ? ref(ALIAS.waContact, String(s.waContactId)) : [],
    s.prospectiaContactId ? ref(ALIAS.prospectia, s.prospectiaContactId) : [],
    s.email ? ref(ALIAS.email, s.email) : [],
  ]);
  const strong: Array<[SignalName, string[]]> = ([
    ['wa_contact', ids([...waContact, ...waContactAlias])], ['wa_user', ids(waUser)],
    ['prospectia', ids([...prospectia, ...prospectiaAlias])],
    ['documento', ids(documento)], ['correo', ids([...correo, ...correoAlias])], ['telefono', telefono],
  ] as Array<[SignalName, string[]]>).filter(([, found]) => found.length);
  const hits: SignalMatch['hits'] = Object.fromEntries(strong);

  if (strong.length) {
    const [matchedBy, found] = strong[0];
    const personId = found[0];
    const ambiguous = found.length > 1 || strong.some(([, other]) => !other.includes(personId));
    return { personId, matchedBy, hits, ambiguous };
  }
  if (s.waUsername) {
    const byUsername = ids(await ref(WA_USERNAME, s.waUsername));
    if (byUsername.length) {
      hits.wa_username = byUsername;
      return { personId: byUsername[0], matchedBy: 'wa_username', hits, ambiguous: false };
    }
  }
  return { personId: null, matchedBy: null, hits, ambiguous: false };
}

/** La persona aprende las señales nuevas: lo confirmado no se pisa, solo se rellenan vacíos. */
export async function rememberSignals(db: Db, personId: string, signals: PersonSignals) {
  const s = normalize(signals);
  const person = await db.educacionPerson.findUniqueOrThrow({ where: { id: personId } });
  const phones = Array.isArray(person.phones) ? person.phones.map(String).filter(Boolean) : [];
  const key = phoneKey(s.phone);
  if (s.phone && key && ![person.phone, ...phones].some((known) => phoneKey(known) === key)) phones.push(s.phone);
  await db.educacionPerson.update({
    where: { id: personId },
    data: {
      name: person.name || s.name,
      lastName: person.lastName || s.lastName,
      email: person.email || s.email,
      documentId: person.documentId || s.documentId,
      phone: person.phone || s.phone,
      phones: phones.length ? (phones as Prisma.InputJsonValue) : Prisma.JsonNull,
      waContactId: person.waContactId ?? s.waContactId,
      prospectiaContactId: person.prospectiaContactId ?? s.prospectiaContactId,
    },
  });
  const refs = [
    ...(s.waUserId ? [{ channel: WA_USER, externalId: s.waUserId }] : []),
    ...(s.waUsername ? [{ channel: WA_USERNAME, externalId: s.waUsername }] : []),
  ];
  // Un BSUID o @usuario ya tomado por otra ficha no se mueve: eso se decide en revisión.
  if (refs.length) await db.educacionPersonChannelRef.createMany({
    data: refs.map((row) => ({ id: randomUUID(), personId, ...row })), skipDuplicates: true,
  });
}

/**
 * Reconoce (o crea) a la persona combinando todas sus señales.
 * Si las señales se contradicen no fusiona: usa la más fuerte y deja la duda en «Por revisar».
 * `notSameAs`: el participante que comparte teléfono con el contacto es otra persona (hijo que escribe desde el celular del papá).
 */
export async function resolvePersonBySignals(
  db: Db,
  signals: PersonSignals,
  context: { channel: string; externalId: string; notSameAs?: string },
): Promise<{ personId: string; ambiguous: boolean; created: boolean }> {
  // Dos llegadas a la vez de la misma persona: la segunda espera y encuentra la ficha de la primera.
  const key = phoneKey(signals.phone) ?? signals.email?.trim().toLowerCase();
  if (key) await db.$executeRaw`SELECT pg_advisory_xact_lock(20261217::integer, hashtext(${key}))`;
  const match = await matchPersonBySignals(db, signals);
  const sharedPhone = Boolean(context.notSameAs) && match.matchedBy === 'telefono' && match.personId === context.notSameAs;
  if (match.ambiguous || sharedPhone) {
    const s = normalize(signals);
    await db.educacionPersonMatchReview.create({
      data: {
        id: randomUUID(),
        candidatePersonId: match.personId,
        phone: s.phone,
        email: s.email,
        reason: sharedPhone ? 'telefono_compartido_beneficiario' : 'senales_en_conflicto',
        payload: { matched_by: match.matchedBy, hits: match.hits, channel: context.channel, external_id: context.externalId } as Prisma.InputJsonValue,
      },
    });
  }
  if (match.personId && !sharedPhone) {
    // Con señales en conflicto no se mezclan datos: la ficha elegida no aprende nada hasta revisar.
    if (!match.ambiguous) await rememberSignals(db, match.personId, signals);
    return { personId: match.personId, ambiguous: match.ambiguous, created: false };
  }
  const s = normalize(signals);
  const person = await db.educacionPerson.create({
    data: {
      id: randomUUID(),
      name: s.name, lastName: s.lastName, email: s.email, documentId: s.documentId,
      phone: s.phone, phones: s.phone ? ([s.phone] as Prisma.InputJsonValue) : Prisma.JsonNull,
      // Si la ficha es del participante, los ids del canal siguen siendo del contacto.
      waContactId: sharedPhone ? null : s.waContactId,
      prospectiaContactId: sharedPhone ? null : s.prospectiaContactId,
    },
  });
  if (!sharedPhone) await rememberSignals(db, person.id, signals);
  return { personId: person.id, ambiguous: sharedPhone, created: true };
}
