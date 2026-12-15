import type { PrismaService } from '../../core/prisma/prisma.service';

export const ADVISOR_SOURCE_LABEL = {
  mali_whatsapp: 'mali-whatsapp', prospectia: 'Prospectia', conciliacion: 'Conciliación ONE ↔ WA', asesor_anterior: 'MALI ONE',
} as const;

/**
 * Asesor que llega de WA, de Prospectia o de la conciliación. ONE lo adopta y sus colas lo difunden
 * a los demás sistemas (el mismo valor no hace nada, así se cortan los ecos).
 * Un cambio de asesor hecho en ONE después del aviso gana.
 */
export async function adoptAdvisor(prisma: PrismaService, input: {
  opportunityId: string; currentEmail: string | null; closed: boolean; email: string;
  source: keyof typeof ADVISOR_SOURCE_LABEL; occurredAt?: Date; lastOwnershipChangeAt?: Date | null; reason?: string;
}): Promise<'aplicado' | 'sin_cambio' | 'cerrado_en_one' | 'cambio_posterior_en_one'> {
  const email = input.email.trim().toLowerCase();
  if (input.currentEmail?.trim().toLowerCase() === email) return 'sin_cambio';
  if (input.closed) return 'cerrado_en_one';
  if (input.occurredAt && input.lastOwnershipChangeAt && input.lastOwnershipChangeAt > input.occurredAt) {
    return 'cambio_posterior_en_one';
  }
  await prisma.$transaction([
    prisma.educacionOwnershipChange.create({ data: {
      opportunityId: input.opportunityId, fromEmail: input.currentEmail, toEmail: email,
      actorEmail: ADVISOR_SOURCE_LABEL[input.source], source: input.source,
      reason: input.reason ?? `Asignado en ${ADVISOR_SOURCE_LABEL[input.source]}`,
    } }),
    prisma.educacionOpportunity.update({
      where: { id: input.opportunityId },
      data: { advisorEmail: email, nextActionOwnerEmail: email },
    }),
  ]);
  return 'aplicado';
}

/**
 * Asesores comerciales a los que mali-whatsapp acepta el ciclo (su userWorksArea): acceso a todos los programas de
 * Educación, o el programa de la categoría (CA, EP); para general y otras, cualquier programa.
 */
export function advisorsForCategory(
  directory: Array<{ email?: string; role?: string; all_programs?: boolean; programs?: string[] }>, category: string,
): string[] {
  const byProgram = category === 'ca' || category === 'ep';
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
