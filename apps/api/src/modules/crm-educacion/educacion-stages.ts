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
      {
        slug: 'por_contactar', label: 'Por contactar', terminal: false,
        description: 'Hay interés registrado y falta el primer contacto. Incluye formularios sin conversación.',
      },
      {
        slug: 'esperando_respuesta', label: 'Esperando respuesta', terminal: false,
        description: 'Educación ya intentó el contacto y todavía no hubo intercambio sobre esa matrícula.',
      },
      {
        slug: 'en_conversacion', label: 'En conversación', terminal: false,
        description: 'Ya hubo intercambio sobre la matrícula. Incluye la evaluación de cursos, sedes, precios u horarios.',
      },
      {
        slug: 'promesa_de_pago', label: 'Promesa de pago', terminal: false,
        description: 'El contacto se comprometió a pagar en una fecha. Si vence sin comprobante, queda pendiente consultar por el pago.',
      },
      {
        slug: 'venta_exitosa', label: 'Venta exitosa', terminal: true, opens_sale_flow: true,
        description: 'Caja confirmó el importe que asegura la vacante según la modalidad acordada.',
      },
      {
        slug: 'no_interesado', label: 'No interesado', terminal: true,
        description: 'El contacto dijo expresamente que no continuará con esa matrícula.',
      },
      {
        slug: 'sin_respuesta', label: 'Sin respuesta', terminal: true,
        description: 'Pasaron 24 horas desde el octavo intento válido sin respuesta del contacto.',
      },
      {
        slug: 'inactividad', label: 'Inactividad', terminal: true,
        description: 'Pasó el plazo de espera del contacto sin retomar la negociación. Se usan 30 días para Cursos de Arte y 60 para Extensión Profesional.',
      },
    ],
    payment_reported: {
      label: 'Pago reportado',
      description: 'Se registró el comprobante y Caja tiene la verificación pendiente. El ciclo conserva su etapa.',
    },
    next_action_note: 'La próxima acción indica qué hacer, cuándo y quién se encarga. Por responder, Reintento y Contacto acordado son ejemplos.',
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
