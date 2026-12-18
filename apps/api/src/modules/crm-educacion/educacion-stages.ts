/**
 * Catálogo de etapas CRM Educación, compartido con mali-whatsapp y Prospectia (`mali_one_stage`).
 * Los slugs legados se aceptan en lectura y se normalizan al escribir.
 */

export const EDUCACION_OPEN_STAGES = [
  'por_contactar',
  'contactado',
  'evaluando',
  'interesado',
  'promesa_de_compra',
  'pago_reportado',
] as const;

export const EDUCACION_CLOSE_REASONS = [
  'venta_exitosa',
  'no_interesado',
  'sin_respuesta',
  'inactividad',
] as const;

/**
 * Lo único que un asesor marca a mano, en ONE, mali-whatsapp o Prospectia. Por contactar, Contactado, Sin respuesta e
 * Inactividad las pone el sistema; Pago reportado, el reporte del pago; Venta exitosa, Caja.
 */
export const EDUCACION_MANUAL_STAGES = ['evaluando', 'interesado', 'promesa_de_compra', 'no_interesado'] as const;
export const isManualEducacionStage = (slug: string) => (EDUCACION_MANUAL_STAGES as readonly string[]).includes(slug);

export type EducacionOpenStage = (typeof EDUCACION_OPEN_STAGES)[number];
export type EducacionCloseReason = (typeof EDUCACION_CLOSE_REASONS)[number];

/** Mapeo legado → etapa objetivo. */
export const EDUCACION_LEGACY_STAGE_MAP: Record<string, string> = {
  nuevo: 'por_contactar',
  esperando_respuesta: 'contactado',
  en_conversacion: 'evaluando',
  calificado: 'evaluando',
  promesa_de_pago: 'promesa_de_compra',
  promesa: 'promesa_de_compra',
  convertido: 'venta_exitosa',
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

const STAGES = [
  {
    slug: 'por_contactar', label: 'Por contactar', terminal: false,
    description: 'Existe un interés registrado, pero aún no se ha realizado el primer contacto. Incluye formularios sin conversación iniciada.',
  },
  {
    slug: 'contactado', label: 'Contactado', terminal: false,
    description: 'Se ha realizado al menos un intento de contacto, pero aún no existe un intercambio sobre la matrícula.',
  },
  {
    slug: 'evaluando', label: 'Evaluando', terminal: false,
    description: 'Existe una conversación con el prospecto, pero con un nivel mínimo de interacción e intención de compra.',
  },
  {
    slug: 'interesado', label: 'Interesado', terminal: false,
    description: 'El prospecto demuestra una mayor intención de compra y se encuentra en proceso de negociación.',
  },
  {
    slug: 'promesa_de_compra', label: 'Promesa de compra', terminal: false,
    description: 'El prospecto se compromete a realizar el pago en una fecha determinada. Si vence el plazo sin comprobante, se deberá realizar el seguimiento correspondiente.',
  },
  {
    slug: 'pago_reportado', label: 'Pago reportado', terminal: false,
    description: 'El asesor concreta la venta y registra el pago reportado por el cliente, quedando pendiente su validación y boleteo.',
  },
  {
    slug: 'venta_exitosa', label: 'Venta exitosa', terminal: true, opens_sale_flow: true,
    description: 'Caja confirma el importe que asegura la vacante, según la modalidad de pago acordada, y se registra el número de boleta emitida.',
  },
  {
    slug: 'no_interesado', label: 'No interesado', terminal: true,
    description: 'El prospecto manifiesta expresamente que no desea continuar con el proceso de matrícula.',
  },
  {
    slug: 'sin_respuesta', label: 'Sin respuesta', terminal: true,
    description: 'Transcurrieron 24 horas desde el octavo intento válido de contacto sin obtener respuesta del prospecto.',
  },
  {
    slug: 'inactividad', label: 'Inactividad', terminal: true,
    description: 'El prospecto no retoma la negociación dentro del plazo establecido: 30 días para Cursos y Talleres de Arte y 60 días para Extensión Profesional.',
  },
];

const LABEL_TO_SLUG = new Map(STAGES.map(stage => [stage.label.toLowerCase(), stage.slug]));

/** Valor de la lista `mali_one_stage` de Prospectia (nombre visible) → slug. */
export function educacionStageFromLabel(label?: unknown): string | null {
  return LABEL_TO_SLUG.get(String(label ?? '').trim().toLowerCase()) ?? null;
}

export function commercialStagesCatalog() {
  return {
    source: 'one',
    mirror_while_wa_writes: true,
    stages: STAGES,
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
    note: 'Etapa comercial ≠ próxima acción. Cierre guarda closeReason. Pago reportado lo pone el registro del comprobante y Venta exitosa la confirmación de Caja.',
  };
}

/** Zona horaria operativa Educación. */
/** Días sin interacción de ningún lado antes de cerrar por Inactividad (otras categorías: 30). */
export const INACTIVITY_DAYS: Record<string, number> = { ca: 30, ep: 60 };
export const INACTIVITY_DEFAULT_DAYS = 30;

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
