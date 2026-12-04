import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import { EducacionCycleService } from './educacion-cycle.service';

describe('listQueue / getCycleDetail · alcance por rol', () => {
  it('Mi trabajo filtra por titular o responsable de la tarea', async () => {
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
      isCoordinator: false,
    });
    const where = (queries[0] as { where: Record<string, unknown> }).where;
    assert.ok(Array.isArray(where.OR));
    const or = where.OR as Array<Record<string, unknown>>;
    assert.ok(or.some((c) => c.advisorEmail === 'asesor@mali.pe'));
    assert.ok(or.some((c) => c.nextActionOwnerEmail === 'asesor@mali.pe'));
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
    assert.equal(where.OR, undefined);
    assert.equal(where.closedAt, null);
    assert.equal(queue.can_assign, false);
  });

  it('asesor ve tarea que cubre (cover_task) en detalle', async () => {
    const prisma = {
      educacionOpportunity: {
        findUnique: async () => ({
          id: 'opp-cover',
          stageSlug: 'en_conversacion',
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

  it('asesor recibe 403 en detalle de ciclo ajeno', async () => {
    const prisma = {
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
    await assert.rejects(
      () => service.getCycleDetail('opp-ajeno', {
        actorEmail: 'asesor@mali.pe',
        isCoordinator: false,
      }),
      (err: unknown) => err instanceof ForbiddenException,
    );
  });

  it('coordinador puede ver detalle de cualquier ciclo del equipo', async () => {
    const prisma = {
      educacionOpportunity: {
        findUnique: async () => ({
          id: 'opp-equipo',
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
  });
});
