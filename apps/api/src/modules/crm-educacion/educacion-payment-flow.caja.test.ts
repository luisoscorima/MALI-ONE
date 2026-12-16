import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EducacionPaymentFlowService } from './educacion-payment-flow.service';

const person = {
  id: 'p-1', name: 'Ana', lastName: 'Pérez', phone: '+51999', email: 'ana@mail.pe', documentId: '72921560',
};

describe('listCaja · compatibilidad legacy', () => {
  it('materializa reporte pending si paymentReviewPending no tiene EducacionPaymentReport', async () => {
    const creates: Array<{ data: Record<string, unknown> }> = [];
    const sale = {
      id: 'sale-1',
      opportunityId: 'opp-1',
      amountAgreed: 500,
      reportedTxnCode: 'TX-LEGACY',
      reportedMethod: null,
      notes: null,
      advisorEmail: 'asesor@mali.pe',
      createdAt: new Date('2026-12-01T10:00:00Z'),
      updatedAt: new Date('2026-12-10T10:00:00Z'),
      applications: [],
      items: [{ catalogRef: 'curso:1', label: 'Dibujo', version: null, modality: null, schedule: 'Sáb', sede: 'Barranco' }],
      allocations: [],
      opportunity: {
        id: 'opp-1',
        stageSlug: 'pago_reportado',
        closedAt: null,
        category: 'cursos',
        interestCourse: 'Dibujo',
        interestSede: 'Barranco',
        advisorEmail: 'asesor@mali.pe',
        person,
        beneficiary: null,
      },
    };
    const reports: Array<Record<string, unknown>> = [];
    const prisma = {
      educacionOpportunity: {
        findMany: async () => [{
          id: 'opp-1',
          waCycleId: 77,
          advisorEmail: 'asesor@mali.pe',
          paymentReportedAt: new Date('2026-12-10T10:00:00Z'),
          sales: [sale],
        }],
        findUnique: async () => null,
      },
      educacionPaymentReport: {
        findMany: async (q: { where?: { opportunityId?: { in: string[] }; status?: string } }) => {
          if (q.where?.opportunityId?.in && q.where.status === 'pending') {
            return reports.filter(r => r.status === 'pending').map(r => ({ opportunityId: r.opportunityId }));
          }
          const filtered = q.where?.status ? reports.filter(r => r.status === q.where!.status) : reports;
          return filtered.map(r => ({
            ...r,
            sale: { ...sale, opportunity: sale.opportunity },
          }));
        },
        create: async (q: { data: Record<string, unknown> }) => {
          creates.push(q);
          reports.push({ ...q.data, createdAt: q.data.createdAt ?? new Date() });
          return q.data;
        },
      },
      educacionSale: { findFirst: async () => null, update: async () => ({}) },
      educacionPaymentApplication: { groupBy: async () => [] },
      treasuryPayment: { findMany: async () => [] },
      niubizPayCashPayment: { findMany: async () => [] },
      mercadoPagoPayment: { findMany: async () => [] },
    };

    const service = new EducacionPaymentFlowService(prisma as never);
    const pending = await service.listCaja('pending');
    assert.equal(creates.length, 1);
    assert.equal(creates[0].data.reportedTxnCode, 'TX-LEGACY');
    assert.equal(creates[0].data.status, 'pending');
    assert.equal(pending.items.length, 1);
    assert.equal(pending.items[0].reported_txn_code, 'TX-LEGACY');
    assert.equal(pending.items[0].report_status, 'pending');

    const all = await service.listCaja('all');
    assert.equal(all.items.length, 1);

    const confirmed = await service.listCaja('confirmed');
    assert.equal(confirmed.items.length, 0);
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
      educacionOpportunity: { findMany: async () => [] },
      educacionPaymentReport: {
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
});
