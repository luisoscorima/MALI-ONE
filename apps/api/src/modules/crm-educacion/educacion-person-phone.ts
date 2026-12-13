import type { Prisma } from '@prisma/client';

/** Últimos 9 dígitos: así se reconoce un número con o sin +51, espacios o guiones. */
export function phoneKey(phone?: string | null): string | null {
  const digits = String(phone ?? '').replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : null;
}

/**
 * Única regla para reconocer a una persona por teléfono: mismo phoneKey en el teléfono principal
 * o en cualquiera de los adicionales (`phones`). Devuelve ids, la persona más antigua primero.
 * shortcut: recorre la tabla con regexp (sin índice por expresión); con >200k personas, añadir columna phoneKey indexada.
 */
export async function findPersonIdsByPhone(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>,
  phone: string | null | undefined,
  take = 5,
): Promise<string[]> {
  const key = phoneKey(phone);
  if (!key) return [];
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    SELECT p.id FROM "EducacionPerson" p
    WHERE right(regexp_replace(COALESCE(p.phone, ''), '\\D', '', 'g'), 9) = ${key}
       OR EXISTS (
         SELECT 1 FROM jsonb_array_elements_text(
           CASE WHEN jsonb_typeof(p.phones::jsonb) = 'array' THEN p.phones::jsonb ELSE '[]'::jsonb END
         ) AS extra(value)
         WHERE right(regexp_replace(extra.value, '\\D', '', 'g'), 9) = ${key}
       )
    ORDER BY p."createdAt" ASC
    LIMIT ${take}`;
  return rows.map((row) => row.id);
}
