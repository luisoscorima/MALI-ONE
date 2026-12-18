import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CatalogEducacionService } from './catalog-educacion.service';

test('lo vendible de Extensión Profesional sale agrupado: libres, diseño y programa con sus cursos', async () => {
  const programa = { id: 'p1', nombre: 'Gestión Cultural', crmDisponible: true };
  const cursos = [
    { id: 'c1', nombre: 'Legislación cultural', crmDisponible: true, area: { codigo: 'ACL', nombre: 'Arte y Cultura' }, programas: [{ programa }] },
    { id: 'c2', nombre: 'Museografía', crmDisponible: true, area: { codigo: 'ACL', nombre: 'Arte y Cultura' }, programas: [] },
    { id: 'c3', nombre: 'Novela', crmDisponible: false, area: { codigo: 'DCC', nombre: 'Diseño y Comunicaciones' }, programas: [] },
  ];
  const db = {
    educacionCatalogCurso: { findMany: async ({ where }: { where: { area?: unknown } }) => where.area ? cursos : [] },
    educacionCatalogPrograma: { findMany: async () => [programa] },
    educacionCatalogSede: { findMany: async () => [] },
  };
  const service = Object.assign(Object.create(CatalogEducacionService.prototype) as object, { prisma: db }) as unknown as CatalogEducacionService;
  const { ep } = await service.saleOptions();
  assert.deepEqual(ep.map(row => [row.ref, row.linea, row.crm, row.grupos]), [
    ['programa:p1', 'ACP', true, ['Gestión Cultural']],
    ['curso:c1', 'ACL', true, ['Cursos Libres', 'Gestión Cultural']],
    ['curso:c2', 'ACL', true, ['Cursos Libres']],
    ['curso:c3', 'DCC', false, ['Diseño y Comunicaciones']],
  ]);
});
