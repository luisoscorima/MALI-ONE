import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { enrichFromProspectiaConversation, prospectiaWhatsappUserId } from './prospectia-mapping';

describe('prospectia mapping · etapa', () => {
  it('las etiquetas no definen la etapa', () => {
    for (const label of ['venta_exitosa_arte', 'alumno_matriculado', 'sql_ep']) {
      const e = enrichFromProspectiaConversation({ labels: [label] });
      assert.equal(e.stageSlug, 'por_contactar', label);
    }
  });

  it('el atributo «Estados CRM» define la etapa', () => {
    const e = enrichFromProspectiaConversation({
      labels: ['sql_ep'],
      customAttributes: { mali_one_stage: 'Interesado' },
    });
    assert.equal(e.stageSlug, 'interesado');
    const unknown = enrichFromProspectiaConversation({
      customAttributes: { mali_one_stage: 'Otro valor' },
    });
    assert.equal(unknown.stageSlug, 'por_contactar');
  });

  it('Pago reportado y Venta exitosa no llegan de Prospectia', () => {
    for (const stage of ['Pago reportado', 'Venta exitosa']) {
      const e = enrichFromProspectiaConversation({ customAttributes: { mali_one_stage: stage } });
      assert.equal(e.stageSlug, 'por_contactar', stage);
    }
  });
});

describe('prospectia · BSUID de WhatsApp', () => {
  it('lo toma de contact_inboxes[].source_id cuando el contacto oculta su número', () => {
    assert.equal(prospectiaWhatsappUserId({
      contact_inboxes: [
        { source_id: '9f1c2b7e-0d6a-4c1e-9a55-1e2f3a4b5c6d', inbox: { channel_type: 'Channel::WebWidget' } },
        { source_id: '51987654321', inbox: { channel_type: 'Channel::Whatsapp' } },
        { source_id: 'PE.0123456789abcdef', inbox: { channel_type: 'Channel::Whatsapp' } },
      ],
    }), 'PE.0123456789abcdef');
  });
  it('prefiere el campo directo y no confunde teléfonos, correos ni otras bandejas', () => {
    assert.equal(prospectiaWhatsappUserId({ whatsapp_user_id: ' US.42 ', contact_inboxes: [{ source_id: 'PE.1' }] }), 'US.42');
    assert.equal(prospectiaWhatsappUserId({ contact_inboxes: [{ source_id: '51987654321' }, { source_id: 'ana@mail.pe' }] }), null);
    assert.equal(prospectiaWhatsappUserId({ contact_inboxes: [{ source_id: 'PE.1', inbox: { channel_type: 'Channel::Email' } }] }), null);
    assert.equal(prospectiaWhatsappUserId({}), null);
  });
});
