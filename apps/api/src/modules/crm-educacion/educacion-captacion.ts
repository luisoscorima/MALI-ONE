/**
 * Captación: de dónde viene cada lead. Fuente → Medio → Campaña o Detalle, más «Recibido por».
 * Solo se agrupa la Fuente; Medio y Detalle se guardan tal como llegaron.
 */

/** Lista inicial de Fuentes (la tabla EducacionLeadSource es la editable). */
export const LEAD_SOURCE_SEED = [
  { slug: 'meta', label: 'Meta' },
  { slug: 'tiktok', label: 'TikTok' },
  { slug: 'web_mali', label: 'Web MALI' },
  { slug: 'redes_sociales', label: 'Redes sociales' },
  { slug: 'impresos', label: 'Impresos' },
  { slug: 'correo', label: 'Correo' },
  { slug: 'directo', label: 'Directo' },
  { slug: 'sin_dato', label: 'Sin dato' },
] as const;

export const CAPTACION_MEDIUMS = {
  formulario: 'Formulario',
  boton_whatsapp: 'Botón o anuncio a WhatsApp',
  enlace_one: 'Enlace MALI ONE',
  mensaje_directo: 'Mensaje directo',
  llamada: 'Llamada',
  registro_asesor: 'Registro del asesor',
  importacion: 'Importación',
} as const;
export type CaptacionMedium = keyof typeof CAPTACION_MEDIUMS;

export const CAPTACION_SYSTEMS = {
  mali_whatsapp: 'mali-whatsapp',
  prospectia: 'Prospectia',
  anura: 'Anura',
  one: 'MALI ONE',
} as const;
export type CaptacionSystem = keyof typeof CAPTACION_SYSTEMS;

export type Captacion = {
  source: string;
  medium: CaptacionMedium;
  campaign: string | null;
  detail: string | null;
  system: CaptacionSystem;
};

/** Fuente y campaña elegidas en cada enlace de ONE, por etiqueta (la primera etiqueta del enlace). */
export type LinkSourceMap = Map<string, { source: string | null; campaign: string | null }>;

/**
 * Prospectia guarda atributos de anuncio desde el 4 de junio de 2026. Sin atributos, un contacto es «Directo»
 * solo dentro de esta ventana. shortcut: diciembre queda «Sin dato» hasta que marketing confirme que la pauta
 * se detuvo; entonces mover PROSPECTIA_DIRECT_UNTIL.
 */
export const PROSPECTIA_DIRECT_FROM = new Date('2026-06-04T05:00:00Z');
export const PROSPECTIA_DIRECT_UNTIL = new Date('2026-12-01T05:00:00Z');

type Json = Record<string, unknown>;
const obj = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {});
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : typeof value === 'number' ? String(value) : null);
const join = (...parts: Array<string | null>) => parts.filter(Boolean).join(' · ') || null;

/** Contacto de Prospectia: la fuente sale de los atributos personalizados, no de las etiquetas. */
export function classifyProspectia(payload: unknown, fallbackCreatedAt: Date): Captacion {
  const contact = obj(obj(payload).contact);
  const attrs = obj(contact.custom_attributes);
  const base = { campaign: null, system: 'prospectia' as const };
  const adId = text(attrs.ctwa_source_id);
  if (adId || text(attrs.ctwa_headline) || text(attrs.ctwa_clid)) {
    return { ...base, source: 'meta', medium: 'boton_whatsapp', detail: join(text(attrs.ctwa_headline), adId && `anuncio ${adId}`) };
  }
  const formId = text(attrs.meta_form_id);
  if (formId) return { ...base, source: 'meta', medium: 'formulario', detail: `formulario ${formId}` };
  const createdSeconds = Number(contact.created_at);
  const created = Number.isFinite(createdSeconds) && createdSeconds > 0 ? new Date(createdSeconds * 1000) : fallbackCreatedAt;
  const direct = created >= PROSPECTIA_DIRECT_FROM && created < PROSPECTIA_DIRECT_UNTIL;
  return { ...base, source: direct ? 'directo' : 'sin_dato', medium: 'mensaje_directo', detail: null };
}

/** Canal de una llegada de mali-whatsapp (education_lead_entries.channel) y la etiqueta del enlace si la hay. */
export function classifyWaChannel(channel: string | null | undefined, sourceLabel: string | null | undefined, links: LinkSourceMap): Captacion {
  const label = text(sourceLabel);
  const base = { campaign: null, detail: label, system: 'mali_whatsapp' as const };
  switch (channel) {
    case 'meta_lead_form': return { ...base, source: 'meta', medium: 'formulario' };
    case 'meta_ctwa': return { ...base, source: 'meta', medium: 'boton_whatsapp' };
    case 'tiktok': return { ...base, source: 'tiktok', medium: 'formulario' };
    case 'widget': return { ...base, source: 'web_mali', medium: 'formulario' };
    case 'web_button': return { ...base, source: 'web_mali', medium: 'boton_whatsapp' };
    case 'mali_one_link': {
      const link = label ? links.get(label.toLowerCase()) : undefined;
      return { ...base, source: link?.source || 'sin_dato', medium: 'enlace_one', campaign: link?.campaign ?? null };
    }
    case 'import': return { ...base, source: 'sin_dato', medium: 'importacion' };
    case 'other': return { ...base, source: 'sin_dato', medium: 'registro_asesor' };
    default: return { ...base, source: 'directo', medium: 'mensaje_directo' };
  }
}

/** Ciclo guardado en ONE: su primera llegada según el canal con el que se creó. */
export function classifyOpportunity(opp: {
  channel: string;
  externalId: string;
  sourceLabel: string | null;
  payload: unknown;
  createdAt: Date;
}, links: LinkSourceMap, chosenSource?: string | null): Captacion {
  const label = text(opp.sourceLabel);
  const one = { campaign: null, detail: label, system: 'one' as const };
  switch (opp.channel) {
    case 'prospectia': return classifyProspectia(opp.payload, opp.createdAt);
    case 'widget':
    case 'web': return { ...one, source: 'web_mali', medium: 'formulario' };
    case 'meta': return { ...one, source: 'meta', medium: 'formulario' };
    case 'tiktok': return { ...one, source: 'tiktok', medium: 'formulario' };
    case 'anura': return { ...one, source: 'directo', medium: 'llamada', system: 'anura' };
    case 'wa_mirror': {
      const payload = obj(opp.payload);
      return classifyWaChannel(text(payload.channel), text(payload.source_label) ?? label, links);
    }
    case 'manual': {
      const imported = opp.externalId.startsWith('manual:import:');
      return { ...one, source: chosenSource || 'sin_dato', medium: imported ? 'importacion' : 'registro_asesor' };
    }
    default: return { ...one, source: chosenSource || 'sin_dato', medium: 'registro_asesor' };
  }
}

/** Etiqueta → Fuente aprobada el 12 de diciembre de 2026 (enlaces creados antes del campo Fuente). */
export function sourceForLinkTag(tag: string): string | null {
  const t = tag.trim().toLowerCase();
  if (['ca-rrss', 'ep-rrss', 'literatura-infantil'].includes(t)) return 'redes_sociales';
  if (/^(mailing|boletin)/.test(t)) return 'correo';
  if (t === 'wsp-web') return 'web_mali';
  if (/brochure|banner|volante|afiche|roll-screen|vitrina|ficha|^lima-v27$/.test(t)) return 'impresos';
  // redireccionamiento: lo envía una asesora, no capta; prospectia: depende del enlace (se elige a mano).
  return null;
}
