import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';
import { describe, it } from 'node:test';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { EducacionPaymentFlowService } from './educacion-payment-flow.service';

type SaleRow = {
  id: string;
  opportunityId: string | null;
  waCycleId?: number | null;
  amountAgreed: number;
  currency: string;
  distributionPending: boolean;
  reportedTxnCode?: string | null;
  reportedMethod?: string | null;
  status?: string;
  applications: Array<{
    provider: string;
    providerPaymentId: string;
    amountApplied: number;
    reversedAt: Date | null;
  }>;
  allocations: unknown[];
  paymentReports?: Array<{
    id: string; status: string; amount?: number;
    reportedTxnCode?: string | null; reportedMethod?: string | null;
  }>;
};

type OppRow = {
  id: string;
  closedAt: Date | null;
  closeReason?: string | null;
  advisorEmail: string | null;
  missingContactFields: unknown;
  missingBeneficiaryFields: unknown;
  stageSlug?: string;
  waCycleId?: number | null;
  waContactId?: number | null;
  interestCourse?: string | null;
  person?: Record<string, string | null>;
  beneficiary?: Record<string, string | null> | null;
};

const fullPerson = { id: 'p-1', name: 'Ana', lastName: 'Pérez', documentId: '72921560', phone: '+51999999999', email: 'ana@mail.pe', documentType: 'dni', gender: 'femenino' };

function makeService(opts: {
  sale: SaleRow | null;
  treasury?: { amount: number; currency: string; status: string; transactionCode: string } | null;
  depositApplied?: number;
  opp?: OppRow | null;
}) {
  const apps: Array<{ data: Record<string, unknown> }> = [];
  const saleUpdates: Array<{ data: Record<string, unknown> }> = [];
  const itemUpdates: Array<{ data: Record<string, unknown> }> = [];
  /** Ítems de la venta: nace con uno sin curso (el del reporte). */
  const saleItems: Array<Record<string, unknown> & { id: string }> = [{ id: 'it-1', catalogRef: null, schedule: null }];
  const personUpdates: Array<{ data: Record<string, unknown> }> = [];
  const saleCreates: Array<{ data: Record<string, unknown> }> = [];
  const oppUpdates: Array<{ data: Record<string, unknown> }> = [];
  const waQueued: unknown[] = [];
  const depositSum = opts.depositApplied ?? 0;

  const withReports = (sale: SaleRow | null) => sale && {
    ...sale,
    paymentReports: sale.paymentReports ?? [{
      id: 'rpt-1', opportunityId: sale.opportunityId, status: 'pending', amount: sale.amountAgreed,
      reportedTxnCode: sale.reportedTxnCode ?? null, reportedMethod: sale.reportedMethod ?? null,
    }],
  };
  const tx = {
    $queryRaw: async () => [],
    $executeRaw: async () => 1,
    educacionWaStageSync: { upsert: async () => { waQueued.push(1); } },
    educacionPaymentPool: { count: async () => 0, update: async () => ({}) },
    // count: 1 = otro alumno del reparto ya validado, que fija la operación.
    educacionPaymentAllocation: { count: async () => 1, update: async () => ({}) },
    educacionPaymentReport: {
      create: async (q: { data: Record<string, unknown> }) => ({ id: 'rpt-new', ...q.data }),
      update: async () => ({}),
      count: async () => 0,
      findFirst: async () => null,
    },
    educacionSale: {
      findUnique: async () => withReports(opts.sale),
      findFirst: async () => withReports(opts.sale),
      create: async (q: { data: Record<string, unknown> }) => {
        saleCreates.push(q);
        return { id: 'sale-new', ...q.data };
      },
      update: async (q: { data: Record<string, unknown> }) => {
        saleUpdates.push(q);
        return { ...opts.sale, ...q.data, items: [], applications: opts.sale?.applications ?? [] };
      },
    },
    educacionSaleItem: {
      updateMany: async (q: { data: Record<string, unknown> }) => { itemUpdates.push(q); return { count: 1 }; },
      create: async (q: { data: Record<string, unknown> }) => { saleItems.push({ id: `it-${saleItems.length + 1}`, ...q.data }); return q; },
      count: async () => saleItems.length,
      findMany: async () => saleItems.map(row => ({ ...row })),
      update: async (q: { where: { id: string }; data: Record<string, unknown> }) => {
        Object.assign(saleItems.find(row => row.id === q.where.id)!, q.data);
        return q;
      },
    },
    educacionPaymentApplication: {
      aggregate: async () => ({ _sum: { amountApplied: depositSum } }),
      findFirst: async ({ where }: { where: { receiptNumber: string } }) => where.receiptNumber === 'B001-USADO' ? { id: 'otra' } : null,
      create: async (q: { data: Record<string, unknown> }) => {
        apps.push(q);
        return { id: 'app-1', ...q.data };
      },
    },
    educacionOpportunity: {
      findUnique: async () => (opts.opp ? { person: fullPerson, beneficiary: null, ...opts.opp } : null),
      update: async (q: { data: Record<string, unknown> }) => {
        oppUpdates.push(q);
        return q;
      },
    },
  };

  const prisma = {
    ...tx,
    treasuryPayment: {
      findUnique: async () => (opts.treasury === undefined
        ? { amount: 500, currency: 'PEN', status: 'Liquidada', transactionCode: 'TX-1', transactedAt: new Date('2026-11-18T15:26:00Z') }
        : opts.treasury),
    },
    niubizPayCashPayment: { findUnique: async () => null },
    mercadoPagoPayment: { findUnique: async () => null },
    educacionCatalogPrograma: { findUnique: async (q: { where: { id: string } }) => (
      q.where.id === 'pg-1' ? { nombre: 'Gestión Cultural' } : q.where.id === 'pg-2' ? { nombre: 'Museografía' } : null) },
    educacionCatalogCurso: { findUnique: async () => null },
    educacionPerson: { findMany: async () => [], update: async (q: { data: Record<string, unknown> }) => { personUpdates.push(q); return q; } },
    $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  };

  return {
    service: new EducacionPaymentFlowService(prisma as never),
    apps,
    saleUpdates,
    saleCreates,
    oppUpdates,
    itemUpdates,
    personUpdates,
    saleItems,
    waQueued,
  };
}

const baseSale: SaleRow = {
  id: 'sale-1',
  opportunityId: 'opp-1',
  amountAgreed: 300,
  currency: 'PEN',
  distributionPending: false,
  applications: [],
  allocations: [],
};

const baseOpp: OppRow = {
  id: 'opp-1',
  closedAt: null,
  advisorEmail: 'asesor@mali.pe',
  missingContactFields: [],
  missingBeneficiaryFields: [],
};

const confirm = (service: EducacionPaymentFlowService, extra: Partial<Parameters<EducacionPaymentFlowService['confirmByCaja']>[0]> = {}) =>
  service.confirmByCaja({
    saleId: 'sale-1',
    provider: 'niubiz',
    providerPaymentId: 'pay-1',
    amountApplied: 100,
    receiptNumber: 'b001-123',
    item: { catalogRef: 'programa:pg-1', version: '58', modality: 'presencial' },
    actorEmail: 'caja@mali.pe',
    ...extra,
  });

describe('confirmByCaja · Treasury y Venta exitosa', () => {
  it('Caja respeta el importe y la operación del reparto familiar', async () => {
    const pool = { status: 'family', transactionCode: 'TX-1', amountTotal: new Prisma.Decimal(500), provider: 'niubiz', providerPaymentId: 'pay-1' };
    const sale = { ...baseSale, reportedTxnCode: 'TX-1', allocations: [{ amount: new Prisma.Decimal(100), pool }] };
    const { service, apps } = makeService({ sale, opp: baseOpp });
    await assert.rejects(confirm(service, { amountApplied: 101 }), /reparto familiar/);
    await assert.rejects(confirm(service, { providerPaymentId: 'otra' }), /reparto familiar/);
    assert.equal(apps.length, 0);
    await confirm(service);
    assert.equal(apps.length, 1);
  });

  it('rechaza una operación distinta de la reportada y un comprobante ya usado', async () => {
    const { service, apps } = makeService({ sale: { ...baseSale, reportedTxnCode: 'TX-2' }, opp: baseOpp });
    await assert.rejects(confirm(service), /no es la reportada/);
    const used = makeService({ sale: { ...baseSale, reportedTxnCode: 'tx-1' }, opp: baseOpp });
    await assert.rejects(confirm(used.service, { receiptNumber: 'b001-usado' }), /ya está registrado/);
    assert.equal(apps.length + used.apps.length, 0);
    await confirm(used.service);
    assert.equal(used.apps.length, 1);
  });

  it('rechaza depósito inexistente', async () => {
    const { service } = makeService({ sale: { ...baseSale }, treasury: null, opp: baseOpp });
    await assert.rejects(() => confirm(service), (err: unknown) => err instanceof NotFoundException);
  });

  it('rechaza estado Treasury inválido', async () => {
    const { service } = makeService({
      sale: { ...baseSale },
      treasury: { amount: 500, currency: 'PEN', status: 'Anulada', transactionCode: 'TX' },
      opp: baseOpp,
    });
    await assert.rejects(() => confirm(service), (err: unknown) => err instanceof BadRequestException);
  });

  it('rechaza moneda distinta a la de la venta', async () => {
    const { service } = makeService({
      sale: { ...baseSale },
      treasury: { amount: 500, currency: 'USD', status: 'Liquidada', transactionCode: 'TX' },
      opp: baseOpp,
    });
    await assert.rejects(() => confirm(service), (err: unknown) => err instanceof BadRequestException
      && String((err as Error).message).includes('moneda'));
  });

  it('rechaza remanente insuficiente del depósito', async () => {
    const { service } = makeService({
      sale: { ...baseSale },
      treasury: { amount: 100, currency: 'PEN', status: 'Liquidada', transactionCode: 'TX' },
      depositApplied: 80,
      opp: baseOpp,
    });
    await assert.rejects(() => confirm(service, { amountApplied: 50 }), (err: unknown) => err instanceof BadRequestException
      && String((err as Error).message).includes('remanente'));
  });

  it('el primer abono validado cierra como Venta exitosa y deja saldo', async () => {
    const { service, saleUpdates, oppUpdates } = makeService({ sale: { ...baseSale, applications: [] }, opp: { ...baseOpp } });
    const result = await confirm(service, { amountApplied: 100 });
    assert.equal(result.closed_as_venta_exitosa, true);
    assert.equal(result.payment_status, 'parcial');
    assert.equal(saleUpdates[0].data.status, 'won');
    assert.equal(oppUpdates[0].data.stageSlug, 'venta_exitosa');
    assert.equal(oppUpdates[0].data.paymentReviewPending, false);
  });

  it('una cuota posterior no vuelve a cerrar y baja de la lista de Caja', async () => {
    const sale: SaleRow = {
      ...baseSale,
      amountAgreed: 1000,
      status: 'won',
      applications: [{ provider: 'niubiz', providerPaymentId: 'pay-0', amountApplied: 400, reversedAt: null }],
    };
    const { service, oppUpdates } = makeService({
      sale,
      opp: { ...baseOpp, closedAt: new Date('2026-01-01'), stageSlug: 'venta_exitosa', closeReason: 'venta_exitosa' },
    });
    const result = await confirm(service, { amountApplied: 300 });
    assert.equal(result.closed_as_venta_exitosa, false);
    assert.equal(result.payment_status, 'parcial');
    assert.equal(oppUpdates[0].data.stageSlug, undefined);
    assert.equal(oppUpdates[0].data.paymentReviewPending, false);
  });

  it('no valida una venta sin reporte pendiente ni inventa una aplicación', async () => {
    const { service, apps } = makeService({ sale: { ...baseSale, paymentReports: [] }, opp: baseOpp });
    await assert.rejects(confirm(service), /pendiente de Caja/);
    assert.equal(apps.length, 0);
  });

  it('sin operación de Treasury: Caja valida el importe reportado', async () => {
    const { service, apps } = makeService({
      sale: { ...baseSale, reportedTxnCode: null, reportedMethod: 'efectivo' },
      treasury: null,
      opp: { ...baseOpp },
    });
    const result = await confirm(service, {
      provider: 'sin_operacion', providerPaymentId: undefined, amountApplied: 300, paidAt: new Date('2026-11-24'),
    });
    assert.equal(result.closed_as_venta_exitosa, true);
    assert.equal(result.payment_status, 'pagado');
    assert.equal(apps[0].data.transactionCode, 'SIN-OPERACION');
    assert.match(String(apps[0].data.providerPaymentId), /^sin_operacion:/);
    assert.equal(apps[0].data.method, 'efectivo');
  });

  it('guarda comprobante, fecha de pago y lo vendido; la venta queda boleteada', async () => {
    const { service, apps, itemUpdates, saleUpdates } = makeService({ sale: { ...baseSale }, opp: { ...baseOpp } });
    await confirm(service);
    assert.equal(apps[0].data.receiptNumber, 'B001-123');
    assert.deepEqual(apps[0].data.paidAt, new Date('2026-11-18T15:26:00Z'));
    assert.equal(itemUpdates[0].data.label, 'Gestión Cultural');
    assert.equal(itemUpdates[0].data.version, '58');
    assert.equal(saleUpdates[0].data.billingStatus, 'boleteado');
  });

  it('carrito: un ítem de venta por curso y el importe repartido', async () => {
    const { service, saleItems } = makeService({ sale: { ...baseSale }, opp: { ...baseOpp } });
    await confirm(service, { extraItems: [{ catalogRef: 'programa:pg-2', version: '3', modality: 'virtual' }] });
    assert.deepEqual(saleItems.map(row => row.label), ['Gestión Cultural', 'Museografía']);
    const total = saleItems.reduce((sum, row) => sum + Number(row.amount), 0);
    assert.equal(total.toFixed(2), Number(baseSale.amountAgreed).toFixed(2));
    // Un pago posterior de un solo curso no borra el otro curso de la venta.
    await confirm(service, { reportId: undefined });
    assert.equal(saleItems.length, 2);
  });

  it('sin comprobante o sin programa del catálogo no valida', async () => {
    const { service } = makeService({ sale: { ...baseSale }, opp: { ...baseOpp } });
    await assert.rejects(() => confirm(service, { receiptNumber: ' ' }), /comprobante/);
    await assert.rejects(() => confirm(service, { item: { catalogRef: 'programa:otro' } }), /catálogo/);
  });

  it('con datos del participante incompletos no valida', async () => {
    const { service } = makeService({
      sale: { ...baseSale },
      opp: { ...baseOpp, person: { ...fullPerson, documentId: null } },
    });
    await assert.rejects(() => confirm(service), /documento/);
  });

  it('«sin operación» solo para pagos reportados sin Treasury', async () => {
    const { service } = makeService({ sale: { ...baseSale, reportedTxnCode: 'TX-9' }, treasury: null, opp: { ...baseOpp } });
    await assert.rejects(
      () => confirm(service, { provider: 'sin_operacion', providerPaymentId: undefined, paidAt: new Date() }),
      /reportó con código/,
    );
  });
});

describe('reportPayment · un solo camino', () => {
  const opp: OppRow = {
    ...baseOpp,
    waCycleId: 77,
    stageSlug: 'promesa_de_compra',
    person: fullPerson,
    beneficiary: null,
  };
  const report = (service: EducacionPaymentFlowService, extra: Partial<Parameters<EducacionPaymentFlowService['reportPayment']>[0]> = {}) =>
    service.reportPayment({
      opportunityId: 'opp-1', amountAgreed: 500, transactionCode: 'TX-1', actorEmail: 'asesor@mali.pe', ...extra,
    });

  it('completa el documento del hijo y el correo del contacto sin sobrescribir el resto ni reportar el pago', async () => {
    const writes: unknown[] = [];
    const opp = {
      person: { ...fullPerson, email: null },
      beneficiary: { ...fullPerson, id: 'hijo', name: 'Luis', documentId: null, email: null, phone: null, documentType: null, gender: null },
    };
    const tx = {
      educacionOpportunity: { findFirst: async () => ({ id: 'opp-77' }), findUnique: async () => opp },
      educacionPerson: { findFirst: async () => null, update: async (data: unknown) => writes.push(data) },
    };
    const service = new EducacionPaymentFlowService({ $transaction: (fn: Function) => fn(tx) } as never);
    const input = { waCycleId: 77, participantId: 'hijo', name: 'Otro', documentId: 'ce123456', email: 'ANA@mail.pe', documentType: 'ce', gender: 'masculino' };
    await assert.rejects(service.completePaymentData({ ...input, participantId: 'otro' }), /participante cambió/);
    await assert.rejects(service.completePaymentData({ ...input, documentId: '123' }), /documento/);
    await assert.rejects(service.completePaymentData({ ...input, gender: undefined }), /género/);
    await assert.rejects(service.completePaymentData({ ...input, documentType: 'dni' }), /DNI tiene 8/);
    assert.equal(writes.length, 0);
    await service.completePaymentData(input);
    assert.deepEqual(writes, [
      { where: { id: 'hijo' }, data: { documentId: 'CE123456', documentType: 'ce', gender: 'masculino' } },
      { where: { id: 'p-1' }, data: { email: 'ana@mail.pe' } },
    ]);
  });

  it('no atribuye un pago a otro participante si se cambia la ficha', async () => {
    const { service } = makeService({ sale: null, opp });
    await assert.rejects(report(service, { participantId: 'hijo' }), /participante cambió/);
  });

  it('avisa a mali-whatsapp solo si el cliente es el alumno', async () => {
    const own = makeService({ sale: null, opp });
    await report(own.service);
    assert.equal(own.waQueued.length, 1);
    const child = makeService({ sale: null, opp: { ...opp, beneficiary: { ...fullPerson, id: 'hijo' } } });
    await report(child.service);
    assert.equal(child.waQueued.length, 0);
  });

  it('exige el importe acordado', async () => {
    const { service } = makeService({ sale: null, opp });
    await assert.rejects(() => report(service, { amountAgreed: 0 }), (err: unknown) => err instanceof BadRequestException);
  });

  it('sin código exige N° de operación también en medios sin Treasury', async () => {
    const { service } = makeService({ sale: null, opp });
    await assert.rejects(() => report(service, { transactionCode: null }), (err: unknown) => err instanceof BadRequestException);
    await assert.rejects(() => report(service, { transactionCode: null, withoutTreasury: { method: 'efectivo' } }), /N° de operación/);
    const ok = await report(service, { transactionCode: 'OP-1234', withoutTreasury: { method: 'yape' } });
    assert.equal(ok.without_treasury, true);
    assert.ok(ok.report_id);
  });

  it('un segundo reporte no reemplaza el pendiente anterior', async () => {
    const sale: SaleRow = {
      ...baseSale,
      reportedTxnCode: 'TX-OLD',
      paymentReports: [{ id: 'rpt-old', status: 'pending', amount: 200, reportedTxnCode: 'TX-OLD' }],
    };
    const { service, saleUpdates } = makeService({ sale, opp });
    const ok = await report(service, { transactionCode: 'TX-NEW', amountAgreed: 150 });
    assert.equal(ok.reported_txn_code, 'TX-NEW');
    assert.equal(ok.report_id, 'rpt-new');
    // Precio acumula pendiente anterior + nuevo.
    assert.equal(Number(saleUpdates[0].data.amountAgreed), 350);
  });

  it('exige URL http(s) del comprobante y acepta una absoluta', async () => {
    const { service } = makeService({ sale: null, opp });
    await assert.rejects(
      () => report(service, { proofUrl: '/media/voucher.jpg' }),
      /http\(s\)/,
    );
    const ok = await report(service, { proofUrl: 'https://wa.example/media/voucher.jpg' });
    assert.ok(ok.report_id);
  });

  it('bloquea el reporte si faltan datos del participante', async () => {
    const { service } = makeService({ sale: null, opp: { ...opp, beneficiary: { ...fullPerson, documentId: null, email: null } } });
    await assert.rejects(() => report(service), (err: unknown) => err instanceof BadRequestException
      && JSON.stringify((err as BadRequestException).getResponse()).includes('missing_fields'));
  });

  it('reusa la venta creada desde mali-whatsapp y la enlaza al ciclo de ONE', async () => {
    const waSale: SaleRow = { ...baseSale, opportunityId: null, waCycleId: 77 };
    const { service, saleCreates, saleUpdates, oppUpdates } = makeService({ sale: waSale, opp });
    await report(service);
    assert.equal(saleCreates.length, 0);
    assert.equal(saleUpdates[0].data.opportunityId, 'opp-1');
    assert.equal(oppUpdates[0].data.stageSlug, 'pago_reportado');
    assert.equal(oppUpdates[0].data.paymentReviewPending, true);
  });

  it('acumula el nuevo reporte sobre lo ya validado (no baja el precio)', async () => {
    const paid: SaleRow = {
      ...baseSale,
      amountAgreed: 500,
      applications: [{ provider: 'niubiz', providerPaymentId: 'pay-0', amountApplied: 400, reversedAt: null }],
      paymentReports: [],
    };
    const { service, saleUpdates } = makeService({ sale: paid, opp });
    await report(service, { amountAgreed: 150, transactionCode: 'TX-2' });
    assert.equal(Number(saleUpdates[0].data.amountAgreed), 550);
  });

  it('rechaza un ciclo cerrado sin venta', async () => {
    const { service } = makeService({ sale: null, opp: { ...opp, closedAt: new Date(), closeReason: 'no_interesado' } });
    await assert.rejects(() => report(service), (err: unknown) => err instanceof ConflictException);
  });
});
