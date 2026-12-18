import type { Prisma } from '@prisma/client';

type Db = Pick<Prisma.TransactionClient, 'educacionOpportunity' | 'educacionCapture'>;

/**
 * Ciclo de ONE de un ciclo de mali-whatsapp. Si su llegada se unió a otro ciclo de ONE (misma persona y programa por
 * otra línea), ese ciclo guarda solo el primer waCycleId: se encuentra por la captura de la llegada.
 */
export async function opportunityIdForWaCycle(db: Db, waCycleId: number): Promise<string | null> {
  const linked = await db.educacionOpportunity.findFirst({
    where: { waCycleId }, orderBy: { createdAt: 'desc' }, select: { id: true },
  });
  if (linked) return linked.id;
  const joined = await db.educacionCapture.findFirst({
    where: { opportunityId: { not: null }, payload: { path: ['wa_cycle_id'], equals: waCycleId } },
    orderBy: { createdAt: 'desc' }, select: { opportunityId: true },
  });
  return joined?.opportunityId ?? null;
}
