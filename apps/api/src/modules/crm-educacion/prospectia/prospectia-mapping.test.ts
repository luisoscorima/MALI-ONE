import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  enrichFromProspectiaConversation,
  isProspectiaPaymentReportedOnly,
} from './prospectia-mapping';

describe('prospectia mapping · venta exitosa histórica', () => {
  it('venta_exitosa_arte mapea a pago reportado (no cierra)', () => {
    const e = enrichFromProspectiaConversation({
      labels: ['venta_exitosa_arte'],
    });
    assert.equal(e.prospectiaStatus, 'venta_exitosa_arte');
    assert.equal(e.stageSlug, 'pago_reportado');
    assert.equal(e.paymentReportedOnly, true);
    assert.equal(isProspectiaPaymentReportedOnly('venta_exitosa_arte'), true);
  });

  it('alumno_matriculado sí es venta_exitosa', () => {
    const e = enrichFromProspectiaConversation({
      labels: ['alumno_matriculado'],
    });
    assert.equal(e.stageSlug, 'venta_exitosa');
    assert.equal(e.paymentReportedOnly, false);
  });

  it('el atributo «Estados CRM» manda sobre las etiquetas', () => {
    const e = enrichFromProspectiaConversation({
      labels: ['sql_ep'],
      customAttributes: { mali_one_stage: 'Interesado' },
    });
    assert.equal(e.stageSlug, 'interesado');
    const unknown = enrichFromProspectiaConversation({
      labels: ['sql_ep'],
      customAttributes: { mali_one_stage: 'Otro valor' },
    });
    assert.equal(unknown.stageSlug, 'evaluando');
  });
});
