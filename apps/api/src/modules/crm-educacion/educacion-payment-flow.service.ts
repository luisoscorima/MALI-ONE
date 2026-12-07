import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../core/prisma/prisma.service';
import {
  classifyTreasurySettlementStatus,
  settlementAwaitsCaja,
  settlementNeedsConfirmationNote,
} from './treasury-settlement.util';

const CONTACT_REQUIRED = ['name', 'lastName', 'phone'] as const;
const BENEFICIARY_REQUIRED = ['name', 'lastName'] as const;

@Injectable()
export class EducacionPaymentFlowService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Reporta comprobante en el ciclo: guarda código, marca pago reportado,
   * calcula datos faltantes. No cierra como venta (eso lo confirma Caja).
   */
  async reportPayment(input: {
    opportunityId: string;
    transactionCode: string;
    amountAgreed?: number;
    modality?: 'pago_unico' | 'cuotas';
    firstInstallmentAmount?: number;
    actorEmail: string;
    itemLabel?: string;
  }) {
    const code = String(input.transactionCode ?? '').trim();
    if (code.length < 4) throw new BadRequestException('Código demasiado corto');

    const opp = await this.prisma.educacionOpportunity.findUnique({
      where: { id: input.opportunityId },
      include: { person: true, beneficiary: true },
    });
    if (!opp) throw new NotFoundException('Oportunidad no encontrada');

    const missingContact = CONTACT_REQUIRED.filter((f) => !opp.person[f]);
    const beneficiary = opp.beneficiary ?? opp.person;
    const missingBeneficiary = BENEFICIARY_REQUIRED.filter((f) => !beneficiary[f]);

    const amount = input.amountAgreed && input.amountAgreed > 0
      ? input.amountAgreed
      : 0;

    const sale = await this.prisma.$transaction(async (tx) => {
      let existing = await tx.educacionSale.findFirst({
        where: { opportunityId: opp.id },
      });
      if (!existing) {
        existing = await tx.educacionSale.create({
          data: {
            opportunityId: opp.id,
            waCycleId: opp.waCycleId,
            waContactId: opp.waContactId,
            advisorEmail: input.actorEmail,
            amountAgreed: new Prisma.Decimal(amount || 1),
            currency: 'PEN',
            buyerName: [opp.person.name, opp.person.lastName].filter(Boolean).join(' ') || null,
            studentName: [beneficiary.name, beneficiary.lastName].filter(Boolean).join(' ') || null,
            reportedTxnCode: code,
            paymentStatus: 'sin_verificar',
            items: {
              create: [{
                label: input.itemLabel?.trim() || opp.interestCourse || 'Curso',
                amount: new Prisma.Decimal(amount || 1),
              }],
            },
          },
        });
      } else {
        existing = await tx.educacionSale.update({
          where: { id: existing.id },
          data: {
            reportedTxnCode: code,
            ...(amount > 0 ? { amountAgreed: new Prisma.Decimal(amount) } : {}),
            paymentStatus: 'sin_verificar',
          },
        });
      }

      await tx.educacionOpportunity.update({
        where: { id: opp.id },
        data: {
          paymentReportedAt: new Date(),
          paymentReviewPending: true,
          paymentModality: input.modality ?? opp.paymentModality,
          firstInstallmentAmount: input.firstInstallmentAmount != null
            ? new Prisma.Decimal(input.firstInstallmentAmount)
            : opp.firstInstallmentAmount,
          missingContactFields: missingContact as unknown as Prisma.InputJsonValue,
          missingBeneficiaryFields: missingBeneficiary as unknown as Prisma.InputJsonValue,
          inactivitySide: 'caja',
          ...(opp.closedAt ? {} : { stageSlug: 'pago_reportado', stageChangeActor: input.actorEmail }),
        },
      });

      return existing;
    });

    // Intentar match Treasury; si no hay, queda el código para reintento.
    const match = await this.tryAutoLinkTreasury(sale.id, code);

    return {
      sale_id: sale.id,
      reported_txn_code: code,
      payment_review_pending: true,
      missing_contact_fields: missingContact,
      missing_beneficiary_fields: missingBeneficiary,
      treasury_match: match,
      note: missingContact.length || missingBeneficiary.length
        ? 'Pago reportado; completar ficha para facturación (fase posterior)'
        : 'Pago reportado; pendiente confirmación de Caja',
    };
  }

  /** Reintenta vincular códigos reportados cuando Treasury se actualiza. */
  async retryPendingTreasuryLinks(limit = 50) {
    const sales = await this.prisma.educacionSale.findMany({
      where: {
        reportedTxnCode: { not: null },
        paymentStatus: 'sin_verificar',
        applications: { none: { reversedAt: null } },
      },
      take: limit,
      orderBy: { updatedAt: 'asc' },
    });
    const results = [];
    for (const sale of sales) {
      if (!sale.reportedTxnCode) continue;
      results.push(await this.tryAutoLinkTreasury(sale.id, sale.reportedTxnCode));
    }
    return { checked: sales.length, results };
  }

  private async tryAutoLinkTreasury(saleId: string, code: string) {
    const sale = await this.prisma.educacionSale.findUnique({ where: { id: saleId } });
    if (!sale) return { linked: false, reason: 'sale_missing' };

    const hits = await this.lookupExact(code);
    if (!hits.length) return { linked: false, reason: 'not_in_treasury_yet' };

    const amount = Number(sale.amountAgreed);
    const currency = sale.currency || 'PEN';
    const exact = hits.filter(
      (h) =>
        h.transactionCode.toLowerCase() === code.toLowerCase()
        && Math.abs(h.amount - amount) < 0.02
        && h.currency.toUpperCase() === currency.toUpperCase(),
    );
    if (exact.length !== 1) {
      return {
        linked: false,
        reason: exact.length === 0 ? 'no_unequivocal_match' : 'ambiguous_match',
        candidates: hits.length,
      };
    }
    const hit = exact[0];
    const kind = classifyTreasurySettlementStatus(hit.status);
    if (kind === 'negative') {
      return { linked: false, reason: 'negative_status', status: hit.status };
    }

    // Solo deja pendiente de Caja; NO cierra por autorización del proveedor.
    await this.prisma.educacionSale.update({
      where: { id: saleId },
      data: {
        reportedTxnCode: hit.transactionCode,
        billingNote: settlementNeedsConfirmationNote(kind)
          ? `Match Treasury «${hit.status}» — pendiente validación Caja`
          : sale.billingNote,
      },
    });
    return {
      linked: true,
      provider: hit.provider,
      providerPaymentId: hit.providerPaymentId,
      status: hit.status,
      settlementKind: kind,
      awaits_caja: true,
    };
  }

  private async lookupExact(code: string) {
    const q = code.trim();
    const [niubiz, paycash, mp] = await Promise.all([
      this.prisma.treasuryPayment.findMany({
        where: { transactionCode: { equals: q, mode: 'insensitive' } },
        take: 5,
      }),
      this.prisma.niubizPayCashPayment.findMany({
        where: { cip: { equals: q, mode: 'insensitive' } },
        take: 5,
      }),
      this.prisma.mercadoPagoPayment.findMany({
        where: {
          OR: [
            { paymentId: q },
            { externalReference: { equals: q, mode: 'insensitive' } },
          ],
        },
        take: 5,
      }),
    ]);
    return [
      ...niubiz.map((p) => ({
        provider: 'niubiz' as const,
        providerPaymentId: p.id,
        transactionCode: p.transactionCode,
        amount: Number(p.amount),
        currency: String(p.currency),
        status: p.status,
      })),
      ...paycash.map((p) => ({
        provider: 'paycash' as const,
        providerPaymentId: p.id,
        transactionCode: p.cip,
        amount: Number(p.amount),
        currency: String(p.currency),
        status: p.status,
      })),
      ...mp.map((p) => ({
        provider: 'mercadopago' as const,
        providerPaymentId: p.id,
        transactionCode: p.externalReference || p.paymentId,
        amount: Number(p.grossAmount),
        currency: String(p.currency || 'PEN'),
        status: p.status,
      })),
    ];
  }

  /**
   * Registra depósito para varias matrículas.
   * Sin instrucción de reparto → pending_distribution (no asegura vacante).
   */
  async reportSharedDeposit(input: {
    transactionCode: string;
    amountTotal: number;
    currency?: string;
    provider?: string;
    providerPaymentId?: string;
    actorEmail: string;
    allocations?: Array<{ saleId: string; amount: number }>;
  }) {
    const code = input.transactionCode.trim();
    if (!(input.amountTotal > 0)) throw new BadRequestException('amountTotal > 0');

    const allocations = input.allocations ?? [];
    const sum = allocations.reduce((s, a) => s + a.amount, 0);
    if (allocations.length && sum > input.amountTotal + 0.009) {
      throw new BadRequestException('La suma asignada supera el importe recibido');
    }

    return this.prisma.$transaction(async (tx) => {
      const pool = await tx.educacionPaymentPool.upsert({
        where: { transactionCode: code },
        create: {
          id: randomUUID(),
          transactionCode: code,
          provider: input.provider ?? null,
          providerPaymentId: input.providerPaymentId ?? null,
          amountTotal: new Prisma.Decimal(input.amountTotal),
          currency: input.currency ?? 'PEN',
          status: allocations.length ? 'partial' : 'pending_distribution',
          reportedByEmail: input.actorEmail,
        },
        update: {
          amountTotal: new Prisma.Decimal(input.amountTotal),
          status: allocations.length ? 'partial' : 'pending_distribution',
        },
      });

      if (!allocations.length) {
        return {
          pool_id: pool.id,
          status: 'pending_distribution',
          note: 'Depósito pendiente de distribución; no asegura vacante',
        };
      }

      for (const alloc of allocations) {
        await tx.educacionPaymentAllocation.upsert({
          where: { poolId_saleId: { poolId: pool.id, saleId: alloc.saleId } },
          create: {
            id: randomUUID(),
            poolId: pool.id,
            saleId: alloc.saleId,
            amount: new Prisma.Decimal(alloc.amount),
          },
          update: { amount: new Prisma.Decimal(alloc.amount) },
        });
        await tx.educacionSale.update({
          where: { id: alloc.saleId },
          data: {
            reportedTxnCode: code,
            distributionPending: false,
          },
        });
      }

      const status = Math.abs(sum - input.amountTotal) < 0.02
        ? 'allocated'
        : 'partial';
      await tx.educacionPaymentPool.update({
        where: { id: pool.id },
        data: { status },
      });

      return { pool_id: pool.id, status, allocated: sum };
    });
  }

  /**
   * Caja confirma aplicación → venta exitosa si cubre total (pago único)
   * o primera cuota (plan autorizado). Autorización del proveedor sola NO cierra.
   * Valida operación Treasury, estado confirmable y remanente del depósito.
   */
  async confirmByCaja(input: {
    saleId: string;
    provider: 'niubiz' | 'paycash' | 'mercadopago';
    providerPaymentId: string;
    transactionCode: string;
    amountApplied: number;
    currency?: string;
    actorEmail: string;
  }) {
    if (!(input.amountApplied > 0)) {
      throw new BadRequestException('amountApplied debe ser > 0');
    }

    const treasury = await this.loadTreasuryOperation(
      input.provider,
      input.providerPaymentId,
    );
    if (!treasury) {
      throw new NotFoundException('Operación Treasury no encontrada');
    }
    const settlementKind = classifyTreasurySettlementStatus(treasury.status);
    if (!settlementAwaitsCaja(settlementKind) && settlementKind !== 'positive') {
      throw new BadRequestException(
        `Operación Treasury en estado no confirmable («${treasury.status}»)`,
      );
    }
    if (
      input.currency
      && treasury.currency.toUpperCase() !== input.currency.toUpperCase()
    ) {
      throw new BadRequestException('La moneda no coincide con Treasury');
    }

    return this.prisma.$transaction(async (tx) => {
      // Bloqueo de concurrencia: venta + aplicaciones del mismo depósito.
      await tx.$queryRaw`
        SELECT id FROM "EducacionSale" WHERE id = ${input.saleId} FOR UPDATE`;
      await tx.$queryRaw`
        SELECT id FROM "EducacionPaymentApplication"
        WHERE provider = ${input.provider}
          AND "providerPaymentId" = ${input.providerPaymentId}
          AND "reversedAt" IS NULL
        FOR UPDATE`;

      const sale = await tx.educacionSale.findUnique({
        where: { id: input.saleId },
        include: {
          applications: { where: { reversedAt: null } },
          allocations: true,
        },
      });
      if (!sale) throw new NotFoundException('Venta no encontrada');
      if (sale.distributionPending) {
        throw new BadRequestException(
          'Depósito con distribución pendiente; confirma el reparto antes de validar',
        );
      }

      const already = sale.applications.find(
        (a) => a.provider === input.provider && a.providerPaymentId === input.providerPaymentId,
      );
      if (already) {
        throw new BadRequestException('Esta operación ya está aplicada a esta venta');
      }

      const depositApplied = await tx.educacionPaymentApplication.aggregate({
        where: {
          provider: input.provider,
          providerPaymentId: input.providerPaymentId,
          reversedAt: null,
        },
        _sum: { amountApplied: true },
      });
      const depositUsed = Number(depositApplied._sum.amountApplied ?? 0);
      const depositRemaining = Number(treasury.amount) - depositUsed;
      if (input.amountApplied > depositRemaining + 0.009) {
        throw new BadRequestException(
          `El importe supera el remanente del depósito (disponible ${depositRemaining.toFixed(2)})`,
        );
      }

      const applied = sale.applications.reduce(
        (sum, row) => sum + Number(row.amountApplied),
        0,
      );
      const next = applied + input.amountApplied;
      const agreed = Number(sale.amountAgreed);
      if (next > agreed + 0.009) {
        throw new BadRequestException('El importe aplicado supera el saldo de la venta');
      }

      await tx.educacionPaymentApplication.create({
        data: {
          saleId: sale.id,
          provider: input.provider,
          providerPaymentId: input.providerPaymentId,
          transactionCode: input.transactionCode || treasury.transactionCode,
          amountApplied: new Prisma.Decimal(input.amountApplied),
          currency: input.currency ?? sale.currency,
          validatedByEmail: input.actorEmail,
        },
      });

      const paymentStatus = next >= agreed - 0.009 ? 'pagado' : 'parcial';

      let closedAsWon = false;
      // Conservar won si ya lo era (p. ej. 2.ª cuota con saldo restante).
      let saleStatus: 'open' | 'won' = sale.status === 'won' ? 'won' : 'open';
      if (sale.opportunityId) {
        const opp = await tx.educacionOpportunity.findUnique({
          where: { id: sale.opportunityId },
        });
        if (opp && !opp.closedAt) {
          const modality = opp.paymentModality ?? 'pago_unico';
          const firstQuota = opp.firstInstallmentAmount
            ? Number(opp.firstInstallmentAmount)
            : null;
          // Pago único: won solo con total. Cuotas: won al cubrir 1.ª cuota pactada.
          const covers =
            modality === 'cuotas' && firstQuota != null
              ? next >= firstQuota - 0.009
              : next >= agreed - 0.009;

          if (covers) {
            saleStatus = 'won';
            const missingContact = Array.isArray(opp.missingContactFields)
              ? opp.missingContactFields
              : [];
            const missingBenef = Array.isArray(opp.missingBeneficiaryFields)
              ? opp.missingBeneficiaryFields
              : [];
            const needsFicha = missingContact.length > 0 || missingBenef.length > 0;

            await tx.educacionOpportunity.update({
              where: { id: opp.id },
              data: {
                stageSlug: 'venta_exitosa',
                stageChangeActor: input.actorEmail,
                closeReason: 'venta_exitosa',
                closedAt: new Date(),
                paymentReviewPending: false,
                nextActionType: needsFicha ? 'completar_ficha' : null,
                nextActionAt: needsFicha ? new Date() : null,
                nextActionOwnerEmail: needsFicha ? opp.advisorEmail : null,
                inactivitySide: needsFicha ? 'team' : null,
              },
            });
            closedAsWon = true;
          } else {
            // Abono parcial: ciclo abierto; venta no marcada won.
            await tx.educacionOpportunity.update({
              where: { id: opp.id },
              data: {
                paymentReviewPending: false,
                inactivitySide: 'lead',
              },
            });
          }
        } else if (
          opp?.closedAt
          && (opp.stageSlug === 'venta_exitosa'
            || opp.closeReason === 'venta_exitosa'
            || sale.status === 'won')
        ) {
          // Cuota posterior: saldo/vencimientos sí; resultado comercial sigue won.
          saleStatus = 'won';
          await tx.educacionOpportunity.update({
            where: { id: opp.id },
            data: {
              paymentReviewPending: false,
            },
          });
        }
      } else if (paymentStatus === 'pagado' || sale.status === 'won') {
        saleStatus = 'won';
      }

      const updatedSale = await tx.educacionSale.update({
        where: { id: sale.id },
        data: {
          paymentStatus,
          reportedTxnCode: input.transactionCode || treasury.transactionCode,
          status: saleStatus,
        },
        include: { items: true, applications: { orderBy: { createdAt: 'desc' } } },
      });

      return {
        sale: updatedSale,
        closed_as_venta_exitosa: closedAsWon,
        payment_status: paymentStatus,
        deposit_remaining: Number((depositRemaining - input.amountApplied).toFixed(2)),
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  private async loadTreasuryOperation(
    provider: 'niubiz' | 'paycash' | 'mercadopago',
    providerPaymentId: string,
  ): Promise<{
    amount: number;
    currency: string;
    status: string;
    transactionCode: string;
  } | null> {
    if (provider === 'niubiz') {
      const row = await this.prisma.treasuryPayment.findUnique({
        where: { id: providerPaymentId },
      });
      if (!row) return null;
      return {
        amount: Number(row.amount),
        currency: String(row.currency),
        status: row.status,
        transactionCode: row.transactionCode,
      };
    }
    if (provider === 'paycash') {
      const row = await this.prisma.niubizPayCashPayment.findUnique({
        where: { id: providerPaymentId },
      });
      if (!row) return null;
      return {
        amount: Number(row.amount),
        currency: String(row.currency),
        status: row.status,
        transactionCode: row.cip,
      };
    }
    const row = await this.prisma.mercadoPagoPayment.findUnique({
      where: { id: providerPaymentId },
    });
    if (!row) return null;
    return {
      amount: Number(row.grossAmount),
      currency: String(row.currency || 'PEN'),
      status: row.status,
      transactionCode: row.externalReference || row.paymentId,
    };
  }
}
