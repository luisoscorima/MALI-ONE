import {
  BadRequestException, Injectable, NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import { normalizeEducacionStage } from './educacion-stages';
import {
  classifyTreasurySettlementStatus,
  type TreasurySettlementKind,
} from './treasury-settlement.util';

type LookupHit = {
  provider: 'niubiz' | 'paycash' | 'mercadopago';
  providerPaymentId: string;
  transactionCode: string;
  amount: number;
  currency: string;
  status: string;
  settlementKind: TreasurySettlementKind;
  customerName: string | null;
  customerEmail: string | null;
  transactedAt: string | null;
};

/** Identificador visual: venta↔Treasury (asesor / Caja). */
export type EducationPaymentLink = {
  saleId: string;
  waCycleId: number | null;
  opportunityId: string | null;
  /** reportado = código asociado; resto = estado Caja. */
  status: 'reportado' | 'parcial' | 'pagado' | 'revertido';
  code: string | null;
};

function toPaymentLink(sale: {
  id: string;
  waCycleId: number | null;
  opportunityId?: string | null;
  paymentStatus: string;
  reportedTxnCode: string | null;
  applications?: Array<{ transactionCode: string; reversedAt: Date | null }>;
}): EducationPaymentLink | null {
  const activeApp = sale.applications?.find((a) => !a.reversedAt);
  const code = activeApp?.transactionCode ?? sale.reportedTxnCode ?? null;
  const hasLink = Boolean(code) || (sale.applications?.length ?? 0) > 0;
  if (!hasLink) return null;
  const raw = sale.paymentStatus?.trim().toLowerCase() ?? '';
  const status: EducationPaymentLink['status'] =
    raw === 'parcial' || raw === 'pagado' || raw === 'revertido'
      ? raw
      : 'reportado';
  return {
    saleId: sale.id,
    waCycleId: sale.waCycleId,
    opportunityId: sale.opportunityId ?? null,
    status,
    code,
  };
}

@Injectable()
export class EducacionSaleService {
  constructor(private readonly prisma: PrismaService) {}

  getByCycle(waCycleId: number) {
    return this.prisma.educacionSale.findFirst({
      where: { waCycleId },
      include: { items: true, applications: { orderBy: { createdAt: 'desc' } } },
    });
  }

  getByOpportunity(opportunityId: string) {
    return this.prisma.educacionSale.findFirst({
      where: { opportunityId },
      include: { items: true, applications: { orderBy: { createdAt: 'desc' } } },
    });
  }

  paymentLinkOf(
    sale: {
      id: string;
      waCycleId: number | null;
      opportunityId?: string | null;
      paymentStatus: string;
      reportedTxnCode: string | null;
      applications?: Array<{ transactionCode: string; reversedAt: Date | null }>;
    } | null | undefined,
  ): EducationPaymentLink | null {
    if (!sale) return null;
    return toPaymentLink(sale);
  }

  async linksByCycleIds(cycleIds: number[]): Promise<Map<number, EducationPaymentLink>> {
    const ids = [...new Set(cycleIds.filter((id) => Number.isInteger(id) && id > 0))];
    const map = new Map<number, EducationPaymentLink>();
    if (!ids.length) return map;
    const sales = await this.prisma.educacionSale.findMany({
      where: { waCycleId: { in: ids } },
      select: {
        id: true,
        waCycleId: true,
        opportunityId: true,
        paymentStatus: true,
        reportedTxnCode: true,
        applications: {
          select: { transactionCode: true, reversedAt: true },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    for (const sale of sales) {
      const link = toPaymentLink(sale);
      if (link && sale.waCycleId != null) map.set(sale.waCycleId, link);
    }
    return map;
  }

  async linksByTransactionCodes(
    codes: string[],
  ): Promise<Map<string, EducationPaymentLink>> {
    const normalized = [
      ...new Set(
        codes.map((c) => String(c ?? '').trim()).filter((c) => c.length >= 4),
      ),
    ];
    const map = new Map<string, EducationPaymentLink>();
    if (!normalized.length) return map;
    const sales = await this.prisma.educacionSale.findMany({
      where: {
        OR: [
          { reportedTxnCode: { in: normalized } },
          {
            applications: {
              some: { transactionCode: { in: normalized }, reversedAt: null },
            },
          },
        ],
      },
      select: {
        id: true,
        waCycleId: true,
        opportunityId: true,
        paymentStatus: true,
        reportedTxnCode: true,
        applications: {
          select: { transactionCode: true, reversedAt: true },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    for (const sale of sales) {
      const link = toPaymentLink(sale);
      if (!link) continue;
      if (sale.reportedTxnCode) map.set(sale.reportedTxnCode, link);
      for (const app of sale.applications) {
        if (!app.reversedAt) map.set(app.transactionCode, link);
      }
    }
    return map;
  }

  /** Lookup asesor-safe: prefijo/parcial; no lista Treasury completa. */
  async lookupTransaction(
    code: string,
    provider?: 'niubiz' | 'paycash' | 'mercadopago' | 'all',
  ): Promise<{ hits: LookupHit[] }> {
    const q = String(code ?? '').trim();
    if (q.length < 4) throw new BadRequestException('Código demasiado corto');
    const scope = provider && provider !== 'all' ? provider : 'all';

    const [niubiz, paycash, mp] = await Promise.all([
      scope === 'all' || scope === 'niubiz'
        ? this.prisma.treasuryPayment.findMany({
            where: {
              OR: [
                { transactionCode: { startsWith: q, mode: 'insensitive' } },
                { orderNumber: { startsWith: q, mode: 'insensitive' } },
                { transactionCode: { contains: q, mode: 'insensitive' } },
                { orderNumber: { contains: q, mode: 'insensitive' } },
              ],
            },
            take: 15,
            orderBy: { transactedAt: 'desc' },
          })
        : Promise.resolve([]),
      scope === 'all' || scope === 'paycash'
        ? this.prisma.niubizPayCashPayment.findMany({
            where: {
              OR: [
                { cip: { startsWith: q, mode: 'insensitive' } },
                { cip: { contains: q, mode: 'insensitive' } },
              ],
            },
            take: 15,
            orderBy: { paidAt: 'desc' },
          })
        : Promise.resolve([]),
      scope === 'all' || scope === 'mercadopago'
        ? this.prisma.mercadoPagoPayment.findMany({
            where: {
              OR: [
                { paymentId: { startsWith: q } },
                { paymentId: { contains: q } },
                { externalReference: { startsWith: q, mode: 'insensitive' } },
                { externalReference: { contains: q, mode: 'insensitive' } },
              ],
            },
            take: 15,
            orderBy: { createdAtMp: 'desc' },
          })
        : Promise.resolve([]),
    ]);

    const hits: LookupHit[] = [
      ...niubiz.map((p) => ({
        provider: 'niubiz' as const,
        providerPaymentId: p.id,
        transactionCode: p.transactionCode,
        amount: Number(p.amount),
        currency: String(p.currency),
        status: p.status,
        settlementKind: classifyTreasurySettlementStatus(p.status),
        customerName: p.customerName,
        customerEmail: p.customerEmail,
        transactedAt: p.transactedAt?.toISOString() ?? null,
      })),
      ...paycash.map((p) => ({
        provider: 'paycash' as const,
        providerPaymentId: p.id,
        transactionCode: p.cip,
        amount: Number(p.amount),
        currency: String(p.currency),
        status: p.status,
        settlementKind: classifyTreasurySettlementStatus(p.status),
        customerName: null,
        customerEmail: p.customerEmail,
        transactedAt: (p.paidAt ?? p.purchasedAt)?.toISOString() ?? null,
      })),
      ...mp.map((p) => ({
        provider: 'mercadopago' as const,
        providerPaymentId: p.id,
        transactionCode: p.externalReference || p.paymentId,
        amount: Number(p.grossAmount),
        currency: String(p.currency || 'PEN'),
        status: p.status,
        settlementKind: classifyTreasurySettlementStatus(p.status),
        customerName: p.payerName,
        customerEmail: p.payerEmail,
        transactedAt: p.createdAtMp?.toISOString() ?? null,
      })),
    ];
    return { hits };
  }

  /**
   * Caja anula una validación: el reporte vuelve a «Por boletear» y, si la venta se queda sin pagos validados,
   * deja de estar ganada y el ciclo se reabre en Pago reportado.
   */
  async reverseApplication(applicationId: string, input: {
    actorEmail: string;
    reason?: string;
  }) {
    return this.prisma.$transaction(async (tx) => {
      // Mismo bloqueo que la validación: dos anulaciones o una validación a la vez se ordenan por venta.
      await tx.$queryRaw`SELECT id FROM "EducacionSale" WHERE id = (
        SELECT "saleId" FROM "EducacionPaymentApplication" WHERE id = ${applicationId}) FOR UPDATE`;
      const app = await tx.educacionPaymentApplication.findUnique({
        where: { id: applicationId },
        include: { sale: { include: { applications: { where: { reversedAt: null } } } } },
      });
      if (!app) throw new NotFoundException('Aplicación no encontrada');
      if (app.reversedAt) throw new BadRequestException('Ya estaba revertida');
      await tx.educacionPaymentApplication.update({
        where: { id: applicationId },
        data: {
          reversedAt: new Date(),
          reversedByEmail: input.actorEmail,
          reverseReason: input.reason?.trim() || null,
        },
      });
      const remaining = app.sale.applications
        .filter((row) => row.id !== applicationId)
        .reduce((sum, row) => sum + Number(row.amountApplied), 0);
      const agreed = Number(app.sale.amountAgreed);
      const paymentStatus = remaining <= 0.009
        ? 'sin_verificar'
        : remaining >= agreed - 0.009
          ? 'pagado'
          : 'parcial';
      const without = remaining <= 0.009;
      const restored = await tx.educacionPaymentReport.updateMany({
        where: { applicationId, status: 'confirmed' },
        data: { status: 'pending', applicationId: null, confirmedAt: null },
      });
      await tx.educacionPaymentAllocation.updateMany({
        where: { saleId: app.saleId, confirmedByCaja: true, pool: { OR: [
          { transactionCode: app.transactionCode }, { provider: app.provider, providerPaymentId: app.providerPaymentId },
        ] } },
        data: { confirmedByCaja: false, confirmedAt: null, confirmedByEmail: null },
      });
      const opp = app.sale.opportunityId
        ? await tx.educacionOpportunity.findUnique({ where: { id: app.sale.opportunityId } }) : null;
      if (opp) {
        const reopens = without && opp.closeReason === 'venta_exitosa';
        await tx.educacionOpportunity.update({
          where: { id: opp.id },
          data: {
            ...(restored.count ? { paymentReviewPending: true, inactivitySide: 'caja' } : {}),
            ...(reopens ? {
              stageSlug: 'pago_reportado', closedAt: null, closeReason: null,
              nextActionOwnerEmail: opp.nextActionOwnerEmail ?? opp.advisorEmail,
              stageChangeActor: input.actorEmail, stageChangeSource: 'mali_one', stageChangeNote: 'Caja anuló la validación del pago',
            } : {}),
            activities: { create: {
              waCycleId: opp.waCycleId, channel: 'observation', result: 'observation', occurredAt: new Date(),
              actorEmail: input.actorEmail, externalSystem: 'mali_one',
              notes: `Caja anuló la validación del comprobante ${app.receiptNumber ?? app.transactionCode}${input.reason?.trim() ? `: ${input.reason.trim()}` : ''}`,
              payload: { stage: reopens ? 'pago_reportado' : normalizeEducacionStage(opp.stageSlug), from: 'caja', application_id: applicationId },
            } },
          },
        });
      }
      return tx.educacionSale.update({
        where: { id: app.saleId },
        data: { paymentStatus, ...(without ? { status: 'open', billingStatus: 'pending' } : {}) },
        include: { items: true, applications: { orderBy: { createdAt: 'desc' } } },
      });
    });
  }
}
