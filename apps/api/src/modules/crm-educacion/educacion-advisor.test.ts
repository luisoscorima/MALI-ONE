import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { advisorsForCategory, linesOf, opensLines, pickLeastLoaded, withProspectiaAccount } from './educacion-advisor';
import { toReassignWhere } from './educacion-shift.service';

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

describe('línea del lead y cambio de equipo', () => {
  const directory = [
    { email: 'kbaumann@mali.pe', role: 'asesor_comercial', programs: ['ep', 'centro'], lines: ['ep1', 'ca1'], exit_categories: ['ca'] },
    { email: 'adm2@mali.pe', role: 'asesor_comercial', programs: ['ca', 'centro'], lines: ['ca1'] },
    { email: 'ezurita@mali.pe', role: 'coordinador', programs: [], lines: ['molina'], included_lines: ['molina'] },
    { email: 'todo@mali.pe', role: 'asesor_comercial', all_programs: true, programs: [], lines: null },
    { email: 'viejo@mali.pe', role: 'asesor_comercial', programs: ['ca'] },
  ];

  it('exige poder abrir la línea; sin dato de WA (versión anterior) no filtra', () => {
    assert.deepEqual(advisorsForCategory(directory, 'ca', [], ['ca1']), ['adm2@mali.pe', 'todo@mali.pe', 'viejo@mali.pe']);
    assert.deepEqual(advisorsForCategory(directory, 'ca', []), ['adm2@mali.pe', 'todo@mali.pe', 'viejo@mali.pe']);
  });

  it('La Molina: solo quien la abre, y quien la tiene incluida aunque sea coordinador', () => {
    assert.deepEqual(advisorsForCategory(directory, 'ca', ['ca'], ['molina']), ['ezurita@mali.pe', 'todo@mali.pe', 'viejo@mali.pe']);
  });

  it('quien dejó CA no recibe CA aunque aún abra sus líneas; relaxEligibility solo mira la línea', () => {
    assert.ok(!advisorsForCategory(directory, 'ca', [], ['ca1']).includes('kbaumann@mali.pe'));
    assert.ok(opensLines(directory[0], ['ca1', null]));
    assert.ok(!opensLines(directory[1], ['molina']));
  });

  it('la línea de cada ciclo sale del snapshot por waCycleId', () => {
    assert.deepEqual(linesOf([{ waCycleId: 1 }, { waCycleId: null }, { waCycleId: 9 }], new Map([[1, 'ca1']])), ['ca1', null, null]);
    assert.deepEqual(linesOf([{ waCycleId: 1 }]), [null]);
  });

  it('Para reasignar: cambio de equipo y bajas; sin copia de personas nadie cuenta como baja', () => {
    const now = new Date('2026-12-18T12:00:00Z');
    const base = toReassignWhere(now);
    assert.equal(base.OR?.length, 1);
    const where = toReassignWhere(now, { active: ['kbaumann@mali.pe'], exits: [{ email: 'kbaumann@mali.pe', categories: ['ca'] }] });
    assert.equal(where.OR?.length, 3);
    const [, exit, gone] = where.OR!;
    assert.deepEqual(exit.category, { in: ['ca'] });
    assert.deepEqual(exit.stageSlug, { not: 'pago_reportado' });
    assert.deepEqual(exit.OR?.[1], { inactivitySide: 'lead', lastInteractionAt: { lte: new Date('2026-12-15T12:00:00Z') } });
    assert.deepEqual(gone.advisorEmail, { notIn: ['kbaumann@mali.pe', ''], mode: 'insensitive' });
    assert.equal(toReassignWhere(now, { active: [], exits: [] }).OR?.length, 1);
  });
});
