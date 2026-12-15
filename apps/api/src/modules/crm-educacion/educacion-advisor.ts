import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { EducacionWaQueueService } from './educacion-wa-queue.service';

export type AdvisorDirectory = Awaited<ReturnType<EducacionWaQueueService['advisorDirectory']>>;

export async function lockProgram(tx: Prisma.TransactionClient, personId: string, category: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${personId}), hashtext(${category}))`;
}

// Nunca desempatar automáticamente entre titulares activos distintos.
export async function programOwner(tx: Prisma.TransactionClient, personId: string, category: string, eligible: string[]) {
  const where = { personId, category, advisorEmail: { not: null } };
  const open = await tx.educacionOpportunity.findMany({
    where: { ...where, closedAt: null }, select: { advisorEmail: true }, distinct: ['advisorEmail'],
  });
  const owners = [...new Set(open.map(row => row.advisorEmail?.trim().toLowerCase()).filter(Boolean))];
  if (owners.length) {
    const email = owners[0]!;
    return { email: owners.length === 1 && eligible.includes(email) ? email : null, hasOwner: true };
  }
  const last = await tx.educacionOpportunity.findFirst({
    where: { ...where, closedAt: { not: null }, advisorEmail: { in: eligible, mode: 'insensitive' } },
    orderBy: [{ closedAt: 'desc' }, { id: 'desc' }], select: { advisorEmail: true },
  });
  return { email: last?.advisorEmail?.toLowerCase() ?? null, hasOwner: false };
}

export async function initialAdvisor(tx: Prisma.TransactionClient, personId: string, category: string,
  directory: AdvisorDirectory, actor?: string | null) {
  await lockProgram(tx, personId, category);
  const eligible = advisorsForCategory(directory, category);
  if (!eligible.length) return null;
  const owner = await programOwner(tx, personId, category, eligible);
  const fallback = actor?.trim().toLowerCase();
  const email = owner.email ?? (!owner.hasOwner && fallback && eligible.includes(fallback) ? fallback : null);
  if (email) {
    const pending = await tx.educacionOpportunity.findMany({
      where: { personId, category, closedAt: null, OR: [{ advisorEmail: null }, { advisorEmail: '' }] },
      select: { id: true, advisorEmail: true },
    });
    await assignGroup(tx, pending, email, 'MALI ONE', 'Continuidad en el mismo programa', 'continuity');
  }
  return email;
}

export async function assignGroup(tx: Prisma.TransactionClient, rows: Array<{ id: string; advisorEmail: string | null }>,
  email: string, actorEmail: string, reason: string, source = 'coordinator') {
  const changed = rows.filter(row => row.advisorEmail?.toLowerCase() !== email);
  if (!changed.length) return;
  const where = { id: { in: changed.map(row => row.id) }, closedAt: null };
  const result = await tx.educacionOpportunity.updateMany({
    where, data: { advisorEmail: email, nextActionOwnerEmail: email },
  });
  if (result.count !== changed.length) throw new BadRequestException('Los ciclos cambiaron. Actualiza la cola');
  const now = new Date();
  await tx.educacionOpportunity.updateMany({ where: { ...where, nextActionType: null }, data: { nextActionType: 'primer_contacto' } });
  await tx.educacionOpportunity.updateMany({ where: { ...where, nextActionAt: null }, data: { nextActionAt: now } });
  await tx.educacionOpportunity.updateMany({ where: { ...where, deadlineStartedAt: null }, data: { deadlineStartedAt: now } });
  await tx.educacionOwnershipChange.createMany({ data: changed.map(row => ({
    opportunityId: row.id, fromEmail: row.advisorEmail, toEmail: email, actorEmail, source, reason,
  })) });
}

/**
 * Asesores comerciales a los que mali-whatsapp acepta el ciclo (su userWorksArea): acceso a todos los programas de
 * Educación, o el programa de la categoría (CA, EP); para general, cualquier programa.
 */
export function advisorsForCategory(
  directory: Array<{ email?: string; role?: string; all_programs?: boolean; programs?: string[] }>, category: string,
): string[] {
  const byProgram = category !== 'general';
  return [...new Set(directory.flatMap(advisor => advisor.role === 'asesor_comercial' && advisor.email
    && (advisor.all_programs || (byProgram ? advisor.programs?.includes(category) : advisor.programs?.length))
    ? [advisor.email.toLowerCase()] : []))].sort();
}

/** Igual que el reparto de mali-whatsapp: el de menos ciclos abiertos; empate, el primero por correo. */
export function pickLeastLoaded(candidates: string[], workload: Map<string, number>): string | null {
  return [...candidates].sort((a, b) => (workload.get(a) ?? 0) - (workload.get(b) ?? 0) || a.localeCompare(b))[0] ?? null;
}

export function validEmail(value: unknown): string | null {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}
