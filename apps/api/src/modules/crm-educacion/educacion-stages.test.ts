import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  commercialStagesCatalog,
  educacionStageFromLabel,
  limaDayKey,
  normalizeEducacionStage,
  isOpenEducacionStage,
  stageAfterConversation,
} from './educacion-stages';

describe('educacion-stages', () => {
  it('normaliza etapas legadas al catálogo acordado', () => {
    assert.equal(normalizeEducacionStage('esperando_respuesta'), 'contactado');
    assert.equal(normalizeEducacionStage('en_conversacion'), 'evaluando');
    assert.equal(normalizeEducacionStage('promesa_de_pago'), 'promesa_de_compra');
    assert.equal(normalizeEducacionStage('promesa'), 'promesa_de_compra');
    assert.equal(normalizeEducacionStage('no_contesta'), 'sin_respuesta');
    assert.equal(normalizeEducacionStage('perdido'), 'inactividad');
    assert.equal(normalizeEducacionStage('contactado'), 'contactado');
    assert.equal(normalizeEducacionStage('evaluando'), 'evaluando');
    assert.equal(normalizeEducacionStage(null), 'por_contactar');
  });

  it('distingue etapas abiertas', () => {
    assert.equal(isOpenEducacionStage('por_contactar'), true);
    assert.equal(isOpenEducacionStage('interesado'), true);
    assert.equal(isOpenEducacionStage('pago_reportado'), true);
    assert.equal(isOpenEducacionStage('en_conversacion'), true);
    assert.equal(isOpenEducacionStage('venta_exitosa'), false);
    assert.equal(isOpenEducacionStage('sin_respuesta'), false);
  });

  it('una conversación solo sube las etapas iniciales', () => {
    assert.equal(stageAfterConversation('por_contactar'), 'evaluando');
    assert.equal(stageAfterConversation('esperando_respuesta'), 'evaluando');
    assert.equal(stageAfterConversation('interesado'), 'interesado');
    assert.equal(stageAfterConversation('promesa_de_pago'), 'promesa_de_compra');
  });

  it('expone 6 abiertas + 4 cierres con los nombres de la lista de Prospectia', () => {
    const catalog = commercialStagesCatalog();
    assert.deepEqual(catalog.stages.map((s) => s.label), [
      'Por contactar', 'Contactado', 'Evaluando', 'Interesado', 'Promesa de compra',
      'Pago reportado', 'Venta exitosa', 'No interesado', 'Sin respuesta', 'Inactividad',
    ]);
    assert.equal(catalog.stages.filter((s) => s.terminal).length, 4);
    assert.ok(catalog.stages.every((stage) => stage.description.trim().length > 0));
    for (const stage of catalog.stages) {
      assert.equal(educacionStageFromLabel(stage.label), stage.slug);
    }
    assert.equal(educacionStageFromLabel(' promesa de compra '), 'promesa_de_compra');
    assert.equal(educacionStageFromLabel('otra cosa'), null);
  });

  it('limaDayKey es YYYY-MM-DD', () => {
    assert.match(limaDayKey(new Date('2026-12-04T15:00:00Z')), /^\d{4}-\d{2}-\d{2}$/);
  });
});
