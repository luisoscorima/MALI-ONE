import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { advisorsForCategory, pickLeastLoaded, withProspectiaAccount } from './educacion-advisor';

describe('reparto automático en ONE', () => {
  const directory = [
    { email: 'Ana@mali.pe', role: 'asesor_comercial', programs: ['ep'] },
    { email: 'beto@mali.pe', role: 'asesor_comercial', programs: ['ca', 'norte'] },
    { email: 'todo@mali.pe', role: 'asesor_comercial', all_programs: true, programs: [] },
    { email: 'coord@mali.pe', role: 'coordinador', all_programs: true },
    { email: 'sinprog@mali.pe', role: 'asesor_comercial', programs: [] },
  ];

  it('como userWorksArea de mali-whatsapp: todos los programas o el de la categoría; solo asesores comerciales', () => {
    assert.deepEqual(advisorsForCategory(directory, 'ep'), ['ana@mali.pe', 'todo@mali.pe']);
    assert.deepEqual(advisorsForCategory(directory, 'ca'), ['beto@mali.pe', 'todo@mali.pe']);
    assert.deepEqual(advisorsForCategory(directory, 'general'), ['ana@mali.pe', 'beto@mali.pe', 'todo@mali.pe']);
  });

  it('ciclo de sede (Norte, Centro, Sur): solo quien tiene esa sede, aunque la categoría sea CA o general', () => {
    const sedes = [...directory, { email: 'kia@mali.pe', role: 'asesor_comercial', programs: ['ep', 'centro'] }];
    assert.deepEqual(advisorsForCategory(sedes, 'general', ['norte']), ['beto@mali.pe', 'todo@mali.pe']);
    assert.deepEqual(advisorsForCategory(sedes, 'ca', ['norte']), ['beto@mali.pe', 'todo@mali.pe']);
    // mali-whatsapp exige la sede, no CA: Kia (EP + Centro) puede tomar un ciclo de Centro.
    assert.deepEqual(advisorsForCategory(sedes, 'ca', ['centro']), ['kia@mali.pe', 'todo@mali.pe']);
    // Asignados juntos: la sede de uno y la categoría del otro (sin programa de WA).
    assert.deepEqual(advisorsForCategory(sedes, 'ca', ['centro', null]), ['todo@mali.pe']);
    assert.deepEqual(advisorsForCategory(sedes, 'ca', ['ca', null]), ['beto@mali.pe', 'todo@mali.pe']);
  });

  it('con conversación en Prospectia, solo asesores con cuenta allá; sin conversación o sin lista, no filtra', () => {
    const agents = new Set(['beto@mali.pe']);
    const all = ['ana@mali.pe', 'beto@mali.pe'];
    assert.deepEqual(withProspectiaAccount(all, [{ prospectiaConversationId: null }, { prospectiaConversationId: 7 }], agents), ['beto@mali.pe']);
    assert.deepEqual(withProspectiaAccount(all, [{ prospectiaConversationId: null }], agents), all);
    assert.deepEqual(withProspectiaAccount(all, [{ prospectiaConversationId: 7 }], null), all);
  });

  it('elige al de menos ciclos abiertos; empate por correo; sin candidatos, nadie', () => {
    const load = new Map([['ana@mali.pe', 3], ['beto@mali.pe', 1]]);
    assert.equal(pickLeastLoaded(['ana@mali.pe', 'beto@mali.pe'], load), 'beto@mali.pe');
    assert.equal(pickLeastLoaded(['beto@mali.pe', 'ana@mali.pe'], new Map()), 'ana@mali.pe');
    assert.equal(pickLeastLoaded([], load), null);
  });

  it('equitativo: sin carga previa, 7 leads entre 3 asesores quedan 3/2/2', () => {
    const batch = new Map<string, number>();
    for (let i = 0; i < 7; i += 1) {
      const pick = pickLeastLoaded(['c@mali.pe', 'a@mali.pe', 'b@mali.pe'], batch)!;
      batch.set(pick, (batch.get(pick) ?? 0) + 1);
    }
    assert.deepEqual(Object.fromEntries(batch), { 'a@mali.pe': 3, 'b@mali.pe': 2, 'c@mali.pe': 2 });
  });
});
