import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EducacionCycleService } from './educacion-cycle.service';
import type { EducacionWaQueueService } from './educacion-wa-queue.service';

describe('listQueue / getCycleDetail · alcance por rol', () => {
  const oneRow = (id: string, patch: Record<string, unknown> = {}) => ({
    id, advisorEmail: 'asesor@mali.pe', nextActionOwnerEmail: null, nextActionType: null, nextActionAt: null, closedAt: null,
    stageSlug: 'evaluando', category: 'ca', channel: 'manual', sourceLabel: null,
    interestCourse: null, interestSede: null, waCycleId: null, waContactId: null, prospectiaConversationId: null,
    paymentReviewPending: false, totalCallAttempts: 0, totalMessageAttempts: 0, closeReason: null,
    createdAt: new Date('2026-01-01T12:00:00Z'), updatedAt: new Date('2026-01-01T12:00:00Z'),
    lastInteractionAt: null, inactivitySide: null as string | null,
    captureSourceSlug: null, captureMedium: null, captureCampaign: null, captureDetail: null, captureSystem: null, captureAt: null,
    person: { id: `p-${id}`, name: id, lastName: null, phone: null, email: null, waContactId: null }, beneficiary: null,
    _count: { sales: 0 },
    ...patch,
  });
  const waCycle = (id: number, contact_id: number) => ({ id, contact_id });
  /** Select de filas de cola (tiene stageSlug); el de waCycleId/beneficiarios no. */
  const isQueueSelect = (select: unknown): select is Record<string, unknown> =>
    Boolean(select && typeof select === 'object' && 'stageSlug' in select);

  it('Pendientes prioriza observados de Caja, luego no leídos y recordatorios antes de paginar', async () => {
    const caja = oneRow('caja', { nextActionType: 'observacion_caja', nextActionAt: new Date() });
    const reminder = oneRow('hoy', { nextActionType: 'observacion', nextActionAt: new Date() });
    const unread = oneRow('sin-leer', { waCycleId: 80, nextActionType: 'observacion', nextActionAt: new Date() });
    const regular = oneRow('nuevo', { stageSlug: 'por_contactar' });
    const prisma = { educacionOpportunity: {
      count: async () => 4,
      groupBy: async () => [],
      findMany: async (q: { select?: unknown; where: any; take: number }) => {
        if (!isQueueSelect(q.select)) return [];
        const group = q.where.AND[1];
        let rows: ReturnType<typeof oneRow>[];
        if (group.OR?.[0]?.nextActionType === 'observacion_caja') rows = [caja];
        else if (group.OR) rows = [unread];
        else if (group.nextActionType === 'observacion') {
          assert.equal(group.nextActionAt.lte.toISOString().slice(11), '04:59:59.999Z');
          rows = [reminder];
        } else rows = [regular];
        return rows.filter(row => !q.where.id?.notIn?.includes(row.id)).slice(0, q.take);
      },
    } };
    const wa = { readUnread: async () => ({ status: 'ok', rows: [waCycle(80, 5)] }) };
    const service = new EducacionCycleService(prisma as never, wa as never);
    const ids = [];
    for (const page of [1, 2, 3, 4]) {
      const queue = await service.listQueue({ view: 'portfolio', actorEmail: 'asesor@mali.pe', bucket: 'pending', page, limit: 1 });
      ids.push(queue.items[0].id);
    }
    assert.deepEqual(ids, ['caja', 'sin-leer', 'hoy', 'nuevo']);
  });

  it('solo lista ciclos de ONE: los de mali-whatsapp sin ciclo en ONE ya no aparecen como filas', async () => {
    const queries: { where?: unknown; select?: unknown }[] = [];
    const prisma = { educacionOpportunity: {
      count: async () => 2,
      groupBy: async () => [],
      findMany: async (q: { where?: unknown; select?: unknown }) => {
        queries.push(q);
        if (!isQueueSelect(q.select)) return [{ waCycleId: 80 }];
        return (q.where as { id?: unknown }).id ? [] : [oneRow('one-80', { waCycleId: 80 }), oneRow('one-7', { waContactId: 7 })];
      },
    } };
    const whatsapp = { readUnread: async () => ({ status: 'ok', rows: [waCycle(80, 5), waCycle(81, 7)] }) };
    const service = new EducacionCycleService(prisma as never, whatsapp as unknown as EducacionWaQueueService);
    const queue = await service.listQueue({ view: 'all_cycles', actorEmail: 'asesor@mali.pe', bucket: 'pending', limit: 5 });
    assert.equal(queue.total, 2);
    assert.deepEqual(queue.items.map(item => [item.id, item.unread]), [['one-80', true], ['one-7', true]]);
    assert.equal(queue.whatsapp_status, 'ok');
    // Pendientes: el chat sin leer del ciclo 81 (sin ciclo en ONE) entra por el contacto; el 80, por su ciclo.
    const where = JSON.stringify(queries.find(q => isQueueSelect(q.select))?.where);
    assert.match(where, /"waContactId":\{"in":\[7\]\}/);
    assert.match(where, /"waCycleId":\{"in":\[80,81\]\}/);
    const page2 = await service.listQueue({ view: 'all_cycles', actorEmail: 'asesor@mali.pe', page: 2, limit: 1 });
    assert.deepEqual(page2.items.map(item => item.id), ['one-7']);
  });

  it('un ciclo cerrado no se marca no leído por el contacto', async () => {
    const prisma = { educacionOpportunity: {
      count: async () => 1,
      groupBy: async () => [],
      findMany: async (q: { select?: unknown }) => isQueueSelect(q.select)
        ? [oneRow('cerrado', { waContactId: 7, closedAt: new Date() })] : [],
    } };
    const whatsapp = { readUnread: async () => ({ status: 'ok', rows: [waCycle(81, 7)] }) };
    const service = new EducacionCycleService(prisma as never, whatsapp as unknown as EducacionWaQueueService);
    const queue = await service.listQueue({ view: 'all_cycles', actorEmail: 'asesor@mali.pe' });
    assert.equal(queue.items[0].unread, false);
  });

  it('un enlace viejo «wa-cycle-<id>» abre el ciclo de ONE enlazado', async () => {
    const asked: unknown[] = [];
    const prisma = {
      educacionCrmActivity: { findMany: async () => [] },
      educacionOpportunity: {
        findMany: async () => [],
        findFirst: async (q: unknown) => { asked.push(q); return { id: 'one-80' }; },
        findUnique: async ({ where }: { where: { id: string } }) => ({
          ...oneRow(where.id), sales: [], attemptLogs: [], ownershipChanges: [], activities: [], captures: [], conversations: [],
          interestOptions: null, paymentReportedAt: null, paymentModality: null, firstInstallmentAmount: null,
        }),
      },
    };
    const service = new EducacionCycleService(prisma as never);
    const detail = await service.getCycleDetail('wa-cycle-80', { actorEmail: 'asesor@mali.pe', isCoordinator: false });
    assert.equal(detail.id, 'one-80');
    assert.match(JSON.stringify(asked), /"waCycleId":80/);
  });

  it('detalle expone métricas de inactividad y toques (CA 30 / EP 60 / toques 8)', async () => {
    const last = new Date('2026-12-01T15:00:00Z');
    const prisma = {
      educacionCrmActivity: { findMany: async () => [] },
      educacionOpportunity: {
        findMany: async () => [],
        findUnique: async ({ where }: { where: { id: string } }) => ({
          ...oneRow(where.id, {
            category: 'ep',
            lastInteractionAt: last,
            inactivitySide: 'lead',
            totalCallAttempts: 3,
            totalMessageAttempts: 2,
          }),
          sales: [], attemptLogs: [], ownershipChanges: [], activities: [], captures: [], conversations: [],
          interestOptions: null, paymentReportedAt: null, paymentModality: null, firstInstallmentAmount: null,
        }),
      },
    };
    const service = new EducacionCycleService(prisma as never);
    const detail = await service.getCycleDetail('opp-metrics', { actorEmail: 'asesor@mali.pe', isCoordinator: false });
    assert.equal(detail.touch_count, 5);
    assert.equal(detail.touch_limit, 8);
    assert.equal(detail.inactivity_threshold_days, 60);
    assert.equal(detail.inactivity_side, 'lead');
    assert.equal(detail.last_interaction_at, last.toISOString());
    assert.equal(typeof detail.inactive_days, 'number');
    assert.ok((detail.inactive_days as number) >= 0);
  });

  it('«Ver como» ignora el asesor seleccionado si quien consulta no es coordinador', async () => {
    const wheres: unknown[] = [];
    const prisma = { educacionOpportunity: {
      count: async ({ where }: { where: unknown }) => { wheres.push(where); return 0; },
      findMany: async () => [],
    } };
    const whatsapp = { readUnread: async () => ({ status: 'ok', rows: [] }) };
    const service = new EducacionCycleService(prisma as never, whatsapp as unknown as EducacionWaQueueService);
    await service.listQueue({
      view: 'portfolio', actorEmail: 'bgalarza@mali.pe', advisorEmail: 'darias@mali.pe', isCoordinator: false,
    });
    const filter = JSON.stringify(wheres);
    assert.doesNotMatch(filter, /darias@mali\.pe/);
    assert.match(filter, /bgalarza@mali\.pe/);
  });

  it('agrupa beneficiarios por contacto aunque sus ciclos estén fuera de la página', async () => {
    const relation = (personId: string, id: string) => ({
      personId, person: { waContactId: null }, beneficiary: { id, name: id, lastName: null },
    });
    const prisma = { educacionOpportunity: {
      count: async () => 3,
      groupBy: async () => [{ personId: 'contacto', _count: { _all: 3, closedAt: 1 } }],
      findMany: async ({ select }: { select?: unknown }) => isQueueSelect(select)
        ? [oneRow('ciclo', { person: { id: 'contacto', name: 'ciclo', lastName: null, phone: null, email: null, waContactId: null } })]
        : [relation('contacto', 'Ana'), relation('contacto', 'Ana'), relation('contacto', 'Luis'), relation('otro', 'Rosa')],
    } };
    const service = new EducacionCycleService(prisma as never);
    const queue = await service.listQueue({ view: 'all_cycles', system: 'one', limit: 1, isCoordinator: true });
    assert.deepEqual(queue.items[0].contact_beneficiaries.map(person => person.name), ['Ana', 'Luis']);
    assert.equal(queue.items[0].contact_cycles, 3);
    assert.equal(queue.items[0].contact_open_cycles, 2);
  });

  it('ordena por llegada sin `nulls`, que Prisma rechaza en createdAt', async () => {
    const orders: unknown[] = [];
    const prisma = { educacionOpportunity: {
      count: async () => 0, groupBy: async () => [],
      findMany: async ({ orderBy }: { orderBy?: unknown }) => { orders.push(orderBy); return []; },
    } };
    await new EducacionCycleService(prisma as never).listQueue({ view: 'all_cycles', contactId: 'contacto', sort: 'created' });
    assert.deepEqual(orders[0], [{ createdAt: 'desc' }, { id: 'asc' }]);
  });

  it('totalsOnly solo cuenta: sin filas ni lectura de página', async () => {
    let reads = 0;
    const prisma = { educacionOpportunity: {
      count: async () => 599,
      groupBy: async () => [],
      findMany: async () => { reads += 1; return []; },
    } };
    const wa = { readUnread: async () => ({ status: 'ok', rows: [] }) };
    const service = new EducacionCycleService(prisma as never, wa as never);
    const pending = await service.listQueue({
      view: 'portfolio', actorEmail: 'khuerta@mali.pe', bucket: 'pending', totalsOnly: true, limit: 1,
    });
    assert.equal(pending.total, 599);
    assert.deepEqual(pending.items, []);
    assert.equal(reads, 0);
    const active = await service.listQueue({
      view: 'portfolio', actorEmail: 'khuerta@mali.pe', bucket: 'active', totalsOnly: true, limit: 1,
    });
    assert.equal(active.total, 599);
    assert.equal(reads, 0);
  });

  it('Pendientes usa al asesor autenticado y conserva por separado los ciclos por revisar', async () => {
    const queries: unknown[] = [];
    const prisma = {
      educacionOpportunity: {
        count: async (q: unknown) => {
          queries.push(q);
          return 0;
        },
        findMany: async (q: unknown) => {
          queries.push(q);
          return [];
        },
      },
    };
    const service = new EducacionCycleService(prisma as never);
    await service.listQueue({
      view: 'my_pending',
      actorEmail: 'asesor@mali.pe',
      advisorEmail: 'otro@mali.pe',
      task: 'review',
      isCoordinator: false,
    });
    const where = (queries[0] as { where: { AND: unknown[] } }).where;
    const advisor = { equals: 'asesor@mali.pe', mode: 'insensitive' };
    assert.deepEqual(where.AND[0], { OR: [
      { nextActionOwnerEmail: advisor },
      { nextActionOwnerEmail: null, advisorEmail: advisor },
      { nextActionOwnerEmail: '', advisorEmail: advisor },
    ] });
    assert.deepEqual(where.AND[2], {
      closedAt: null, nextActionType: null,
      stageSlug: { in: ['por_contactar', 'contactado', 'seguimiento', 'negociacion'] },
    });
  });

  it('pedir la cola de Equipo como asesor mantiene el filtro de titular y cobertura', async () => {
    const queries: unknown[] = [];
    const prisma = {
      educacionOpportunity: {
        count: async (q: unknown) => {
          queries.push(q);
          return 0;
        },
        findMany: async () => [],
      },
    };
    const service = new EducacionCycleService(prisma as never);
    const queue = await service.listQueue({
      view: 'all_open',
      actorEmail: 'asesor@mali.pe',
      isCoordinator: false,
    });
    const where = (queries[0] as { where: Record<string, unknown> }).where;
    const own = { equals: 'asesor@mali.pe', mode: 'insensitive' };
    assert.deepEqual(where, { AND: [{ closedAt: null }, { OR: [
      { advisorEmail: own }, { closedAt: null, nextActionOwnerEmail: own },
    ] }] });
    assert.equal(queue.can_assign, false);
  });

  it('asesor ve el detalle durante una cobertura activa', async () => {
    const prisma = {
      educacionCrmActivity: { findMany: async () => [] },
      educacionOpportunity: {
        findMany: async () => [],
        findUnique: async () => ({
          id: 'opp-cover',
          stageSlug: 'evaluando',
          category: 'ca',
          channel: 'wa',
          sourceLabel: null,
          interestCourse: null,
          interestSede: null,
          interestOptions: null,
          advisorEmail: 'titular@mali.pe',
          nextActionType: 'contacto_acordado',
          nextActionAt: null,
          nextActionOwnerEmail: 'cubre@mali.pe',
          paymentReportedAt: null,
          paymentReviewPending: false,
          paymentModality: null,
          firstInstallmentAmount: null,
          totalCallAttempts: 0,
          totalMessageAttempts: 0,
          closedAt: null,
          closeReason: null,
          waCycleId: null,
          person: { id: 'p1', name: 'A', lastName: 'B', phone: null, email: null },
          beneficiary: null,
          sales: [],
          attemptLogs: [],
          ownershipChanges: [{
            fromEmail: 'titular@mali.pe',
            toEmail: 'titular@mali.pe',
            actorEmail: 'cubre@mali.pe',
            source: 'cover_task',
            reason: 'cobertura',
            createdAt: new Date(),
          }],
        }),
      },
    };
    const service = new EducacionCycleService(prisma as never);
    const detail = await service.getCycleDetail('opp-cover', {
      actorEmail: 'cubre@mali.pe',
      isCoordinator: false,
    });
    assert.equal(detail.id, 'opp-cover');
  });

  it('asesor con acceso al CRM no ve el detalle de un ciclo ajeno', async () => {
    const prisma = {
      educacionCrmActivity: { findMany: async () => [] },
      educacionOpportunity: {
        findMany: async () => [],
        findUnique: async () => ({
          id: 'opp-ajeno',
          advisorEmail: 'otro@mali.pe',
          nextActionOwnerEmail: null,
          person: { id: 'p1', name: 'A', lastName: 'B', phone: null, email: null },
          beneficiary: null,
          sales: [],
          attemptLogs: [],
          ownershipChanges: [],
          stageSlug: 'por_contactar',
          category: 'ca',
          channel: 'wa',
          sourceLabel: null,
          interestCourse: null,
          interestSede: null,
          interestOptions: null,
          nextActionType: null,
          nextActionAt: null,
          paymentReportedAt: null,
          paymentReviewPending: false,
          paymentModality: null,
          firstInstallmentAmount: null,
          totalCallAttempts: 0,
          totalMessageAttempts: 0,
          closedAt: null,
          closeReason: null,
          waCycleId: null,
        }),
      },
    };
    const service = new EducacionCycleService(prisma as never);
    await assert.rejects(service.getCycleDetail('opp-ajeno', {
      actorEmail: 'asesor@mali.pe',
      isCoordinator: false,
    }), /bandeja/);
  });

  it('coordinador puede ver detalle de cualquier ciclo del equipo', async () => {
    const prisma = {
      educacionCrmActivity: { findMany: async () => [] },
      educacionOpportunity: {
        findMany: async () => [],
        findUnique: async () => ({
          id: 'opp-equipo',
          prospectiaConversationId: 123,
          advisorEmail: 'asesor@mali.pe',
          nextActionOwnerEmail: null,
          person: { id: 'p1', name: 'A', lastName: 'B', phone: null, email: null },
          beneficiary: null,
          sales: [],
          attemptLogs: [],
          ownershipChanges: [],
          stageSlug: 'por_contactar',
          category: 'ca',
          channel: 'wa',
          sourceLabel: null,
          interestCourse: null,
          interestSede: null,
          interestOptions: null,
          nextActionType: null,
          nextActionAt: null,
          paymentReportedAt: null,
          paymentReviewPending: false,
          paymentModality: null,
          firstInstallmentAmount: null,
          totalCallAttempts: 0,
          totalMessageAttempts: 0,
          closedAt: null,
          closeReason: null,
          waCycleId: null,
        }),
      },
    };
    const service = new EducacionCycleService(prisma as never);
    const detail = await service.getCycleDetail('opp-equipo', {
      actorEmail: 'coord@mali.pe',
      isCoordinator: true,
    });
    assert.equal(detail.id, 'opp-equipo');
    assert.match(detail.conversation_url ?? '', /\/conversations\/123$/);
  });
});
