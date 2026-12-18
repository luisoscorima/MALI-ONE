import type { useConfirm } from '@/hooks/use-confirm';
import { api, type EducationCategoryScope } from './api';

type Mode = 'carga' | 'equitativo';
const SCOPES: Record<string, string> = { ca: 'de CA', ep: 'de EP', general: 'de General', otros: 'de otras categorías' };

export function distributeSummary(cycles: number, clients: number, categoria: EducationCategoryScope, modo: Mode) {
  return [
    `• ${cycles === 1 ? 'Es' : 'Son'} de ${clients} ${clients === 1 ? 'cliente' : 'clientes'}, ${SCOPES[categoria] ?? 'de todas las categorías'}. No se usan la búsqueda ni los demás filtros.`,
    modo === 'carga' ? '• Cada cliente va al asesor disponible hoy con menos ciclos abiertos.'
      : '• Se reparte la misma cantidad a cada asesor disponible hoy, sin mirar lo que ya tiene.',
    '• Si el cliente ya tenía asesor en ese programa, vuelve con esa persona cuando puede atenderlo.',
    '• El cambio también se envía a mali-whatsapp y Prospectia.',
    '',
    'Riesgo: no hay un botón para deshacer el reparto. Para corregirlo hay que reasignar cliente por cliente.',
  ].join('\n');
}

/** Cuenta lo que se repartirá de verdad (sin los filtros de la pantalla) y pide confirmación. */
export async function confirmDistribute(confirm: ReturnType<typeof useConfirm>, categoria: EducationCategoryScope, modo: Mode) {
  const params = { view: 'unassigned' as const, categoria, limit: 1, totalsOnly: true };
  const [cycles, clients] = await Promise.all([
    api.listCrmEducationQueue(params), api.listCrmEducationQueue({ ...params, byClient: true }),
  ]);
  if (!cycles.total) throw new Error('No hay ciclos sin asesor para repartir');
  return confirm({
    title: `¿Repartir ${cycles.total} ${cycles.total === 1 ? 'ciclo' : 'ciclos'} sin asesor?`,
    description: distributeSummary(cycles.total, clients.total, categoria, modo), confirmLabel: 'Sí, repartir',
  });
}
