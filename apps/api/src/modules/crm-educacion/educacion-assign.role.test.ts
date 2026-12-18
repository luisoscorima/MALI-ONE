import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import { EducacionCycleService } from './educacion-cycle.service';

function makeService(
  opp: { id: string; advisorEmail: string | null; closedAt: Date | null; category?: string; waCycleId?: number },
  siblings: Array<{ id: string; advisorEmail: string | null; category?: string }> = [],
  directory: unknown[] = [{ email: 'nuevo@mali.pe', role: 'asesor_comercial', all_programs: true }],
) {
  const ownershipCreates: unknown[] = [];
  const updates: unknown[] = [];
  const prisma = {
    educacionOpportunity: {
      findUnique: async () => opp,
      findFirst: async () => opp,
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({
      $executeRaw: async () => 1,
      educacionOpportunity: {
        findMany: async ({ where }: { where: { category?: string } }) =>
          [opp, ...siblings].filter(row => row.category === where.category),
        updateMany: async (q: { where: { id: { in: string[] } } }) => {
          updates.push(q);
          return { count: q.where.id.in.length };
        },
        findUniqueOrThrow: async () => ({ ...opp, advisorEmail: (updates[0] as any).data.advisorEmail }),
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
    service: new EducacionCycleService(prisma as never, { lineByCycle: async () => new Map(), advisorDirectory: async () => directory } as never),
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

  it('cambia todos los ciclos abiertos del mismo programa', async () => {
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

  it('un asesor por persona y programa: no transfiere otro programa aunque el asesor atienda ambos', async () => {
    const sibling = [{ id: 'opp-ep', advisorEmail: null, category: 'ep' }];
    const assign = async (directory: unknown[]) => {
      const built = makeService({ id: 'opp-ca', advisorEmail: null, closedAt: null, category: 'ca' }, sibling, directory);
      await built.service.assignFromQueue({
        opportunityId: 'opp-ca', advisorEmail: 'ana@mali.pe', actorEmail: 'coord@mali.pe', isCoordinator: true,
      });
      return built.ownershipCreates.map(row => (row as { opportunityId: string }).opportunityId);
    };
    assert.deepEqual(await assign([{ email: 'ana@mali.pe', role: 'asesor_comercial', programs: ['ca'] }]), ['opp-ca']);
    assert.deepEqual(await assign([{ email: 'ana@mali.pe', role: 'asesor_comercial', programs: ['ca', 'ep'] }]), ['opp-ca']);
    await assert.rejects(assign([{ email: 'ana@mali.pe', role: 'asesor_comercial', programs: ['ep'] }]), /habilitado/);
    await assert.rejects(assign([]), /habilitado/);
  });
});

describe('assignByWaCycleId · puente chat WA', () => {
  it('asigna por waCycleId y escribe en ONE', async () => {
    const { service, ownershipCreates } = makeService({
      id: 'opp-wa', advisorEmail: null, closedAt: null, waCycleId: 42,
    });
    const row = await service.assignByWaCycleId({
      waCycleId: 42,
      advisorEmail: 'nuevo@mali.pe',
      actorEmail: 'coord@mali.pe',
    });
    assert.equal((row as { advisorEmail?: string }).advisorEmail, 'nuevo@mali.pe');
    assert.equal(ownershipCreates.length, 1);
  });

  it('claimOnly rechaza si ONE ya tiene titular', async () => {
    const { service } = makeService({
      id: 'opp-wa', advisorEmail: 'titular@mali.pe', closedAt: null, waCycleId: 7,
    });
    await assert.rejects(
      () => service.assignByWaCycleId({
        waCycleId: 7,
        advisorEmail: 'asesor@mali.pe',
        actorEmail: 'asesor@mali.pe',
        claimOnly: true,
      }),
      (err: unknown) => err instanceof ForbiddenException,
    );
  });

  it('sin oportunidad en ONE → NotFound', async () => {
    const prisma = {
      educacionOpportunity: { findFirst: async () => null, findUnique: async () => null },
      educacionCapture: { findFirst: async () => null },
      $transaction: async () => null,
    };
    const service = new EducacionCycleService(
      prisma as never,
      { lineByCycle: async () => new Map(), advisorDirectory: async () => [] } as never,
    );
    await assert.rejects(
      () => service.assignByWaCycleId({
        waCycleId: 99, advisorEmail: 'a@mali.pe', actorEmail: 'c@mali.pe',
      }),
      /no encontrado/i,
    );
  });

  it('puente: permite claim aunque no pase advisorsForCategory (otro programa / rol)', async () => {
    const { service, ownershipCreates } = makeService(
      { id: 'opp-ca', advisorEmail: null, closedAt: null, category: 'ca', waCycleId: 11 },
      [],
      // En directorio, pero solo EP → la cola estricta lo rechazaría.
      [{ email: 'yo@mali.pe', role: 'asesor_comercial', programs: ['ep'] }],
    );
    const row = await service.assignByWaCycleId({
      waCycleId: 11,
      advisorEmail: 'yo@mali.pe',
      actorEmail: 'yo@mali.pe',
      claimOnly: true,
    });
    assert.equal((row as { advisorEmail?: string }).advisorEmail, 'yo@mali.pe');
    assert.equal(ownershipCreates.length, 1);
  });
});
