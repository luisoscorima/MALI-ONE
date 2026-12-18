import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CrmEducacionController } from './crm-educacion.controller';
import { ADVISOR_ROUTES, CASHIER_ROUTES, EducacionRoleGuard } from './educacion-role.guard';
import { EducacionMembersService, teamOf } from './educacion-members.service';

type Access = 'full' | 'advisor' | 'cashier' | 'none';
const open = async (access: Access, route: string, own = false) => {
  const seen: unknown[] = [];
  const guard = new EducacionRoleGuard({
    accessFor: async () => ({ access, role: null }),
    worksCycle: async (...args: unknown[]) => { seen.push(args); return own; },
    worksPerson: async (...args: unknown[]) => { seen.push(args); return own; },
  } as never);
  const context = {
    switchToHttp: () => ({ getRequest: () => ({ user: { email: 'Ana@mali.pe' }, params: { id: 'x1' } }) }),
    getHandler: () => ({ name: route }),
  };
  return { ok: await guard.canActivate(context as never).catch(() => false), seen };
};

describe('control por rol del CRM Educación', () => {
  it('las rutas listadas existen en el controlador', () => {
    for (const name of [...Object.keys(ADVISOR_ROUTES), ...CASHIER_ROUTES]) {
      assert.equal(typeof (CrmEducacionController.prototype as unknown as Record<string, unknown>)[name], 'function', name);
    }
  });

  it('lo que no está en la lista queda cerrado para asesor y cajero', async () => {
    for (const route of ['contacts', 'cycles', 'assignOpportunity', 'updateTeam', 'setAvailability', 'importLeads', 'toString']) {
      assert.equal((await open('advisor', route, true)).ok, false, route);
      assert.equal((await open('cashier', route, true)).ok, false, route);
      assert.equal((await open('full', route)).ok, true, route);
    }
  });

  it('el asesor solo abre lo suyo', async () => {
    assert.equal((await open('advisor', 'listQueue')).ok, true);
    assert.equal((await open('advisor', 'reportPayment')).ok, false);
    assert.equal((await open('advisor', 'reportPayment', true)).ok, true);
    assert.deepEqual((await open('advisor', 'cycleDetail', true)).seen, [['ana@mali.pe', 'x1']]);
    assert.equal((await open('advisor', 'confirmCaja', true)).ok, false);
  });

  it('el cajero solo abre Caja; sin rol, solo /me', async () => {
    assert.equal((await open('cashier', 'confirmCaja')).ok, true);
    assert.equal((await open('cashier', 'listQueue')).ok, false);
    assert.equal((await open('none', 'listQueue')).ok, false);
    assert.equal((await open('none', 'me')).ok, true);
  });
});

describe('personas de mali-whatsapp', () => {
  it('el equipo sale de las categorías CA y EP', () => {
    assert.deepEqual([['general', 'ca'], ['ep', 'sur'], ['ca', 'ep'], ['general']].map(teamOf), ['ca', 'ep', 'ambos', null]);
  });

  it('sin sincronización inicial el CRM queda cerrado para operadores', async () => {
    const service = new EducacionMembersService({
      educacionMember: { findUnique: async () => null },
    } as never, {} as never);
    assert.equal((await service.accessFor({ email: 'a@mali.pe', role: 'operator' } as never)).access, 'none');
  });

  it('una lista vacía no quita accesos', async () => {
    const service = new EducacionMembersService({} as never, { fetchEducationUsers: async () => [] } as never);
    await assert.rejects(service.refresh(), /lista vacía/);
  });

  it('no cambia el rol propio ni el de quien se administra en mali-whatsapp', async () => {
    const service = (editable: boolean) => new EducacionMembersService({
      educacionMember: { findUnique: async () => ({ email: 'a@mali.pe', editable }) },
    } as never, { updateEducationUser: () => assert.fail('no debe llamar a mali-whatsapp') } as never);
    await assert.rejects(service(true).update('a@mali.pe', { role: 'cajero' }, 'a@mali.pe'), /propio rol/);
    await assert.rejects(service(false).update('a@mali.pe', { role: 'cajero' }, 'b@mali.pe'), /mali-whatsapp/);
  });
});
