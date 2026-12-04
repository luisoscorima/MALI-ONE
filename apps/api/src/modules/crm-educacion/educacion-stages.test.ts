import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  commercialStagesCatalog,
  limaDayKey,
  normalizeEducacionStage,
  isOpenEducacionStage,
} from './educacion-stages';

describe('educacion-stages', () => {
  it('normaliza etapas legadas al catálogo acordado', () => {
    assert.equal(normalizeEducacionStage('contactado'), 'esperando_respuesta');
    assert.equal(normalizeEducacionStage('evaluando'), 'en_conversacion');
    assert.equal(normalizeEducacionStage('promesa'), 'promesa_de_pago');
    assert.equal(normalizeEducacionStage('no_contesta'), 'sin_respuesta');
    assert.equal(normalizeEducacionStage('perdido'), 'inactividad');
    assert.equal(normalizeEducacionStage('por_contactar'), 'por_contactar');
  });

  it('distingue etapas abiertas', () => {
    assert.equal(isOpenEducacionStage('por_contactar'), true);
    assert.equal(isOpenEducacionStage('en_conversacion'), true);
    assert.equal(isOpenEducacionStage('venta_exitosa'), false);
    assert.equal(isOpenEducacionStage('sin_respuesta'), false);
  });

  it('expone catálogo con 4 abiertas + 4 cierres', () => {
    const catalog = commercialStagesCatalog();
    const open = catalog.stages.filter((s) => !s.terminal);
    const closed = catalog.stages.filter((s) => s.terminal);
    assert.equal(open.length, 4);
    assert.equal(closed.length, 4);
    assert.ok(catalog.stages.some((s) => s.slug === 'promesa_de_pago'));
    assert.ok(catalog.stages.some((s) => s.slug === 'esperando_respuesta'));
    assert.ok(catalog.stages.every((stage) => stage.description.trim().length > 0));
    assert.equal(catalog.payment_reported.label, 'Pago reportado');
    assert.ok(catalog.stages.every((stage) => stage.label !== catalog.payment_reported.label));
  });

  it('limaDayKey es YYYY-MM-DD', () => {
    assert.match(limaDayKey(new Date('2026-12-04T15:00:00Z')), /^\d{4}-\d{2}-\d{2}$/);
  });
});
