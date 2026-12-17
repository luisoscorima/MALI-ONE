import { ConflictException, ForbiddenException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import { limaDayKey, normalizeEducacionStage } from './educacion-stages';

/** 8 toques sin respuesta del cliente → 24 h después se cierra como Sin respuesta. */
export const MAX_TOUCHES = 8;

/**
 * Canal del toque. Cuenta como mucho un toque por canal y por día (hora de Lima):
 * 13 mensajes por Mali WhatsApp + 11 llamadas en el mismo día = 2 toques.
 */
export type TouchChannel = 'llamada' | 'mali_whatsapp' | 'prospectia' | 'masivo' | 'manual' | 'whatsapp_corporativo' | 'presencial' | 'correo';

const STAGE_SOURCE: Record<TouchChannel, string> = {
  whatsapp_corporativo: 'mali_one', presencial: 'mali_one', correo: 'mali_one',
  llamada: 'anura', mali_whatsapp: 'mali_whatsapp', prospectia: 'prospectia', masivo: 'mali_whatsapp', manual: 'mali_one',
};

type Tx = Prisma.TransactionClient;

export function canTouchCycle(
  cycle: { advisorEmail: string | null; nextActionOwnerEmail: string | null },
  actor: string, absent: Set<string>,
) {
  const owner = cycle.advisorEmail?.trim().toLowerCase();
  const email = actor.trim().toLowerCase();
  return Boolean(owner && email && (owner === email || (
    cycle.nextActionOwnerEmail?.trim().toLowerCase() === email && absent.has(owner) && !absent.has(email)
  )));
}

/**
 * Intento de contacto de nuestro lado. Siempre queda en el historial; suma toque si es el primero
 * del canal en el día. Desde Por contactar pasa a Contactado (con o sin respuesta).
 * Debe ejecutarse dentro de una transacción: bloquea el ciclo para no contar dos veces.
 */
export async function recordTouch(tx: Tx, input: {
  opportunityId: string;
  channel: TouchChannel;
  /** Para llamadas: anura | manual. Para mensajes se usa el canal. */
  platform?: string;
  requireOwner?: boolean;
  at?: Date;
  actorEmail?: string | null;
  externalRef?: string | null;
  notes?: string | null;
}) {
  const at = input.at ?? new Date();
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(20261211::integer, hashtext(${input.opportunityId}))`;
  if (input.requireOwner) {
    await tx.$queryRaw`SELECT id FROM "EducacionOpportunity" WHERE id = ${input.opportunityId} FOR UPDATE`;
  }
  const opp = await tx.educacionOpportunity.findUnique({
    where: { id: input.opportunityId },
    select: {
      advisorEmail: true, nextActionOwnerEmail: true,
      id: true, closedAt: true, stageSlug: true, lastInteractionAt: true,
      totalCallAttempts: true, totalMessageAttempts: true, eighthAttemptAt: true,
      nextActionType: true, nextActionAt: true,
    },
  });
  if (!opp || opp.closedAt) {
    if (input.requireOwner) throw new ConflictException('Este ciclo ya no está abierto. Vuelve a buscar el lead.');
    return { recorded: false as const, reason: 'cerrado_o_inexistente' };
  }

  const dayKey = limaDayKey(at);
  if (input.requireOwner) {
    const absent = await tx.educacionAdvisorAvailability.findMany({
      where: { dayKey, available: false }, select: { advisorEmail: true },
    });
    if (!canTouchCycle(opp, input.actorEmail ?? '', new Set(absent.map(r => r.advisorEmail.toLowerCase())))) {
      throw new ForbiddenException('Solo el titular o su cobertura vigente puede registrar este toque.');
    }
  }
  // La api y el worker pueden aplicar el mismo mensaje o llamada a la vez.
  if (input.externalRef && await tx.educacionAttemptLog.count({
    where: { opportunityId: opp.id, externalRef: input.externalRef },
  })) return { recorded: false as const, reason: 'duplicado' };
  const kind = input.channel === 'llamada' ? 'call' : 'messaging';
  const platform = kind === 'call' ? input.platform ?? 'manual' : input.channel;
  // countsTowardLimit = cuenta en la racha actual; una respuesta del cliente lo apaga (recordReply).
  const already = await tx.educacionAttemptLog.count({
    where: { opportunityId: opp.id, dayKey, countsTowardLimit: true, kind, ...(kind === 'call' ? {} : { platform }) },
  });
  const counts = already === 0;
  await tx.educacionAttemptLog.create({
    data: {
      id: randomUUID(), createdAt: at, opportunityId: opp.id, kind, platform, dayKey, countsTowardLimit: counts,
      actorEmail: input.actorEmail ?? null, externalRef: input.externalRef ?? null, notes: input.notes ?? null,
    },
  });
  const totalCallAttempts = opp.totalCallAttempts + (counts && kind === 'call' ? 1 : 0);
  const totalMessageAttempts = opp.totalMessageAttempts + (counts && kind === 'messaging' ? 1 : 0);
  const total = totalCallAttempts + totalMessageAttempts;
  const firstContact = normalizeEducacionStage(opp.stageSlug) === 'por_contactar';
  await tx.educacionOpportunity.update({
    where: { id: opp.id },
    data: {
      ...(counts ? {
        totalCallAttempts, totalMessageAttempts,
        ...(total >= MAX_TOUCHES && !opp.eighthAttemptAt ? { eighthAttemptAt: at } : {}),
      } : {}),
      ...(!opp.lastInteractionAt || opp.lastInteractionAt < at ? { lastInteractionAt: at, inactivitySide: 'lead' } : {}),
      // El toque atiende el recordatorio de la observación que ya tocaba (sale de Pendientes); uno futuro se queda.
      ...(opp.nextActionType === 'observacion' && opp.nextActionAt && limaDayKey(opp.nextActionAt) <= dayKey
        ? { nextActionType: null, nextActionAt: null } : {}),
      ...(firstContact ? {
        stageSlug: 'contactado',
        stageChangeActor: input.actorEmail || STAGE_SOURCE[input.channel],
        stageChangeSource: STAGE_SOURCE[input.channel],
        stageChangeNote: 'Primer intento de contacto',
      } : {}),
    },
  });
  return { recorded: true as const, counted: counts, total_attempts: total, contacted: firstContact };
}

/** El cliente respondió en `at`: reinicia los toques hasta ese momento. No cambia la etapa (pasar a Evaluando es manual). */
export async function recordReply(tx: Tx, opportunityId: string, at = new Date()) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(20261211::integer, hashtext(${opportunityId}))`;
  const opp = await tx.educacionOpportunity.findUnique({
    where: { id: opportunityId }, select: { id: true, closedAt: true, lastInteractionAt: true, eighthAttemptAt: true },
  });
  if (!opp || opp.closedAt) return { reset: false };
  await tx.educacionAttemptLog.updateMany({
    where: { opportunityId, countsTowardLimit: true, createdAt: { lte: at } }, data: { countsTowardLimit: false },
  });
  // Una respuesta que llega tarde no borra los toques posteriores a ella.
  // shortcut: un segundo toque del mismo canal y día, posterior a la respuesta, no vuelve a contar (cuenta de menos).
  const later = (kind: string) => tx.educacionAttemptLog.count({ where: { opportunityId, countsTowardLimit: true, kind } });
  const [totalCallAttempts, totalMessageAttempts] = [await later('call'), await later('messaging')];
  await tx.educacionOpportunity.update({
    where: { id: opportunityId },
    data: {
      totalCallAttempts, totalMessageAttempts, callAttemptsOnDay: 0, messageAttemptsOnDay: 0,
      eighthAttemptAt: totalCallAttempts + totalMessageAttempts >= MAX_TOUCHES ? opp.eighthAttemptAt : null,
      ...(!opp.lastInteractionAt || opp.lastInteractionAt <= at ? { lastInteractionAt: at, inactivitySide: 'team' } : {}),
    },
  });
  return { reset: true };
}
