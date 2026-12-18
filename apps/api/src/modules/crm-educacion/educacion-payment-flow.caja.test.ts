import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EducacionPaymentFlowService } from './educacion-payment-flow.service';

const person = {
  id: 'p-1', name: 'Ana', lastName: 'Pérez', phone: '+51999', email: 'ana@mail.pe', documentId: '72921560',
};

describe('listCaja · compatibilidad legacy', () => {
  it('leer Caja no crea ventas ni reportes a partir de una marca de revisión', async () => {
    const service = new EducacionPaymentFlowService({
      $queryRaw: async () => [],
      educacionPaymentReport: { groupBy: async () => [], findMany: async () => [] },
    } as never);
    assert.deepEqual((await service.listCaja('pending')).items, []);
    assert.equal((await service.listCaja('all')).total, 0);
  });

  it('no duplica si ya hay pending report y resuelve oportunidad huérfana en la venta', async () => {
    const creates: unknown[] = [];
    const opp = {
      id: 'opp-2',
      stageSlug: 'pago_reportado',
      closedAt: null,
      category: 'cursos',
      interestCourse: 'Ceramica',
      interestSede: null,
      advisorEmail: 'asesor@mali.pe',
      person,
      beneficiary: null,
    };
    const sale = {
      id: 'sale-2',
      opportunityId: null,
      amountAgreed: 200,
      currency: 'PEN',
      reportedTxnCode: 'TX-2',
      reportedMethod: 'yape',
      notes: 'Sin operación en Treasury · Yape',
      applications: [],
      items: [],
      allocations: [],
      opportunity: null,
    };
    const report = {
      id: 'rpt_sale-2',
      createdAt: new Date('2026-12-11T12:00:00Z'),
      status: 'pending',
      amount: 200,
      reportedTxnCode: 'TX-2',
      reportedMethod: 'yape',
      notes: sale.notes,
      proofUrl: null,
      observedNote: null,
      opportunityId: 'opp-2',
      sale,
    };
    const prisma = {
      $queryRaw: async () => [],
      educacionOpportunity: {
        findMany: async (q: { where?: { id?: { in: string[] }; paymentReviewPending?: boolean } }) => {
          if (q.where?.paymentReviewPending) {
            return [{ id: 'opp-2', waCycleId: null, advisorEmail: 'asesor@mali.pe', paymentReportedAt: null, sales: [] }];
          }
          if (q.where?.id?.in) return [opp];
          return [];
        },
      },
      educacionPaymentReport: {
        groupBy: async () => [],
        findMany: async (q: { where?: { opportunityId?: { in: string[] }; status?: string } }) => {
          if (q.where?.opportunityId?.in && q.where.status === 'pending') {
            return [{ opportunityId: 'opp-2' }];
          }
          return [report];
        },
        create: async (q: unknown) => { creates.push(q); return q; },
      },
      educacionSale: { findFirst: async () => null, update: async () => ({}) },
      educacionPaymentApplication: { groupBy: async () => [] },
      treasuryPayment: { findMany: async () => [] },
      niubizPayCashPayment: { findMany: async () => [] },
      mercadoPagoPayment: { findMany: async () => [] },
    };

    const service = new EducacionPaymentFlowService(prisma as never);
    const pending = await service.listCaja('pending');
    assert.equal(creates.length, 0);
    assert.equal(pending.items.length, 1);
    assert.equal(pending.items[0].opportunity_id, 'opp-2');
    assert.equal(pending.items[0].report_amount, 200);
    assert.equal(pending.items[0].reported_method, 'yape');
  });

  it('filtra confirmed / observed sin mezclar estados', async () => {
    const opp = {
      id: 'opp-3', stageSlug: 'venta_exitosa', closedAt: new Date(), category: 'cursos',
      interestCourse: 'X', interestSede: null, advisorEmail: 'a@mali.pe', person, beneficiary: null,
    };
    const sale = {
      id: 'sale-3', opportunityId: 'opp-3', amountAgreed: 100, currency: 'PEN',
      applications: [], items: [], allocations: [], opportunity: opp,
    };
    const rows = [
      { id: 'r1', status: 'pending', amount: 40, createdAt: new Date('2026-12-12T10:00:00Z'),
        reportedTxnCode: 'A', reportedMethod: null, notes: null, proofUrl: null, observedNote: null,
        opportunityId: 'opp-3', sale },
      { id: 'r2', status: 'confirmed', amount: 60, createdAt: new Date('2026-12-12T11:00:00Z'),
        reportedTxnCode: 'B', reportedMethod: null, notes: null, proofUrl: null, observedNote: null,
        opportunityId: 'opp-3', sale },
      { id: 'r3', status: 'observed', amount: 20, createdAt: new Date('2026-12-12T09:00:00Z'),
        reportedTxnCode: 'C', reportedMethod: null, notes: null, proofUrl: null, observedNote: 'falta dni',
        opportunityId: 'opp-3', sale },
    ];
    const prisma = {
      $queryRaw: async () => [],
      educacionOpportunity: { findMany: async () => [] },
      educacionPaymentReport: {
        groupBy: async () => [],
        findMany: async (q: { where?: { status?: string } }) => {
          if (!q.where?.status) return rows;
          return rows.filter(r => r.status === q.where!.status);
        },
      },
      educacionPaymentApplication: { groupBy: async () => [] },
      treasuryPayment: { findMany: async () => [] },
      niubizPayCashPayment: { findMany: async () => [] },
      mercadoPagoPayment: { findMany: async () => [] },
    };
    const service = new EducacionPaymentFlowService(prisma as never);
    assert.deepEqual((await service.listCaja('pending')).items.map(i => i.report_id), ['r1']);
    assert.deepEqual((await service.listCaja('confirmed')).items.map(i => i.report_id), ['r2']);
    assert.deepEqual((await service.listCaja('observed')).items.map(i => i.report_id), ['r3']);
    assert.equal((await service.listCaja('all')).items.length, 3);
  });

  it('lo que completa el asesor sale en Observados después de los reportes; lo del coordinador no', async () => {
    const issue = (n: number) => ({ reason: 'Sin venta', sale_id: null, opportunity_id: `o${n}`, code: null, advisor: 'a@mali.pe',
      person: n ? 'Ana Pérez' : 'Luis Soto', document_id: null, amount: null, date: new Date('2026-12-12T10:00:00Z'), with_advisor: true });
    const service = new EducacionPaymentFlowService({
      $queryRaw: async () => [{ ...issue(99), with_advisor: false }, ...Array.from({ length: 30 }, (_, n) => issue(n))],
      educacionPaymentReport: { groupBy: async () => [{ status: 'observed', _count: { _all: 20 } }], findMany: async () => [] },
    } as never);
    const first = await service.listCaja('observed');
    const second = await service.listCaja('observed', { page: 2 });
    assert.deepEqual(first.counts, { pending: 0, confirmed: 0, observed: 50, all: 50 });
    assert.deepEqual([...first.issues, ...second.issues].map(i => i.opportunity_id), Array.from({ length: 30 }, (_, n) => `o${n}`));
    assert.equal(first.issues.length, 5); // 20 reportes + 5 = una página
    assert.deepEqual((await service.listCaja('pending')).issues, []);
    assert.equal((await service.listCaja('observed', { q: 'soto luis' })).counts.observed, 21);
    assert.equal((await service.listCaja('observed', { from: '2026-12-13' })).counts.observed, 20);
  });
});
