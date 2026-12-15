import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createHash } from 'node:crypto';
import { approvedOwners } from './educacion-owner-batch';
import { reviewCase } from './educacion-owner-review.service';

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const key = (s: string) => (s ? createHash('md5').update(s).digest('hex') : '');
const seconds = (t: string | Date | null) => (t ? Math.round(new Date(t).getTime() / 1000) : 0);

function fingerprint(input: {
  cycle: number; category: string; stage: string; contact: number;
  one: string; other: string; assignedAt: string | null; assignedWa: string | null;
}) {
  return hash([
    input.cycle, input.category, input.stage, input.contact,
    key(input.one), key(input.other), seconds(input.assignedAt), seconds(input.assignedWa),
  ].join('|'));
}

const baseLocal = {
  id: 'opp-1', personId: 'p1', category: 'ep', waCycleId: 31, waContactId: 10,
  advisorEmail: 'ana@mali.pe', stageSlug: 'por_contactar', assignedAt: new Date('2026-11-18T21:50:39Z'),
  updatedAt: new Date('2026-11-18T21:50:39Z'), paymentReportedAt: null, paymentReviewPending: false,
  requiresReview: false, nextActionOwnerEmail: null,
  person: { name: 'Ana', lastName: 'Pérez' }, sales: [], attemptLogs: [], activities: [],
};

const baseWa = {
  id: 31, contact: 10, program: 'ep', owner: null as string | null,
  assigned: null as string | null, updated: '2026-11-18T21:50:39.000Z', flagged: false,
  stage: 'por_contactar', claim: null as string | null, claimant: null as string | null,
  reply: null as string | null, sender: null as string | null, participants: [] as string[],
  unknown: false, version: 'v1',
};

function withApproved(fp: string, run: () => void) {
  const original = approvedOwners.has.bind(approvedOwners);
  approvedOwners.has = (value: string) => value === fp || original(value);
  try {
    run();
  } finally {
    approvedOwners.has = original;
  }
}

describe('reviewCase · lote sincronizables', () => {
  it('marca automatico ONE→WA cuando la huella está aprobada y no hay titular en WA', () => {
    const assignedAt = '2026-11-18T21:50:39.000Z';
    const local = { ...baseLocal, assignedAt: new Date(assignedAt) };
    const fp = fingerprint({
      cycle: 31, category: 'ep', stage: 'por_contactar', contact: 10,
      one: 'ana@mali.pe', other: '', assignedAt, assignedWa: null,
    });
    withApproved(fp, () => {
      const item = reviewCase(local as never, baseWa, [local as never], ['ana@mali.pe']);
      assert.equal(item.automatic, true);
      assert.equal(item.one, 'ana@mali.pe');
      assert.equal(item.other, '');
      assert.equal(item.reason, 'Solo ONE');
    });
  });

  it('marca automatico WA→ONE con toma y atención del mismo asesor', () => {
    const assigned = '2026-11-20T15:00:00.000Z';
    const claim = '2026-11-20T15:01:00.000Z';
    const reply = '2026-11-20T15:05:00.000Z';
    const local = { ...baseLocal, id: 'opp-2', waCycleId: 999, advisorEmail: null, assignedAt: null };
    const wa = {
      ...baseWa, id: 999, owner: 'beto@mali.pe', assigned,
      claim, claimant: 'beto@mali.pe', reply, sender: 'beto@mali.pe', participants: ['beto@mali.pe'],
    };
    const fp = fingerprint({
      cycle: 999, category: 'ep', stage: 'por_contactar', contact: 10,
      one: '', other: 'beto@mali.pe', assignedAt: null, assignedWa: assigned,
    });
    withApproved(fp, () => {
      const item = reviewCase(local as never, wa, [local as never], ['beto@mali.pe']);
      assert.equal(item.automatic, true);
      assert.equal(item.reason, 'Solo WhatsApp');
    });
  });

  it('manda a coordinación si hay dos titulares o pago', () => {
    const two = reviewCase(
      baseLocal as never,
      { ...baseWa, owner: 'beto@mali.pe', assigned: '2026-11-19T10:00:00Z' },
      [baseLocal as never],
      ['ana@mali.pe', 'beto@mali.pe'],
    );
    assert.equal(two.automatic, false);
    assert.equal(two.reason, 'Dos titulares');

    const paid = reviewCase(
      { ...baseLocal, paymentReportedAt: new Date() } as never,
      baseWa,
      [{ ...baseLocal, paymentReportedAt: new Date() } as never],
      ['ana@mali.pe'],
    );
    assert.equal(paid.automatic, false);
    assert.equal(paid.reason, 'Pago reportado');
  });

  it('sin huella aprobada no es automatico aunque cumpla el resto', () => {
    const item = reviewCase(baseLocal as never, baseWa, [baseLocal as never], ['ana@mali.pe']);
    // La huella inventada no está en el lote cerrado.
    assert.equal(item.automatic, false);
    assert.equal(item.reason, 'Solo ONE');
  });
});

describe('approvedOwners', () => {
  it('tiene el lote cerrado de 189 huellas', () => {
    assert.equal(approvedOwners.size, 189);
  });
});
