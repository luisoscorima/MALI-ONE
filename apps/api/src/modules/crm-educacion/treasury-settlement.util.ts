/**
 * Clasifica el estado de un cobro Treasury. Ningún estado cierra la venta: solo Caja.
 * - positive: liquidado/pagado
 * - authorized: Autorizada/processing (Caja valida liquidación)
 * - in_progress: Por pagar / pending / mediation
 * - negative: rechazo/anulación → Caja no puede validarlo
 */

export type TreasurySettlementKind =
  | 'positive'
  | 'authorized'
  | 'in_progress'
  | 'negative'
  | 'unknown';

function normalizeStatus(status?: string | null): string {
  return String(status ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

const POSITIVE = new Set([
  'liquidada',
  'pagado',
  'paid',
  'approved',
  'accredited',
  'success',
  'successful',
  'completed',
  'complete',
]);

/** Autorización capturada / en liquidación: Caja confirma. */
const AUTHORIZED = new Set([
  'autorizada',
  'authorized',
  'processing',
  'in_process',
  'inprocess',
]);

/** Orden emitida o en disputa. */
const IN_PROGRESS = new Set([
  'por_pagar',
  'pending',
  'action_required',
  'in_mediation',
]);

const NEGATIVE = new Set([
  'anulada',
  'denegada',
  'expirado',
  'expired',
  'rejected',
  'cancelled',
  'canceled',
  'refunded',
  'charged_back',
  'chargedback',
  'failed',
  'denied',
  'voided',
]);

export function classifyTreasurySettlementStatus(
  status?: string | null,
): TreasurySettlementKind {
  const key = normalizeStatus(status);
  if (!key) return 'unknown';
  if (POSITIVE.has(key)) return 'positive';
  if (AUTHORIZED.has(key)) return 'authorized';
  if (IN_PROGRESS.has(key)) return 'in_progress';
  if (NEGATIVE.has(key)) return 'negative';
  return 'unknown';
}
