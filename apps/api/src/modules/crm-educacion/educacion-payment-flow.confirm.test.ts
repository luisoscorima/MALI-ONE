import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { EducacionPaymentFlowService } from './educacion-payment-flow.service';

type SaleRow = {
  id: string;
  opportunityId: string | null;
  amountAgreed: number;
  currency: string;
  distributionPending: boolean;
  status?: string;
  applications: Array<{
    provider: string;
    providerPaymentId: string;
    amountApplied: number;
    reversedAt: Date | null;
  }>;
  allocations: unknown[];
};

function makeService(opts: {
  sale: SaleRow;
  treasury?: { amount: number; currency: string; status: string; transactionCode: string } | null;
  depositApplied?: number;
  opp?: {
    id: string;
    closedAt: Date | null;
    paymentModality: string | null;
    firstInstallmentAmount: number | null;
    advisorEmail: string | null;
    missingContactFields: unknown;
    missingBeneficiaryFields: unknown;
    stageSlug?: string;
    closeReason?: string | null;
  } | null;
}) {
  const apps: unknown[] = [];
  const saleUpdates: unknown[] = [];
  const oppUpdates: unknown[] = [];
  let depositSum = opts.depositApplied ?? 0;

  const tx = {
    $queryRaw: async () => [],
    educacionSale: {
      findUnique: async () => opts.sale,
      update: async (q: { data: Record<string, unknown> }) => {
        saleUpdates.push(q);
        return {
          ...opts.sale,
          ...q.data,
          items: [],
          applications: opts.sale.applications,
        };
      },
    },
    educacionPaymentApplication: {
      aggregate: async () => ({ _sum: { amountApplied: depositSum } }),
      create: async (q: { data: { amountApplied: { toString(): string } | number } }) => {
        apps.push(q);
        const amt = Number(q.data.amountApplied);
        depositSum += amt;
        opts.sale.applications.push({
          provider: 'niubiz',
          providerPaymentId: 'pay-1',
          amountApplied: amt,
          reversedAt: null,
        });
        return q;
      },
    },
    educacionOpportunity: {
      findUnique: async () => opts.opp ?? null,
      update: async (q: unknown) => {
        oppUpdates.push(q);
        return q;
      },
    },
  };

  const prisma = {
    treasuryPayment: {
      findUnique: async () => (opts.treasury === undefined
        ? {
            amount: 500,
            currency: 'PEN',
            status: 'Liquidada',
            transactionCode: 'TX-1',
          }
        : opts.treasury),
    },
    niubizPayCashPayment: { findUnique: async () => null },
    mercadoPagoPayment: { findUnique: async () => null },
    $transaction: async (
      fn: (t: typeof tx) => Promise<unknown>,
      _opts?: unknown,
    ) => fn(tx),
  };

  return {
    service: new EducacionPaymentFlowService(prisma as never),
    apps,
    saleUpdates,
    oppUpdates,
  };
}

describe('confirmByCaja · Treasury y won', () => {
  const baseSale: SaleRow = {
    id: 'sale-1',
    opportunityId: 'opp-1',
    amountAgreed: 300,
    currency: 'PEN',
    distributionPending: false,
    applications: [],
    allocations: [],
  };

  const baseOpp = {
    id: 'opp-1',
    closedAt: null,
    paymentModality: 'pago_unico' as string | null,
    firstInstallmentAmount: null as number | null,
    advisorEmail: 'asesor@mali.pe',
    missingContactFields: [],
    missingBeneficiaryFields: [],
  };

  it('rechaza depósito inexistente', async () => {
    const { service } = makeService({ sale: { ...baseSale }, treasury: null, opp: baseOpp });
    await assert.rejects(
      () => service.confirmByCaja({
        saleId: 'sale-1',
        provider: 'niubiz',
        providerPaymentId: 'missing',
        transactionCode: 'TX',
        amountApplied: 100,
        actorEmail: 'caja@mali.pe',
      }),
      (err: unknown) => err instanceof NotFoundException,
    );
  });

  it('rechaza estado Treasury inválido', async () => {
    const { service } = makeService({
      sale: { ...baseSale, applications: [] },
      treasury: { amount: 500, currency: 'PEN', status: 'Anulada', transactionCode: 'TX' },
      opp: baseOpp,
    });
    await assert.rejects(
      () => service.confirmByCaja({
        saleId: 'sale-1',
        provider: 'niubiz',
        providerPaymentId: 'pay-1',
        transactionCode: 'TX',
        amountApplied: 100,
        actorEmail: 'caja@mali.pe',
      }),
      (err: unknown) => err instanceof BadRequestException,
    );
  });

  it('rechaza remanente insuficiente del depósito', async () => {
    const { service } = makeService({
      sale: { ...baseSale, applications: [] },
      treasury: { amount: 100, currency: 'PEN', status: 'Liquidada', transactionCode: 'TX' },
      depositApplied: 80,
      opp: baseOpp,
    });
    await assert.rejects(
      () => service.confirmByCaja({
        saleId: 'sale-1',
        provider: 'niubiz',
        providerPaymentId: 'pay-1',
        transactionCode: 'TX',
        amountApplied: 50,
        actorEmail: 'caja@mali.pe',
      }),
      (err: unknown) => err instanceof BadRequestException
        && String((err as Error).message).includes('remanente'),
    );
  });

  it('abono parcial en pago único no marca won ni cierra ciclo', async () => {
    const sale = { ...baseSale, applications: [] as SaleRow['applications'] };
    const { service, saleUpdates, oppUpdates } = makeService({
      sale,
      treasury: { amount: 500, currency: 'PEN', status: 'Liquidada', transactionCode: 'TX' },
      opp: { ...baseOpp },
    });
    const result = await service.confirmByCaja({
      saleId: 'sale-1',
      provider: 'niubiz',
      providerPaymentId: 'pay-1',
      transactionCode: 'TX',
      amountApplied: 100,
      actorEmail: 'caja@mali.pe',
    });
    assert.equal(result.closed_as_venta_exitosa, false);
    assert.equal(result.payment_status, 'parcial');
    assert.equal((saleUpdates[0] as { data: { status: string } }).data.status, 'open');
    assert.ok(oppUpdates.length === 1);
    assert.equal(
      (oppUpdates[0] as { data: { stageSlug?: string } }).data.stageSlug,
      undefined,
    );
  });

  it('total completo en pago único cierra como venta_exitosa', async () => {
    const sale = { ...baseSale, applications: [] as SaleRow['applications'] };
    const { service, saleUpdates } = makeService({
      sale,
      treasury: { amount: 500, currency: 'PEN', status: 'Liquidada', transactionCode: 'TX' },
      opp: { ...baseOpp },
    });
    const result = await service.confirmByCaja({
      saleId: 'sale-1',
      provider: 'niubiz',
      providerPaymentId: 'pay-1',
      transactionCode: 'TX',
      amountApplied: 300,
      actorEmail: 'caja@mali.pe',
    });
    assert.equal(result.closed_as_venta_exitosa, true);
    assert.equal((saleUpdates[0] as { data: { status: string } }).data.status, 'won');
  });

  it('segunda cuota con saldo restante conserva won / venta exitosa', async () => {
    const sale: SaleRow = {
      ...baseSale,
      amountAgreed: 1000,
      status: 'won',
      applications: [{
        provider: 'niubiz',
        providerPaymentId: 'pay-1',
        amountApplied: 400,
        reversedAt: null,
      }],
    };
    const closedOpp = {
      ...baseOpp,
      paymentModality: 'cuotas',
      firstInstallmentAmount: 400,
      closedAt: new Date('2026-01-01'),
      stageSlug: 'venta_exitosa',
      closeReason: 'venta_exitosa',
    };
    const { service, saleUpdates, oppUpdates } = makeService({
      sale,
      treasury: { amount: 500, currency: 'PEN', status: 'Liquidada', transactionCode: 'TX2' },
      opp: closedOpp,
    });

    const result = await service.confirmByCaja({
      saleId: 'sale-1',
      provider: 'niubiz',
      providerPaymentId: 'pay-2',
      transactionCode: 'TX2',
      amountApplied: 300,
      actorEmail: 'caja@mali.pe',
    });
    assert.equal(result.closed_as_venta_exitosa, false);
    assert.equal(result.payment_status, 'parcial');
    assert.equal((saleUpdates[0] as { data: { status: string } }).data.status, 'won');
    assert.equal(
      (oppUpdates[0] as { data: { stageSlug?: string; paymentReviewPending?: boolean } }).data.stageSlug,
      undefined,
    );
    assert.equal(
      (oppUpdates[0] as { data: { paymentReviewPending?: boolean } }).data.paymentReviewPending,
      false,
    );
  });
});
