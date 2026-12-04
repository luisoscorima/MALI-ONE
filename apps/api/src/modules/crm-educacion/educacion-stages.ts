/**
 * Catálogo de etapas / cierres CRM Educación (acuerdos de trabajo).
 * Los slugs legados se aceptan en lectura y se normalizan al escribir.
 */

export const EDUCACION_OPEN_STAGES = [
  'por_contactar',
  'esperando_respuesta',
  'en_conversacion',
  'promesa_de_pago',
] as const;

export const EDUCACION_CLOSE_REASONS = [
  'venta_exitosa',
  'no_interesado',
  'sin_respuesta',
  'inactividad',
] as const;

export type EducacionOpenStage = (typeof EDUCACION_OPEN_STAGES)[number];
export type EducacionCloseReason = (typeof EDUCACION_CLOSE_REASONS)[number];

/** Mapeo legado → etapa/cierre objetivo. */
export const EDUCACION_LEGACY_STAGE_MAP: Record<string, string> = {
  contactado: 'esperando_respuesta',
  evaluando: 'en_conversacion',
  promesa: 'promesa_de_pago',
  no_contesta: 'sin_respuesta',
  perdido: 'inactividad',
};

export function normalizeEducacionStage(slug?: string | null): string {
  const raw = String(slug ?? '').trim().toLowerCase();
  if (!raw) return 'por_contactar';
  return EDUCACION_LEGACY_STAGE_MAP[raw] ?? raw;
}

export function isOpenEducacionStage(slug?: string | null): boolean {
  return (EDUCACION_OPEN_STAGES as readonly string[]).includes(
    normalizeEducacionStage(slug),
  );
}

export function commercialStagesCatalog() {
  return {
    source: 'one',
    mirror_while_wa_writes: true,
    stages: [
      { slug: 'por_contactar', label: 'Por contactar', terminal: false },
      { slug: 'esperando_respuesta', label: 'Esperando respuesta', terminal: false },
      { slug: 'en_conversacion', label: 'En conversación', terminal: false },
      { slug: 'promesa_de_pago', label: 'Promesa de pago', terminal: false },
      { slug: 'venta_exitosa', label: 'Venta exitosa', terminal: true, opens_sale_flow: true },
      { slug: 'no_interesado', label: 'No interesado', terminal: true },
      { slug: 'sin_respuesta', label: 'Sin respuesta', terminal: true },
      { slug: 'inactividad', label: 'Inactividad', terminal: true },
    ],
    next_action_types: [
      { slug: 'primer_contacto', label: 'Primer contacto' },
      { slug: 'reintento', label: 'Reintento' },
      { slug: 'contacto_acordado', label: 'Contacto acordado' },
      { slug: 'consultar_pago', label: 'Consultar por el pago prometido' },
      { slug: 'completar_ficha', label: 'Completar ficha para facturación' },
      { slug: 'otro', label: 'Otro' },
    ],
    legacy_aliases: EDUCACION_LEGACY_STAGE_MAP,
    note: 'Etapa comercial ≠ próxima acción. Cierre guarda closeReason. Etiquetas Prospectia/WA históricas se conservan en prospectia_status / source.',
  };
}

/** Zona horaria operativa Educación. */
export const EDUCACION_TZ = 'America/Lima';

/** Día Lima YYYY-MM-DD. */
export function limaDayKey(at: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: EDUCACION_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

/** Weekday Lima 0=domingo … 6=sábado. */
export function limaWeekday(at: Date = new Date()): number {
  const day = new Intl.DateTimeFormat('en-US', {
    timeZone: EDUCACION_TZ,
    weekday: 'short',
  }).format(at);
  const map: Record<string, number> = {
    Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
  };
  return map[day] ?? at.getUTCDay();
}

/** HH:mm Lima. */
export function limaHm(at: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: EDUCACION_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(at);
}
