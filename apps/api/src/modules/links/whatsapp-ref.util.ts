/** Prefijo automático en textos prellenados de links WHATSAPP (tracking → mali-whatsapp). */

const REF_TOKEN = String.raw`ref:[a-zA-Z0-9_-]+`;

/** `ref:{slug}` al inicio, con separador opcional. */
export const WHATSAPP_REF_PREFIX_RE = new RegExp(
  String.raw`^\s*${REF_TOKEN}(?:\s*[·•\-–—]\s*|\s+)?`,
  'i',
);

/** Históricos: ` · ref:{slug}` al final. */
export const WHATSAPP_REF_SUFFIX_RE = new RegExp(
  String.raw`\s*[·•\-–—]?\s*${REF_TOKEN}\s*$`,
  'i',
);

export function stripWhatsappRef(text: string | undefined | null): string {
  return String(text ?? '')
    .replace(WHATSAPP_REF_PREFIX_RE, '')
    .replace(WHATSAPP_REF_SUFFIX_RE, '')
    .trim();
}

/**
 * Quita cualquier `ref:` previo y deja un único `ref:{slug} ·` al inicio.
 * El operador solo escribe el mensaje comercial; el sistema añade el marcador.
 */
export function ensureWhatsappRef(
  text: string | undefined | null,
  slug: string,
): string {
  const safeSlug = String(slug ?? '').trim();
  const base = stripWhatsappRef(text);
  if (!safeSlug) return base;
  if (!base) return `ref:${safeSlug}`;
  return `ref:${safeSlug} · ${base}`;
}

/** Primer `ref:{slug}` en cualquier parte del mensaje. */
export function extractWhatsappRefSlug(
  text: string | undefined | null,
): string | null {
  const match = String(text ?? '').match(/\bref:([a-zA-Z0-9_-]+)/i);
  return match?.[1] ? String(match[1]) : null;
}

/** Minúsculas, sin tildes y con espacios simples: así se compara el texto prellenado con lo que escribe el lead. */
export function normalizeWhatsappText(text: string | undefined | null): string {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export type WhatsappLinkCatalogItem = {
  slug: string; tags: string[]; text_normalized: string;
  /** Lo que el enlace tiene elegido en el catálogo de ONE. */
  curso?: string | null; programa?: string | null; sede?: string | null;
};

/**
 * Reconoce un enlace de WhatsApp de ONE en el primer mensaje del lead (traído de mali-whatsapp, fase 3).
 * 1) `ref:slug` en cualquier parte → ese enlace. 2) Texto prellenado igual o que empieza igual (12+ caracteres).
 * Varios enlaces con el mismo texto → el de slug menor, marcado ambiguous.
 */
export function matchWhatsappLink(
  body: string | undefined | null,
  catalog: readonly WhatsappLinkCatalogItem[],
): { slug: string; tags: string[]; match: 'ref' | 'text'; ambiguous: boolean } | null {
  const text = String(body ?? '').trim();
  if (!text || !catalog.length) return null;
  const ref = extractWhatsappRefSlug(text);
  if (ref) {
    const link = catalog.find((item) => item.slug === ref);
    return link ? { slug: link.slug, tags: link.tags, match: 'ref', ambiguous: false } : null;
  }
  const normalized = normalizeWhatsappText(stripWhatsappRef(text));
  if (normalized.length < 12) return null;
  const hits = catalog
    .filter((item) => item.text_normalized.length >= 12 &&
      (item.text_normalized === normalized || normalized.startsWith(item.text_normalized) || item.text_normalized.startsWith(normalized)))
    .sort((a, b) => Number(a.text_normalized !== normalized) - Number(b.text_normalized !== normalized)
      || b.text_normalized.length - a.text_normalized.length || a.slug.localeCompare(b.slug));
  const best = hits[0];
  if (!best) return null;
  return {
    slug: best.slug, tags: best.tags, match: 'text',
    ambiguous: hits.filter((item) => item.text_normalized === best.text_normalized).length > 1,
  };
}
