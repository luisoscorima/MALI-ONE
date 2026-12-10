/** Etiquetas en español para códigos internos de actividades (Anura y manuales). */
export const CALL_RESULT_LABELS: Record<string, string> = {
  reached: 'Contestó',
  no_answer: 'No contestó',
  attempted: 'No se completó',
  left_voicemail: 'Buzón de voz',
  bounced: 'Rebotó',
  other: 'Otro',
};

export const ACTIVITY_CHANNEL_LABELS: Record<string, string> = {
  call: 'Llamada', whatsapp: 'WhatsApp', email: 'Correo', observation: 'Observación', anura: 'Anura',
};

export const DIRECTION_LABELS: Record<string, string> = { inbound: 'Entrante', outbound: 'Saliente' };

/** Disposición cruda del CDR de Anura (payload.status). */
export const ANURA_DISPOSITION_LABELS: Record<string, string> = {
  ANSWER: 'Contestada', NOANSWER: 'Sin respuesta', BUSY: 'Ocupado', CANCEL: 'Cancelada',
  CONGESTION: 'Congestión de red', FAILED: 'Fallida', CHANUNAVAIL: 'Canal no disponible',
};

/** Traduce con un diccionario; si el código es desconocido, lo muestra tal cual. */
export const label = (map: Record<string, string>, code?: string | null) =>
  code ? map[code] ?? map[code.toUpperCase()] ?? code : '';
