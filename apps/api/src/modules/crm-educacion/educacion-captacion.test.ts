import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifyOpportunity,
  classifyProspectia,
  classifyWaChannel,
  historicalClose,
  waReportedSale,
  sourceForLinkTag,
  type LinkSourceMap,
} from './educacion-captacion';
import { courseChange, isReturn } from './prospectia/prospectia-ingest.service';
import { matchWhatsappLink, normalizeWhatsappText } from '../links/whatsapp-ref.util';

const seconds = (iso: string) => Date.parse(iso) / 1000;
const contact = (attrs: Record<string, unknown>, createdIso = '2026-10-10T12:00:00Z') => ({
  contact: { created_at: seconds(createdIso), custom_attributes: attrs },
});

describe('captación · Prospectia', () => {
  it('atributos de anuncio a WhatsApp → Meta, Botón o anuncio', () => {
    const c = classifyProspectia(contact({ ctwa_headline: 'Gestión Cultural', ctwa_source_id: '1202' }), new Date());
    assert.deepEqual([c.source, c.medium, c.detail, c.system], ['meta', 'boton_whatsapp', 'Gestión Cultural · anuncio 1202', 'prospectia']);
  });

  it('formulario de Meta → Meta, Formulario', () => {
    const c = classifyProspectia(contact({ meta_form_id: '99' }), new Date());
    assert.deepEqual([c.source, c.medium], ['meta', 'formulario']);
  });

  it('sin atributos: Directo del 4 de junio a noviembre; Sin dato antes o en diciembre', () => {
    assert.equal(classifyProspectia(contact({}, '2026-06-04T06:00:00Z'), new Date()).source, 'directo');
    assert.equal(classifyProspectia(contact({}, '2026-11-30T23:00:00Z'), new Date()).source, 'directo');
    assert.equal(classifyProspectia(contact({}, '2026-06-03T12:00:00Z'), new Date()).source, 'sin_dato');
    assert.equal(classifyProspectia(contact({}, '2026-12-02T12:00:00Z'), new Date()).source, 'sin_dato');
  });

  it('escribió con un enlace de ONE → Enlace MALI ONE con la Fuente y Campaña del enlace; el anuncio gana', () => {
    const links: LinkSourceMap = new Map([['ref:pros-ca', { source: 'impresos', campaign: 'VeraneArte 2027' }]]);
    const withLink = (attrs: Record<string, unknown>) => ({ ...contact(attrs), link: { slug: 'pros-ca', tag: 'prospectia' } });
    const c = classifyProspectia(withLink({}), new Date(), links);
    assert.deepEqual([c.source, c.medium, c.campaign, c.detail], ['impresos', 'enlace_one', 'VeraneArte 2027', 'prospectia']);
    assert.equal(classifyProspectia(withLink({}), new Date(), new Map()).source, 'sin_dato');
    assert.equal(classifyProspectia(withLink({ ctwa_source_id: '1' }), new Date(), links).medium, 'boton_whatsapp');
  });

  it('sin fecha del contacto usa la del ciclo', () => {
    assert.equal(classifyProspectia({ contact: {} }, new Date('2026-08-01T00:00:00Z')).source, 'directo');
  });
});

describe('captación · mali-whatsapp y enlaces', () => {
  const links: LinkSourceMap = new Map([['v27-volantes', { source: 'impresos', campaign: 'VeraneArte 2027' }]]);

  it('enlace de ONE toma la Fuente y la Campaña del enlace', () => {
    const c = classifyWaChannel('mali_one_link', 'V27-Volantes', links);
    assert.deepEqual([c.source, c.medium, c.campaign, c.detail], ['impresos', 'enlace_one', 'VeraneArte 2027', 'V27-Volantes']);
  });

  it('enlace sin Fuente elegida → Sin dato', () => {
    assert.equal(classifyWaChannel('mali_one_link', 'redireccionamiento', links).source, 'sin_dato');
  });

  it('canales conocidos y mensaje sin pista', () => {
    assert.deepEqual(['meta_ctwa', 'tiktok', 'web_button', 'organic_wa'].map(ch => classifyWaChannel(ch, null, links).source),
      ['meta', 'tiktok', 'web_mali', 'directo']);
  });
});

describe('captación · ciclos de ONE', () => {
  const base = { sourceLabel: null, payload: {}, createdAt: new Date('2026-12-01T00:00:00Z') };
  it('registro del asesor e importación usan la fuente elegida o Sin dato', () => {
    const asesor = classifyOpportunity({ ...base, channel: 'manual', externalId: 'manual:asesor:1' }, new Map(), 'correo');
    const imported = classifyOpportunity({ ...base, channel: 'manual', externalId: 'manual:import:51999' }, new Map());
    assert.deepEqual([asesor.source, asesor.medium], ['correo', 'registro_asesor']);
    assert.deepEqual([imported.source, imported.medium], ['sin_dato', 'importacion']);
  });

  it('ficha web y llamada', () => {
    const web = classifyOpportunity({ ...base, channel: 'widget', externalId: 'w' }, new Map());
    assert.deepEqual([web.source, web.medium], ['web_mali', 'formulario']);
    const call = classifyOpportunity({ ...base, channel: 'anura', externalId: 'a' }, new Map());
    assert.deepEqual([call.source, call.medium, call.system], ['directo', 'llamada', 'anura']);
  });
});

describe('captación · etiquetas aprobadas', () => {
  it('cada etiqueta cae en su Fuente', () => {
    const cases: Array<[string, string | null]> = [
      ['ca-rrss', 'redes_sociales'], ['mailing-ep', 'correo'], ['boletin-julio', 'correo'], ['wsp-web', 'web_mali'],
      ['wa-brochures-ca', 'impresos'], ['banners-ca', 'impresos'], ['v27-roll-screen', 'impresos'], ['vitrina-ca', 'impresos'],
      ['fichas-ep', 'impresos'], ['lima-v27', 'impresos'], ['redireccionamiento', null], ['prospectia', null], ['pam', null],
    ];
    for (const [tag, source] of cases) assert.equal(sourceForLinkTag(tag), source, tag);
  });
});

describe('Prospectia · ciclo nuevo y cambio de curso', () => {
  it('vuelve: actividad más de un día después de cerrar', () => {
    const closed = new Date('2026-12-01T12:00:00Z');
    assert.equal(isReturn(closed, new Date('2026-12-01T20:00:00Z')), false);
    assert.equal(isReturn(closed, new Date('2026-12-03T12:00:00Z')), true);
  });

  const open = { closedAt: null, interestCourse: 'Ballet', interestOptions: null, payload: { enrichment: { interestCourse: 'Ballet' } } };
  it('curso cambiado en Prospectia con el ciclo abierto: se actualiza y queda el anterior', () => {
    assert.deepEqual(courseChange(open, 'Pequeños Artistas'), {
      interestCourse: 'Pequeños Artistas', interestOptions: [{ course: 'Ballet' }, { course: 'Pequeños Artistas' }],
    });
  });

  it('no pisa el curso corregido en ONE ni toca ciclos cerrados', () => {
    assert.deepEqual(courseChange({ ...open, interestCourse: 'Teatro' }, 'Ballet'), {});
    assert.deepEqual(courseChange({ ...open, closedAt: new Date() }, 'Pequeños Artistas'), {});
  });
});

describe('fase 3 · llegada de mali-whatsapp', () => {
  const at = new Date('2026-12-10T15:00:00Z');
  const opp = (payload: Record<string, unknown>) => ({ channel: 'wa_mirror', externalId: 'wa_mirror:educacion:x', sourceLabel: null, payload, createdAt: at });

  it('anuncio de Meta: Detalle con el titular y el id del anuncio', () => {
    const c = classifyOpportunity(opp({ channel: 'meta_ctwa', source_label: 'Gestión Cultural', ad_headline: 'Gestión Cultural', ad_id: '1202' }), new Map());
    assert.deepEqual([c.source, c.medium, c.detail, c.system], ['meta', 'boton_whatsapp', 'Gestión Cultural · anuncio 1202', 'mali_whatsapp']);
  });

  it('ficha web: Campaña sale de utm_campaign', () => {
    const c = classifyOpportunity(opp({ channel: 'widget', source_label: 'Web', campaign: 'veranearte' }), new Map());
    assert.deepEqual([c.source, c.medium, c.campaign], ['web_mali', 'formulario', 'veranearte']);
  });

  it('enlace de ONE: el enlace exacto (slug) gana a su etiqueta', () => {
    const links: LinkSourceMap = new Map([
      ['brochure', { source: 'impresos', campaign: null }],
      ['ref:afiche-27', { source: 'redes_sociales', campaign: 'Verano 2027' }],
    ]);
    const c = classifyOpportunity(opp({ channel: 'mali_one_link', source_key: 'afiche-27', source_label: 'brochure' }), links);
    assert.deepEqual([c.source, c.medium, c.campaign], ['redes_sociales', 'enlace_one', 'Verano 2027']);
  });

  it('reconoce el enlace por ref: o por el texto prellenado', () => {
    const catalog = [
      { slug: 'b', tags: ['brochure'], text_normalized: normalizeWhatsappText('Hola, quiero información del curso') },
      { slug: 'a', tags: ['banner'], text_normalized: normalizeWhatsappText('Hola, quiero información del curso') },
    ];
    assert.deepEqual(matchWhatsappLink('ref:b · hola', catalog), { slug: 'b', tags: ['brochure'], match: 'ref', ambiguous: false });
    assert.deepEqual(matchWhatsappLink('Hola, quiero INFORMACIÓN del curso', catalog), { slug: 'a', tags: ['banner'], match: 'text', ambiguous: true });
    assert.equal(matchWhatsappLink('hola', catalog), null);
    assert.equal(matchWhatsappLink('Quiero matricularme en otra cosa', catalog), null);
  });
});

describe('fase 4 · ciclos históricos de mali-whatsapp', () => {
  const now = new Date('2026-12-13T12:00:00Z');
  const old = new Date('2026-09-01T12:00:00Z');

  it('una llegada en vivo nunca cierra, aunque el ciclo de mali-whatsapp sea viejo', () => {
    assert.equal(historicalClose({ wa_last_interaction_at: '2026-08-01T00:00:00Z' }, new Date('2026-12-13T11:00:00Z'), now), null);
  });

  it('abierto con actividad en los últimos 30 días entra abierto', () => {
    assert.equal(historicalClose({ wa_last_interaction_at: '2026-12-01T00:00:00Z' }, old, now), null);
  });

  it('abierto sin actividad hace 30 días o más entra cerrado con los días contados', () => {
    const c = historicalClose({ wa_last_interaction_at: '2026-09-30T12:00:00Z' }, old, now);
    assert.deepEqual(c && [c.closeReason, c.source, c.note, c.closedAt], ['inactividad', 'migracion_inactividad', '74 días sin actividad (migración)', now]);
    assert.equal(historicalClose({}, old, now)?.note, 'Sin actividad registrada (migración)');
  });

  it('Extensión profesional espera 60 días, como el cierre automático', () => {
    const last = { wa_last_interaction_at: '2026-10-30T12:00:00Z' }; // 44 días
    assert.equal(historicalClose(last, old, now, 'ep'), null);
    assert.equal(historicalClose(last, old, now, 'ca')?.note, '44 días sin actividad (migración)');
    assert.equal(historicalClose({ wa_last_interaction_at: '2026-09-30T12:00:00Z' }, old, now, 'ep')?.note, '74 días sin actividad (migración)');
  });

  it('cerrado en mali-whatsapp entra cerrado; «perdido» pasa a «No interesado»', () => {
    const lost = historicalClose({ wa_closed_at: '2026-10-05T00:00:00Z', wa_close_reason: 'lost' }, old, now);
    assert.deepEqual(lost && [lost.closeReason, lost.source, lost.note], ['no_interesado', 'migracion_wa_cerrado', 'Cerrado en mali-whatsapp: perdido (migración)']);
    const expired = historicalClose({ wa_closed_at: '2026-10-05T00:00:00Z', wa_close_reason: 'expired' }, old, now);
    assert.deepEqual(expired && [expired.closeReason, expired.closedAt.toISOString()], ['inactividad', '2026-10-05T00:00:00.000Z']);
  });

  it('una venta o un pago reportado nunca entra por Inactividad: queda para «Pago reportado»', () => {
    const sold = { wa_closed_at: '2026-10-05T00:00:00Z', wa_close_reason: 'sold', stage_slug: 'venta_exitosa' };
    assert.equal(historicalClose(sold, old, now), null);
    assert.equal(waReportedSale(sold), true);
    assert.equal(historicalClose({ stage_slug: 'pago_reportado', wa_last_interaction_at: '2026-08-01T00:00:00Z' }, old, now), null);
    assert.equal(waReportedSale({ stage_slug: 'contactado' }), false);
  });
});

