import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import { EducacionCycleService } from './educacion-cycle.service';

function makeService(opp: { id: string; advisorEmail: string | null; closedAt: Date | null }) {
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
});
