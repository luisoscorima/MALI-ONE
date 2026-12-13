import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifyOpportunity,
  classifyProspectia,
  classifyWaChannel,
  sourceForLinkTag,
  type LinkSourceMap,
} from './educacion-captacion';
import { courseChange, isReturn } from './prospectia/prospectia-ingest.service';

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
