import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { advisorsForCategory, pickLeastLoaded } from './educacion-advisor';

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
