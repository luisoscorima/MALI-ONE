const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Filtra una lista ya cargada: todas las palabras, sin tildes; un número con espacios o guiones cuenta como uno. */
export function matchesSearch(values: Array<string | number | null | undefined>, query: string): boolean {
  const text = plain(values.filter(value => value != null).join(' '));
  const number = /^[\d\s+().-]+$/.test(query.trim()) ? query.replace(/\D/g, '') : '';
  return (number ? [number] : plain(query).split(/\s+/)).every(word => text.includes(word));
}
