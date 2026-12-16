import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EducacionShiftService } from './educacion-shift.service';
import { limaDayKey } from './educacion-stages';

describe('disponibilidad de asesores', () => {
  it('sin filas, todos disponibles; available=false excluye', async () => {
    const day = limaDayKey();
    const prisma = {
      educacionAdvisorAvailability: {
        findMany: async () => [{ advisorEmail: 'ausente@mali.pe' }],
        findUnique: async ({ where }: { where: { advisorEmail_dayKey: { advisorEmail: string } } }) => {
          const email = where.advisorEmail_dayKey.advisorEmail;
          return email === 'ausente@mali.pe' ? { available: false } : null;
        },
      },
    };
    const service = new EducacionShiftService(prisma as never);
    assert.deepEqual(
      await service.filterAvailable(['ana@mali.pe', 'ausente@mali.pe', 'beto@mali.pe'], day),
      ['ana@mali.pe', 'beto@mali.pe'],
    );
    assert.equal(await service.isAvailable('ana@mali.pe', day), true);
    assert.equal(await service.isAvailable('ausente@mali.pe', day), false);
  });

  it('cobertura temporal: titular ausente → nextActionOwnerEmail sin tocar advisorEmail', async () => {
    const updates: unknown[] = [];
    const ownership: unknown[] = [];
    const prisma = {
      educacionAdvisorAvailability: {
        findUnique: async ({ where }: { where: { advisorEmail_dayKey: { advisorEmail: string } } }) => (
          where.advisorEmail_dayKey.advisorEmail === 'titular@mali.pe' ? { available: false } : null
        ),
        findMany: async () => [{ advisorEmail: 'titular@mali.pe' }],
      },
      educacionOpportunity: {
        findUnique: async () => ({
          id: 'opp-1',
          advisorEmail: 'titular@mali.pe',
          nextActionOwnerEmail: 'titular@mali.pe',
          nextActionType: 'primer_contacto',
          category: 'ca',
          waCycleId: null,
          closedAt: null,
        }),
        update: async (q: unknown) => { updates.push(q); return q; },
        groupBy: async () => [],
      },
      educacionOwnershipChange: {
        create: async (q: unknown) => { ownership.push(q); return q; },
      },
    };
    const waQueue = {
      advisorDirectory: async () => [
        { email: 'titular@mali.pe', role: 'asesor_comercial', programs: ['ca'] },
        { email: 'cubre@mali.pe', role: 'asesor_comercial', programs: ['ca'] },
        { email: 'otro@mali.pe', role: 'asesor_comercial', programs: ['ca'] },
      ],
    };
    const service = new EducacionShiftService(prisma as never, waQueue as never);
    const result = await service.ensureAbsenceCover('opp-1');
    assert.equal(result.action, 'covered');
    assert.equal(result.advisor_email, 'titular@mali.pe');
    assert.equal(result.covered_by, 'cubre@mali.pe');
    const data = (updates[0] as { data: { nextActionOwnerEmail: string; advisorEmail?: string } }).data;
    assert.equal(data.nextActionOwnerEmail, 'cubre@mali.pe');
    assert.equal(Object.hasOwn(data, 'advisorEmail'), false);
    assert.equal((ownership[0] as { data: { source: string } }).data.source, 'cover_absence');
  });

  it('titular disponible restaura cobertura previa', async () => {
    const updates: unknown[] = [];
    const prisma = {
      educacionAdvisorAvailability: {
        findUnique: async () => null,
      },
      educacionOpportunity: {
        findUnique: async () => ({
          id: 'opp-2',
          advisorEmail: 'titular@mali.pe',
          nextActionOwnerEmail: 'cubre@mali.pe',
          nextActionType: 'otro',
          category: 'ca',
          waCycleId: null,
          closedAt: null,
        }),
        updateMany: async (q: unknown) => { updates.push(q); return { count: 1 }; },
      },
      $transaction: async (fn: (tx: unknown) => Promise<void>) => fn(prisma),
      educacionOwnershipChange: { create: async () => null },
    };
    const service = new EducacionShiftService(prisma as never);
    const result = await service.ensureAbsenceCover('opp-2');
    assert.equal(result.action, 'restored');
    assert.equal(result.covered_by, null);
    assert.equal(
      (updates[0] as { data: { nextActionOwnerEmail: string } }).data.nextActionOwnerEmail,
      'titular@mali.pe',
    );
  });
});
