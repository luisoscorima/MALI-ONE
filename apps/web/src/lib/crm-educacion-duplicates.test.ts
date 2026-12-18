import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CrmEducationDuplicate } from './api';
import { mergeBatchSummary, mergePlan, mergeSummary } from './crm-educacion-duplicates.ts';

type Cycle = CrmEducationDuplicate['persons'][number]['cycles'][number];
const cycle = (day: number, advisor: string | null, extra: Partial<Cycle> = {}): Cycle => ({
  id: `c${day}`, wa_cycle_id: null, created_at: `2026-12-${day}T12:00:00.000Z`, category: 'ca', stage_slug: 'evaluando',
  advisor_email: advisor, closed: false, interest: null, payment: false, eligible: ['ana@x.pe', 'luz@x.pe'], ...extra,
});
const pair = (a: Cycle[], b: Cycle[]) => ({ id: 'a b', shared: ['correo'], last_activity: null, persons: [a, b].map((cycles, i) => ({
  id: i ? 'b' : 'a', name: 'X', created_at: '', phones: [], email: null, document_id: null, conversations: [], cycles,
})) });

test('unir varias fichas: sigue el asesor del ciclo más reciente y lo dudoso queda para uno por uno', () => {
  const advisors = (a: Cycle[], b: Cycle[]) => mergePlan(pair(a, b)).advisors;
  const blocked = (a: Cycle[], b: Cycle[]) => mergePlan(pair(a, b)).blocked;
  assert.deepEqual(advisors([cycle(17, 'ana@x.pe')], [cycle(18, 'Luz@x.pe')]), [{ category: 'ca', email: 'luz@x.pe' }]);
  assert.deepEqual(advisors([cycle(17, 'ana@x.pe')], [cycle(18, 'ana@x.pe')]), []);
  // Cada programa conserva a su asesor, y los ciclos cerrados no cuentan.
  assert.deepEqual(advisors([cycle(17, 'ana@x.pe')], [cycle(18, 'luz@x.pe', { category: 'ep' })]), []);
  assert.deepEqual(advisors([cycle(17, 'ana@x.pe')], [cycle(18, 'luz@x.pe', { closed: true, payment: true })]), []);
  assert.match(blocked([cycle(17, 'ana@x.pe', { payment: true })], [cycle(18, 'luz@x.pe')])!, /pago/);
  assert.match(blocked([cycle(17, 'ana@x.pe', { eligible: ['ana@x.pe'] })], [cycle(18, 'luz@x.pe')])!, /no puede atender/);
});

test('la confirmación resume lo que se hará y siempre menciona el riesgo', () => {
  const item = pair([cycle(17, 'ana@x.pe', { wa_cycle_id: 21889 })], [cycle(18, 'luz@x.pe')]);
  item.persons[0].name = 'Jorge Luis';
  item.persons[1].name = 'Jorge';
  const one = mergeSummary(item, 'b', new Set(['c17']), [{ category: 'ca', email: 'luz@x.pe' }]);
  assert.match(one, /Queda la ficha de Jorge\.\n• Pasa a ella todo lo de Jorge Luis: 1 ciclo y 0 chats/);
  assert.match(one, /cierra como duplicado: #21889 · CA · ana@x\.pe\.\n• CA queda con luz@x\.pe/);
  assert.match(one, /solo comparten el correo[^]*Riesgo: después no se puede separar/);
  const many = mergeBatchSummary([item, pair([cycle(17, 'ana@x.pe')], [cycle(18, 'ana@x.pe')])]);
  assert.match(many, /2 ciclos en total[^]*En 1 par había asesores distintos[^]*2 pares solo comparten[^]*Riesgo:/);
});
