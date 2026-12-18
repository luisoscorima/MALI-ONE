import type { Prisma } from '@prisma/client';

/** Igual que `educacion_search_text` en Postgres: minúsculas y sin tildes. */
export const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * Palabras de la búsqueda, para comparar con `searchText`. Un número escrito con espacios, guiones o + cuenta como
 * una sola palabra; si tiene 9 dígitos o más, valen los últimos 9 (con o sin +51).
 */
export function searchWords(q?: string | null): string[] {
  const text = plain(String(q ?? '').trim().slice(0, 120));
  const digits = text.replace(/\D/g, '');
  if (digits && /^[\d\s+().-]+$/.test(text)) return [digits.slice(-9)];
  return text.split(/\s+/).filter(Boolean);
}

/** Persona que tiene todas las palabras entre nombre, apellido, DNI, correo y sus teléfonos. */
export function personSearch(words: string[]): Prisma.EducacionPersonWhereInput {
  return { AND: words.map(word => ({ searchText: { contains: word } })) };
}

/** Ciclo que tiene todas las palabras entre el contacto, el alumno, el curso, la sede y la venta. Sin palabras no filtra. */
export function cycleSearch(words: string[]): Prisma.EducacionOpportunityWhereInput {
  return { AND: words.map(word => {
    const match = { searchText: { contains: word } };
    return { OR: [
      match, { person: match }, { beneficiary: match },
      { sales: { some: { OR: [match, { items: { some: match } }] } } },
    ] };
  }) };
}
