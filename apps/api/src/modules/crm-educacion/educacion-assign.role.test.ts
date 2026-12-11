import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import { EducacionCycleService } from './educacion-cycle.service';

function makeService(
  opp: { id: string; advisorEmail: string | null; closedAt: Date | null },
  siblings: Array<{ id: string; advisorEmail: string | null }> = [],
) {
  const ownershipCreates: unknown[] = [];
  const updates: unknown[] = [];
  const prisma = {
    educacionOpportunity: {
      findUnique: async () => opp,
      update: async (q: unknown) => {
        updates.push(q);
        return { ...opp, ...(q as { data: object }).data, person: {}, beneficiary: null };
      },
    },
    educacionOwnershipChange: {
      create: async (q: unknown) => {
        ownershipCreates.push(q);
        return q;
      },
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({
      educacionOpportunity: {
        findMany: async () => siblings,
        updateMany: async (q: unknown) => { updates.push(q); return { count: siblings.length }; },
        update: async (q: unknown) => {
          updates.push(q);
          return { ...opp, ...(q as { data: object }).data, person: {}, beneficiary: null };
        },
      },
      educacionOwnershipChange: {
        createMany: async (q: { data: unknown[] }) => {
          ownershipCreates.push(...q.data);
          return { count: q.data.length };
        },
      },
    }),
  };
  return {
    service: new EducacionCycleService(prisma as never),
    ownershipCreates,
    updates,
  };
}

describe('assignFromQueue · rol real', () => {
  it('rechaza a un asesor común (sin isCoordinator)', async () => {
    const { service } = makeService({
      id: 'opp-1',
      advisorEmail: null,
      closedAt: null,
    });
    await assert.rejects(
      () => service.assignFromQueue({
        opportunityId: 'opp-1',
        advisorEmail: 'asesor@mali.pe',
        actorEmail: 'asesor@mali.pe',
        isCoordinator: false,
      }),
      (err: unknown) => err instanceof ForbiddenException,
    );
  });

  it('permite a un coordinador real reasignar', async () => {
    const { service, ownershipCreates } = makeService({
      id: 'opp-1',
      advisorEmail: 'viejo@mali.pe',
      closedAt: null,
    });
    const row = await service.assignFromQueue({
      opportunityId: 'opp-1',
      advisorEmail: 'nuevo@mali.pe',
      actorEmail: 'coord@mali.pe',
      isCoordinator: true,
      reason: 'Balanceo',
    });
    assert.equal((row as { advisorEmail?: string }).advisorEmail, 'nuevo@mali.pe');
    assert.equal(ownershipCreates.length, 1);
  });

  it('un asesor por lead: los otros ciclos abiertos de la persona pasan al mismo asesor', async () => {
    const { service, ownershipCreates, updates } = makeService(
      { id: 'opp-1', advisorEmail: 'viejo@mali.pe', closedAt: null },
      [{ id: 'opp-2', advisorEmail: 'otro@mali.pe' }],
    );
    await service.assignFromQueue({
      opportunityId: 'opp-1', advisorEmail: 'nuevo@mali.pe', actorEmail: 'coord@mali.pe', isCoordinator: true,
    });
    assert.deepEqual(ownershipCreates.map(row => (row as { opportunityId: string }).opportunityId), ['opp-1', 'opp-2']);
    assert.deepEqual((updates[0] as { where: unknown; data: { advisorEmail: string } }).data.advisorEmail, 'nuevo@mali.pe');
  });
});
