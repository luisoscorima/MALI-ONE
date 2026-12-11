import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EducacionCycleService } from './educacion-cycle.service';
import type { EducacionWaQueueService } from './educacion-wa-queue.service';

describe('listQueue / getCycleDetail · alcance por rol', () => {
  it('combina ambas fuentes, deduplica por vínculo explícito y pagina después de combinar', async () => {
    const createdAt = new Date('2026-01-01T12:00:00Z');
    const one = {
      id: 'one-80', waCycleId: 80, commercialAuthority: 'one', stageSlug: 'por_contactar',
      createdAt, updatedAt: createdAt, totalCallAttempts: 0, totalMessageAttempts: 0,
      person: { id: 'p', name: 'Contacto en ONE' },
    };
    const waCycle = (id: number, updated_at: string) => ({
      id, category: 'ca', advisor_email: 'asesor@mali.pe', stage_slug: 'por_contactar',
      started_at: updated_at, updated_at, closed_at: null,
    });
    const prisma = { educacionOpportunity: {
      count: async () => 1,
      findMany: async ({ select }: { select?: unknown }) => select ? [{ waCycleId: 80 }] : [one],
    }, educacionCrmActivity: {
      findMany: async () => [{ waCycleId: 81 }],
    } };
    const whatsapp = { read: async () => ({
      status: 'ok', rows: [waCycle(80, '2026-02-01T12:00:00Z'), waCycle(81, '2026-02-01T12:00:00Z')],
    }) };
    const service = new EducacionCycleService(prisma as never, whatsapp as unknown as EducacionWaQueueService);
    const filters = { view: 'all_cycles' as const, actorEmail: 'asesor@mali.pe', limit: 1 };
    const first = await service.listQueue(filters);
    const second = await service.listQueue({ ...filters, page: 2 });
    assert.equal(first.total, 2);
    assert.deepEqual(first.items.map(item => item.id), ['wa-cycle-81']);
    assert.deepEqual(second.items.map(item => item.id), ['one-80']);
    // Sistema: solo lo guardado en mali-whatsapp (sin registro en ONE).
    const onlyWa = await service.listQueue({ ...filters, system: 'wa' });
    assert.equal(onlyWa.total, 1);
    // Canal de origen: Prospectia deja fuera los ciclos de mali-whatsapp; mali-whatsapp los incluye.
    const prospectia = await service.listQueue({ ...filters, origin: 'prospectia' });
    assert.equal(prospectia.total, 1);
    assert.equal(prospectia.whatsapp_status, 'excluded');
    const viaWhatsapp = await service.listQueue({ ...filters, origin: 'whatsapp' });
    assert.equal(viaWhatsapp.total, 2);
    // Canal de interacción: Anura incluye el ciclo de WA con llamadas; Prospectia deja fuera los de WA.
    const calls = await service.listQueue({ ...filters, interaction: 'anura', limit: 5 });
    assert.deepEqual(calls.items.filter(item => item.origin === 'wa').map(item => item.id), ['wa-cycle-81']);
    const chats = await service.listQueue({ ...filters, interaction: 'prospectia' });
    assert.equal(chats.whatsapp_status, 'excluded');
  });

  it('ordena por último contacto (más reciente primero) mezclando ONE y mali-whatsapp, y pagina sobre el total', async () => {
    const at = (day: number) => new Date(`2026-01-${String(day).padStart(2, '0')}T12:00:00Z`);
    const row = (id: string, day: number) => ({
      id, advisorEmail: 'asesor@mali.pe', nextActionOwnerEmail: null, nextActionType: null, nextActionAt: null, closedAt: null,
      commercialAuthority: 'one', stageSlug: 'evaluando', category: 'ca', channel: 'manual',
      sourceLabel: null, interestCourse: null, interestSede: null, waCycleId: null, paymentReviewPending: false,
      totalCallAttempts: 0, totalMessageAttempts: 0, closeReason: null, createdAt: at(1), updatedAt: at(1),
      lastInteractionAt: at(day),
      person: { id: `p-${id}`, name: id, lastName: null, phone: null, email: null, waContactId: null },
      beneficiary: null,
    });
    const prisma = {
      educacionOpportunity: {
        count: async () => 2,
        findMany: async ({ select }: { select?: unknown }) => select ? [] : [row('one-5', 5), row('one-2', 2)],
      },
    };
    const wa = (id: number, day: number) => ({
      id, contact_id: id, category: 'ca', advisor_email: 'asesor@mali.pe', advisor_name: null, name: `wa-${day}`, last_name: null,
      stage_slug: 'evaluando', source_label: null, channel: null, interest_course: null, started_at: at(1).toISOString(),
      updated_at: at(1).toISOString(), closed_at: null, close_reason: null, promise_at: null, requires_review: false,
      last_interaction_at: at(day).toISOString(),
    });
    const whatsapp = { read: async () => ({ status: 'ok', rows: [wa(1, 3), wa(2, 7)] }) };
    const service = new EducacionCycleService(prisma as never, whatsapp as unknown as EducacionWaQueueService);
    const queue = await service.listQueue({ view: 'portfolio', actorEmail: 'asesor@mali.pe', isCoordinator: false });
    assert.deepEqual(queue.items.map(item => item.id), ['wa-cycle-2', 'one-5', 'wa-cycle-1', 'one-2']);
    const second = await service.listQueue({ view: 'portfolio', actorEmail: 'asesor@mali.pe', isCoordinator: false, page: 2, limit: 3 });
    assert.deepEqual(second.items.map(item => item.id), ['one-2']);
    assert.equal(queue.total, 4);
  });

  it('«Ver como» muestra la cartera del asesor elegido aunque quien consulta no sea coordinador', async () => {
    const wheres: unknown[] = [];
    const prisma = { educacionOpportunity: {
      count: async ({ where }: { where: unknown }) => { wheres.push(where); return 0; },
      findMany: async () => [],
    } };
    const whatsapp = { read: async () => ({ status: 'ok', rows: [] }) };
    const service = new EducacionCycleService(prisma as never, whatsapp as unknown as EducacionWaQueueService);
    await service.listQueue({
      view: 'portfolio', actorEmail: 'bgalarza@mali.pe', advisorEmail: 'darias@mali.pe', isCoordinator: false,
    });
    const filter = JSON.stringify(wheres);
    assert.match(filter, /darias@mali\.pe/);
    assert.doesNotMatch(filter, /bgalarza@mali\.pe/);
  });

  it('agrupa beneficiarios por contacto aunque sus ciclos estén fuera de la página', async () => {
    const date = new Date('2026-01-01T12:00:00Z');
    const relation = (personId: string, id: string) => ({
      personId, person: { waContactId: null }, beneficiary: { id, name: id, lastName: null },
    });
    const prisma = { educacionOpportunity: {
      count: async () => 3,
      findMany: async ({ select }: { select?: unknown }) => select
        ? [relation('contacto', 'Ana'), relation('contacto', 'Ana'), relation('contacto', 'Luis'), relation('otro', 'Rosa')]
        : [{ id: 'ciclo', person: { id: 'contacto' }, createdAt: date, updatedAt: date, stageSlug: 'por_contactar' }],
    } };
    const service = new EducacionCycleService(prisma as never);
    const queue = await service.listQueue({ view: 'all_cycles', system: 'one', limit: 1, isCoordinator: true });
    assert.deepEqual(queue.items[0].contact_beneficiaries.map(person => person.name), ['Ana', 'Luis']);
  });

  it('Pendientes usa el asesor seleccionado y conserva por separado los ciclos por revisar', async () => {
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
    const advisor = { equals: 'otro@mali.pe', mode: 'insensitive' };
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

  it('un asesor puede ver la cola de Equipo sin permiso para asignar', async () => {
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
    assert.deepEqual(where, { AND: [{ closedAt: null }] });
    assert.equal(queue.can_assign, false);
  });

  it('asesor ve tarea que cubre (cover_task) en detalle', async () => {
    const prisma = {
      educacionCrmActivity: { findMany: async () => [] },
      educacionOpportunity: {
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
          nextActionOwnerEmail: null,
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

  it('asesor con acceso al CRM ve el detalle de un ciclo ajeno', async () => {
    const prisma = {
      educacionCrmActivity: { findMany: async () => [] },
      educacionOpportunity: {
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
    const detail = await service.getCycleDetail('opp-ajeno', {
      actorEmail: 'asesor@mali.pe',
      isCoordinator: false,
    });
    assert.equal(detail.id, 'opp-ajeno');
  });

  it('coordinador puede ver detalle de cualquier ciclo del equipo', async () => {
    const prisma = {
      educacionCrmActivity: { findMany: async () => [] },
      educacionOpportunity: {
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
