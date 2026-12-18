import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../core/prisma/prisma.service';
import { cycleSearch, plain, searchWords } from './educacion-search';
import { EducacionIntakeService } from './educacion-intake.service';
import { toCategory } from './educacion-lead-entry.service';
import { normalizeEducacionStage } from './educacion-stages';
import { EducacionWaQueueService } from './educacion-wa-queue.service';
import { EducacionOpportunityService } from './prospectia/educacion-opportunity.service';
import { ofertaCodigo } from '../catalog-educacion/sige-ofertas';
import {
  cartShares,
  DOCUMENT_PATTERN,
  invoiceProblem,
  documentProblem,
  missingReportData,
  missingSaleData,
  PAYMENT_METHODS_WITHOUT_TREASURY,
  type PaymentMethodWithoutTreasury,
} from './educacion-sale-data';
import { classifyTreasurySettlementStatus } from './treasury-settlement.util';
import { duplicateNotice, possibleDuplicates } from './educacion-duplicates';
import { opportunityIdForWaCycle } from './educacion-wa-cycle';

/** Caja valida sin operación de Treasury: solo para pagos reportados así. */
export const SIN_OPERACION = 'sin_operacion' as const;
export type CajaProvider = 'niubiz' | 'paycash' | 'mercadopago' | typeof SIN_OPERACION;

type TreasuryHit = {
  provider: 'niubiz' | 'paycash' | 'mercadopago';
  providerPaymentId: string;
  transactionCode: string;
  amount: number;
  currency: string;
  status: string;
  customerName: string | null;
  transactedAt: Date | null;
};

const sum = (rows: Array<{ amountApplied: Prisma.Decimal | number }>) =>
  rows.reduce((total, row) => total + Number(row.amountApplied), 0);

/** Dos personas guardando lo mismo a la vez: se pide reintentar en lugar de un error interno. */
function raceToConflict(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2034', 'P2002'].includes(error.code)) {
    throw new ConflictException('Otra persona guardó este pago a la vez. Actualiza y revisa antes de reintentar.');
  }
  throw error;
}

/** Lo vendido: programa (Extensión Profesional) o curso del catálogo. */
export type SoldItem = {
  catalogRef: string;
  version?: string | null;
  modality?: string | null;
  schedule?: string | null;
  sede?: string | null;
};

function missingDataError(missing: string[], hint: string) {
  return new BadRequestException({
    code: 'missing_fields',
    message: `Faltan datos del participante: ${missing.join(', ')}. ${hint}`,
    missing_fields: missing,
  });
}

type ReportInput = {
  opportunityId: string;
  /** Importe de este pago. */
  amountAgreed: number;
  /** Precio total acordado, si se paga en partes. Sin él, el precio es la suma de los pagos. */
  priceTotal?: number;
  transactionCode?: string | null;
  withoutTreasury?: { method: PaymentMethodWithoutTreasury; note?: string | null };
  itemLabel?: string;
  item?: SoldItem;
  correctedFromId?: string;
  proofImage?: string;
  /** URL del comprobante (imagen en mali-whatsapp u otra). */
  proofUrl?: string | null;
  actorEmail: string;
  participantId?: string;
  source?: 'mali_one' | 'mali_whatsapp';
  /** Oferta de SIGE: fija curso, horario y sede (Cursos de Arte). */
  offerId?: string;
  /** Carrito: varios cursos (oferta o ítem) pagados con esta operación; reemplaza offerId/item. */
  lines?: Array<{ offerId?: string; item?: SoldItem }>;
  /** Boleta o factura (con RUC y razón social). */
  receipt?: { type: 'boleta' | 'factura'; ruc?: string | null; name?: string | null };
  /** Anotaciones del asesor para Caja. */
  cajaNote?: string | null;
};

@Injectable()
export class EducacionPaymentFlowService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly waQueue?: EducacionWaQueueService,
    @Optional() private readonly opportunities?: EducacionOpportunityService,
    @Optional() private readonly intake?: EducacionIntakeService,
  ) {}

  /**
   * Único camino para reportar un pago (ficha de ONE y mali-whatsapp).
   * Deja el ciclo en «Pago reportado» y en la lista de Caja. Nunca cierra la venta: eso lo hace Caja.
   */
  async reportPayment(input: ReportInput, transaction?: Prisma.TransactionClient) {
    if (!(Number(input.amountAgreed) > 0)) throw new BadRequestException('Indica el importe del pago');
    if (input.priceTotal != null && Number(input.priceTotal) < Number(input.amountAgreed)) {
      throw new BadRequestException('El precio total no puede ser menor que este pago');
    }
    const code = String(input.transactionCode ?? '').trim() || null;
    const without = input.withoutTreasury;
    if (without && !PAYMENT_METHODS_WITHOUT_TREASURY[without.method]) throw new BadRequestException('Medio de pago inválido');
    if (!code || code.length < 4) {
      throw new BadRequestException(without
        ? 'Indica el N° de operación'
        : 'Indica el código de la operación o repórtalo sin operación en Treasury');
    }
    const invoice = input.receipt && invoiceProblem(input.receipt.type, input.receipt.ruc?.trim(), input.receipt.name);
    if (invoice) throw new BadRequestException(invoice);
    const notes = without
      ? `Sin operación en Treasury · ${PAYMENT_METHODS_WITHOUT_TREASURY[without.method]}${without.note?.trim() ? `: ${without.note.trim()}` : ''}`
      : null;

    const opp = await (transaction ?? this.prisma).educacionOpportunity.findUnique({
      where: { id: input.opportunityId },
      include: { person: true, beneficiary: true },
    });
    if (!opp) throw new NotFoundException('Oportunidad no encontrada');
    // Un ciclo ganado acepta más pagos (cuotas); uno cerrado sin venta no.
    if (opp.closedAt && opp.closeReason !== 'venta_exitosa') throw new ConflictException('El ciclo está cerrado');

    if (input.participantId && input.participantId !== (opp.beneficiary ?? opp.person).id) {
      throw new ConflictException('El participante cambió en ONE. Revisa la ficha antes de reportar.');
    }
    const missing = missingReportData(opp.person, opp.beneficiary);
    if (missing.length) throw missingDataError(missing, 'Complétalos antes de reportar el pago.');
    // Corregir un pago que Caja observó no crea otro: no espera a coordinación.
    const duplicates = input.correctedFromId ? [] : await possibleDuplicates(transaction ?? this.prisma, opp.person);
    const notice = duplicateNotice(duplicates, opp.category);
    if (notice) throw new ConflictException(notice);
    const beneficiary = opp.beneficiary ?? opp.person;
    const amount = new Prisma.Decimal(input.amountAgreed);
    const label = input.itemLabel?.trim() || opp.interestCourse || 'Curso';
    const proofUrl = input.proofUrl?.trim() || null;
    if (proofUrl && !/^https?:\/\//i.test(proofUrl)) {
      throw new BadRequestException('La URL del comprobante debe ser http(s)');
    }

    const lines = input.lines?.length ? input.lines
      : input.offerId || input.item ? [{ offerId: input.offerId, item: input.item }] : [];
    if (lines.length > 10) throw new BadRequestException('Un pago lleva hasta 10 cursos');
    const solds: Array<Awaited<ReturnType<typeof this.soldItem>>> = [];
    const offers: Array<Awaited<ReturnType<typeof this.saleOffer>>> = [];
    for (const line of lines) {
      const offer = line.offerId ? await this.saleOffer(line.offerId) : null;
      if (offer && line.item?.catalogRef && line.item.catalogRef !== offer.item.catalogRef) {
        throw new BadRequestException('El horario elegido es de otro curso');
      }
      if (offer) offers.push(offer);
      if (!offer && !line.item) throw new BadRequestException('Elige el curso de cada línea');
      const sold = await this.soldItem(offer?.item ?? line.item!);
      // Extensión Profesional (programa o curso de sus líneas) va con versión y modalidad; Cursos de Arte, con horario y sede.
      const epCourse = sold.catalogRef.startsWith('curso:') && await this.prisma.educacionCatalogCurso.count({
        where: { id: sold.catalogRef.slice(6), area: { codigo: { in: ['DCC', 'ACL'] } } },
      }) > 0;
      if (sold.catalogRef.startsWith('curso:') && !epCourse && (!sold.schedule || !sold.sede)) {
        throw new BadRequestException('Completa el horario y la sede del curso');
      }
      if ((sold.catalogRef.startsWith('programa:') || epCourse) && (!sold.version || !sold.modality)) {
        throw new BadRequestException('Completa la versión y la modalidad del programa');
      }
      solds.push(sold);
    }
    const sedes = new Set(solds.map(item => item.sede?.toLowerCase()).filter(Boolean));
    if (sedes.size > 1) throw new BadRequestException('Los cursos de un mismo pago son de una sola sede');
    if (new Set(offers.map(offer => offer.id)).size < offers.length) throw new BadRequestException('Ese horario ya está en el pago');
    const sold = solds[0] ?? null;
    const image = input.proofImage ? Buffer.from(input.proofImage, 'base64') : null;
    const mime = image && image.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'image/jpeg'
      : image && image.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png'
      : image && image.toString('ascii', 0, 4) === 'RIFF' && image.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : null;
    if (image && (!mime || image.length > 8 * 1024 * 1024)) throw new BadRequestException('Imagen inválida o mayor a 8 MB');
    const save = async (tx: Prisma.TransactionClient) => {
      // Dos reportes a la vez del mismo ciclo o de la misma operación: el segundo espera y ve el primero.
      for (const key of [`operacion:${code.toLowerCase()}`, `pago:${opp.id}`]) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(20261219::integer, hashtext(${key}))`;
      }
      // shortcut: con menos de 6 caracteres (vouchers) el número se repite entre personas y no prueba nada.
      const taken = code.length < 6 ? null : await tx.educacionPaymentReport.findFirst({
        where: {
          reportedTxnCode: { equals: code, mode: 'insensitive' }, reportedMethod: without?.method ?? null,
          status: { in: ['pending', 'confirmed'] }, opportunityId: { not: opp.id },
          // Una operación puede pagar a varios de la familia, pero no a otra ficha de la misma persona.
          sale: { opportunity: { personId: { not: opp.personId }, ...(opp.person.familyId
            ? { person: { OR: [{ familyId: null }, { familyId: { not: opp.person.familyId } },
              { id: { in: duplicates.map(row => row.id) } }] } } : {}) } },
        },
        select: { id: true },
      });
      if (taken) throw new ConflictException('Esta operación ya fue reportada para otra persona. Revisa el número o consulta a Caja.');
      await tx.$queryRaw`SELECT id FROM "EducacionSale" WHERE "opportunityId" = ${opp.id} FOR UPDATE`;
      const original = input.correctedFromId ? await tx.educacionPaymentReport.findFirst({
        where: { id: input.correctedFromId, opportunityId: opp.id, status: 'observed' }, include: { proof: true },
      }) : null;
      if (input.correctedFromId && !original) throw new ConflictException('El reporte ya no está observado');
      if (original) {
        await tx.educacionPaymentReport.update({ where: { id: original.id, status: 'observed' }, data: { status: 'corrected' } });
      }
      // La venta puede haber nacido desde mali-whatsapp con solo el ciclo de WA.
      const existing = await tx.educacionSale.findFirst({
        where: { OR: [{ opportunityId: opp.id }, ...(opp.waCycleId ? [{ waCycleId: opp.waCycleId }] : [])] },
        include: {
          applications: { where: { reversedAt: null } },
          allocations: { include: { pool: true } },
          paymentReports: { where: { status: { in: ['pending', 'observed'] } } },
        },
      });
      if (existing && (
        (existing.opportunityId && existing.opportunityId !== opp.id)
        || (existing.waCycleId && opp.waCycleId && existing.waCycleId !== opp.waCycleId)
        || (existing.waContactId && opp.waContactId && existing.waContactId !== opp.waContactId)
        || (!existing.opportunityId && existing.reportedTxnCode)
        || existing.status === 'cancelled'
      )) throw new ConflictException('La venta requiere conciliación en Caja antes de registrar otro pago.');
      if (existing?.paymentReports.some(r => r.status === 'pending' && r.reportedTxnCode?.trim().toLowerCase() === code.toLowerCase())
        || existing?.applications.some(a => a.transactionCode?.trim().toLowerCase() === code.toLowerCase())) {
        throw new ConflictException('Esta operación ya está registrada en la venta.');
      }
      if (existing?.allocations?.some(a => a.pool.status === 'family' && !a.confirmedByCaja) && opp.paymentReviewPending) {
        throw new ConflictException('Caja ya está revisando este pago familiar');
      }
      const applied = existing ? sum(existing.applications) : 0;
      const outstanding = existing?.paymentReports.reduce((n, r) => n + Number(r.amount), 0) ?? 0;
      // Precio de la venta = lo ya cubierto + reportes pendientes + este (no reemplaza reportes previos).
      const before = existing ? Number(existing.amountAgreed) : 0;
      // Si el precio era solo la suma de los pagos, se recalcula (el corregido sale de ella); si se acordó uno mayor, se conserva.
      const kept = before > applied + outstanding + Number(original?.amount ?? 0) + 0.009 ? before : 0;
      // Con pagos ya validados por Caja el precio acordado no baja.
      const price = input.priceTotal && applied <= 0.009 ? input.priceTotal : Math.max(kept, input.priceTotal ?? 0);
      const agreed = new Prisma.Decimal(Math.max(price, applied + outstanding + Number(amount)));
      if (Number(agreed) < applied - 0.009) {
        throw new BadRequestException(`El importe acordado no puede ser menor a lo ya validado por Caja (S/ ${applied.toFixed(2)})`);
      }
      const mirror = {
        opportunityId: opp.id,
        waCycleId: opp.waCycleId ?? existing?.waCycleId ?? null,
        waContactId: opp.waContactId ?? existing?.waContactId ?? null,
        amountAgreed: agreed,
        reportedTxnCode: code,
        reportedMethod: without?.method ?? null,
        notes,
        buyerName: [opp.person.name, opp.person.lastName].filter(Boolean).join(' ') || null,
        studentName: [beneficiary.name, beneficiary.lastName].filter(Boolean).join(' ') || null,
      };
      let saved;
      if (!existing) {
        saved = await tx.educacionSale.create({
          data: {
            ...mirror,
            advisorEmail: opp.advisorEmail ?? input.actorEmail,
            paymentStatus: 'sin_verificar',
            items: { create: [{ label, amount: agreed }] },
          },
        });
      } else {
        const items = await tx.educacionSaleItem.updateMany({ where: { saleId: existing.id }, data: { amount: agreed } });
        if (!items.count) await tx.educacionSaleItem.create({ data: { saleId: existing.id, label, amount: agreed } });
        saved = await tx.educacionSale.update({
          where: { id: existing.id },
          data: {
            ...mirror,
            paymentStatus: applied <= 0.009 ? 'sin_verificar' : applied >= Number(agreed) - 0.009 ? 'pagado' : 'parcial',
          },
        });
      }
      const report = await tx.educacionPaymentReport.create({
        data: {
          saleId: saved.id,
          opportunityId: opp.id,
          amount,
          reportedTxnCode: code,
          reportedMethod: without?.method ?? null,
          notes,
          correctedFromId: original?.id,
          soldItem: sold ?? original?.soldItem ?? undefined,
          soldItems: solds.length > 1 ? solds : sold ? Prisma.DbNull : original?.soldItems ?? undefined,
          participantId: beneficiary.id,
          ofertaId: offers[0]?.id ?? (sold ? null : original?.ofertaId),
          ofertaCodigo: offers.length ? offers.map(offer => offer.codigo).join(', ') : sold ? null : original?.ofertaCodigo,
          receiptType: input.receipt?.type ?? original?.receiptType,
          invoiceRuc: input.receipt?.type === 'factura' ? input.receipt.ruc?.trim() : input.receipt ? null : original?.invoiceRuc,
          invoiceName: input.receipt?.type === 'factura' ? input.receipt.name?.trim() : input.receipt ? null : original?.invoiceName,
          cajaNote: input.cajaNote?.trim() || null,
          proofUrl: proofUrl ?? original?.proofUrl,
          proof: image && mime ? { create: { image, mime } } : original?.proof
            ? { create: { image: original.proof.image, mime: original.proof.mime } } : undefined,
          reportedByEmail: input.actorEmail,
          status: 'pending',
        },
      });
      await this.markReported(tx, opp, input);
      // El cliente es el alumno: sus datos confirmados van al contacto de mali-whatsapp aunque la etapa no cambie.
      if (opp.waCycleId && !opp.beneficiary) {
        await tx.educacionWaStageSync.upsert({
          where: { opportunityId: opp.id },
          create: { opportunityId: opp.id },
          update: { revision: { increment: 1 }, attempts: 0, nextAttemptAt: new Date(), lastError: null },
        });
      }
      return { sale: saved, report };
    };
    const result = transaction ? await save(transaction) : await this.prisma.$transaction(save);

    return {
      sale_id: result.sale.id,
      report_id: result.report.id,
      opportunity_id: opp.id,
      reported_txn_code: code,
      without_treasury: Boolean(without),
      payment_review_pending: true,
    };
  }

  /** Un solo pago para varios alumnos: cada uno en su ciclo, con la misma operación y comprobante. */
  async reportFamily(input: {
    contactId: string; code: string; total: number; actorEmail: string; coordinator: boolean;
    shares: (Pick<ReportInput, 'priceTotal' | 'item' | 'lines'> & { cycleId: string; participantId: string; amount: number })[];
  } & Pick<ReportInput, 'withoutTreasury' | 'receipt' | 'cajaNote' | 'proofImage'>) {
    const { shares, contactId, actorEmail } = input;
    const code = input.code.trim();
    if (code.length < 4 || shares.length < 2 || new Set(shares.map(s => s.cycleId)).size !== shares.length) {
      throw new BadRequestException('Indica una operación y al menos dos ciclos diferentes');
    }
    const cents = (n: number) => Math.round(n * 100);
    if (shares.some(s => !(s.amount > 0)) || shares.reduce((n, s) => n + cents(s.amount), 0) !== cents(input.total)) {
      throw new BadRequestException('El reparto debe coincidir con el depósito');
    }
    return this.prisma.$transaction(async tx => {
      const contact = await tx.educacionPerson.findUnique({ where: { id: contactId } });
      if (!contact) throw new NotFoundException('Persona no encontrada');
      const related = (person: { id: string; familyId: string | null }) =>
        person.id === contact.id || Boolean(contact.familyId && person.familyId === contact.familyId);
      if (await tx.educacionPaymentPool.findUnique({ where: { transactionCode: code } })) {
        throw new ConflictException('Ya se reportó esta operación compartida');
      }
      if (await tx.educacionPaymentApplication.findFirst({ where: { transactionCode: code, reversedAt: null } })) {
        throw new ConflictException('Caja ya aplicó esta operación');
      }
      const allocations = [];
      for (const share of shares) {
        const opp = await tx.educacionOpportunity.findUnique({
          where: { id: share.cycleId }, include: { person: true, beneficiary: true,
            sales: { include: {
              applications: { where: { reversedAt: null } }, paymentReports: { where: { status: 'observed' }, select: { id: true } },
            } } },
        });
        if (!opp || opp.closedAt || opp.paymentReviewPending || !related(opp.person) || !related(opp.beneficiary ?? opp.person) ||
            (!input.coordinator && opp.advisorEmail !== actorEmail)) {
          throw new BadRequestException('El ciclo no está disponible para este pago familiar');
        }
        const student = opp.beneficiary ?? opp.person;
        const missing = missingReportData(opp.person, opp.beneficiary);
        if (missing.length) throw new BadRequestException((student.name || 'Participante') + ': falta ' + missing.join(', '));
        const sale = opp.sales[0];
        if (sale?.paymentReports.length) {
          throw new ConflictException('Corrige primero el pago que Caja observó de ' + (student.name || 'este alumno'));
        }
        if (sale && (sale.currency !== 'PEN' || cents(Number(sale.amountAgreed) - sum(sale.applications)) !== cents(share.amount))) {
          throw new BadRequestException('El importe debe cubrir el saldo acordado de ' + student.name);
        }
        const result = await this.reportPayment({ actorEmail, opportunityId: opp.id, participantId: share.participantId,
          transactionCode: code, amountAgreed: share.amount, priceTotal: share.priceTotal, item: share.item, lines: share.lines,
          withoutTreasury: input.withoutTreasury, receipt: input.receipt, cajaNote: input.cajaNote, proofImage: input.proofImage }, tx);
        allocations.push({ saleId: result.sale_id, amount: share.amount });
      }
      return tx.educacionPaymentPool.create({ data: {
        transactionCode: code, status: 'family', amountTotal: input.total, reportedByEmail: actorEmail,
        allocations: { create: allocations },
      }, select: { id: true } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30_000 }).catch(raceToConflict);
  }

  private async markReported(
    tx: Prisma.TransactionClient,
    opp: { id: string; closedAt: Date | null },
    input: { actorEmail: string; source?: 'mali_one' | 'mali_whatsapp' },
  ) {
    const observed = await tx.educacionPaymentReport.count({ where: { opportunityId: opp.id, status: 'observed' } });
    return tx.educacionOpportunity.update({
      where: { id: opp.id },
      data: {
        paymentReportedAt: new Date(),
        paymentReviewPending: true,
        inactivitySide: observed ? 'team' : 'caja',
        nextActionType: observed ? 'observacion_caja' : null,
        nextActionAt: observed ? new Date() : null,
        ...(opp.closedAt ? {} : {
          stageSlug: 'pago_reportado',
          stageChangeActor: input.actorEmail,
          stageChangeSource: input.source ?? 'mali_one',
        }),
      },
    });
  }

  /**
   * Pago reportado desde un ciclo de mali-whatsapp. Todo pago termina en un ciclo de ONE:
   * el ya vinculado, uno que coincide sin ambigüedad o uno nuevo con los datos del ciclo de WA.
   */
  async reportFromWaCycle(input: Omit<Parameters<EducacionPaymentFlowService['reportPayment']>[0], 'opportunityId'> & {
    waCycleId: number;
    waContactId?: number;
    /** Datos del contacto en mali-whatsapp: completan lo que falte en ONE. */
    contact?: { name?: string | null; lastName?: string | null; email?: string | null; documentId?: string | null };
  }) {
    const { waCycleId, waContactId, contact, ...report } = input;
    const opportunityId = await this.opportunityForWaCycle(waCycleId, waContactId);
    if (contact) await this.fillContactBlanks(opportunityId, contact);
    return this.reportPayment({ ...report, opportunityId, source: report.source ?? 'mali_whatsapp' });
  }

  /** El chat solo puede completar los campos pendientes de las personas vinculadas a este ciclo. */
  async completePaymentData(input: {
    waCycleId: number; participantId: string; name?: string; lastName?: string;
    documentId?: string; email?: string; phone?: string; documentType?: string; gender?: string;
  }) {
    return this.prisma.$transaction(async tx => {
      const id = await opportunityIdForWaCycle(tx, input.waCycleId);
      const opp = id && await tx.educacionOpportunity.findUnique({
        where: { id }, include: { person: true, beneficiary: true },
      });
      if (!opp || (opp.closedAt && opp.closeReason !== 'venta_exitosa')) throw new ConflictException('Ciclo no disponible');
      const student = opp.beneficiary ?? opp.person;
      if (student.id !== input.participantId) throw new ConflictException('El participante cambió en ONE. Revisa la ficha.');
      const missing = missingReportData(opp.person, opp.beneficiary);
      const identity = {
        ...(missing.includes('nombre') && { name: input.name?.trim() }),
        ...(missing.includes('apellido') && { lastName: input.lastName?.trim() }),
        ...(missing.includes('documento') && { documentId: input.documentId?.trim().toUpperCase() }),
        ...(missing.includes('tipo de documento') && { documentType: input.documentType }),
        ...(missing.includes('género') && { gender: input.gender }),
      };
      const contact = {
        ...(missing.includes('correo') && { email: input.email?.trim().toLowerCase() }),
        ...(missing.includes('celular') && { phone: input.phone?.trim() }),
      };
      if (contact.phone && !/^\+?[0-9]{7,15}$/.test(contact.phone)) throw new BadRequestException('Celular inválido');
      const updated = { ...opp.person, ...contact, ...(!opp.beneficiary && identity) };
      const completed = { ...student, ...identity } as typeof student;
      const remaining = missingReportData(updated as typeof student, opp.beneficiary ? completed : null);
      if (remaining.length) throw missingDataError(remaining, 'Revisa los datos.');
      const problem = documentProblem(completed.documentType, completed.documentId);
      if (problem) throw new BadRequestException(problem);
      if (identity.documentId && await tx.educacionPerson.findFirst({
        where: { documentId: { equals: identity.documentId, mode: 'insensitive' }, id: { not: student.id } },
        select: { id: true },
      })) throw new ConflictException('Ese documento ya existe. Selecciona al participante en Familia de ONE.');
      if (Object.keys(identity).length) await tx.educacionPerson.update({ where: { id: student.id }, data: identity });
      if (Object.keys(contact).length) await tx.educacionPerson.update({ where: { id: opp.person.id }, data: contact });
      return { saved: true };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  /** Solo llena lo vacío: ONE nunca pisa un dato que ya tiene. */
  private async fillContactBlanks(
    opportunityId: string,
    contact: NonNullable<Parameters<EducacionPaymentFlowService['reportFromWaCycle']>[0]['contact']>,
  ) {
    const opp = await this.prisma.educacionOpportunity.findUnique({ where: { id: opportunityId }, include: { person: true } });
    if (!opp) return;
    const person = opp.person;
    const documentId = contact.documentId?.trim();
    const email = contact.email?.trim().toLowerCase();
    const data = {
      ...(!person.name?.trim() && contact.name?.trim() ? { name: contact.name.trim() } : {}),
      ...(!person.lastName?.trim() && contact.lastName?.trim() ? { lastName: contact.lastName.trim() } : {}),
      ...(!person.email?.trim() && email?.includes('@') ? { email } : {}),
      ...(!DOCUMENT_PATTERN.test(person.documentId ?? '') && documentId && DOCUMENT_PATTERN.test(documentId) ? { documentId } : {}),
    };
    if (Object.keys(data).length) await this.prisma.educacionPerson.update({ where: { id: person.id }, data });
  }

  private async opportunityForWaCycle(waCycleId: number, waContactId?: number): Promise<string> {
    const linked = await opportunityIdForWaCycle(this.prisma, waCycleId);
    if (linked) return linked;
    if (!this.waQueue || !this.opportunities || !this.intake) throw new Error('Servicios de vinculación no disponibles');
    let row = (await this.waQueue.read()).rows.find(cycle => cycle.id === waCycleId);
    if (!row) {
      this.waQueue.invalidate(); // un ciclo recién creado puede no estar en la copia de 90 s
      row = (await this.waQueue.read()).rows.find(cycle => cycle.id === waCycleId);
    }
    if (!row) throw new NotFoundException('No se encontró el ciclo en mali-whatsapp');
    const category = toCategory(row.category);
    const contactId = waContactId ?? row.contact_id;
    const link = await this.opportunities.linkCycle({
      waCycleId, waContactId: contactId, phone: row.phone ?? undefined, email: row.email ?? undefined, category,
      waUserId: row.whatsapp_user_id ?? undefined, waUsername: row.wa_username ?? undefined, documentId: row.dni ?? undefined,
    });
    if (link.linked && link.opportunity) return link.opportunity.id;
    const created = await this.intake.ingestCapture({
      sourceChannel: 'wa_mirror',
      externalId: `wa-cycle:${waCycleId}`,
      category,
      name: row.name ?? undefined,
      lastName: row.last_name ?? undefined,
      phone: row.phone ?? undefined,
      email: row.email ?? undefined,
      interestCourse: row.interest_course ?? undefined,
      forceNewCycle: true,
      sourceLabel: row.source_label ?? 'mali-whatsapp',
      waCycleId,
      waContactId: contactId,
      waUserId: row.whatsapp_user_id ?? undefined,
      waUsername: row.wa_username ?? undefined,
      documentId: row.dni ?? undefined,
    });
    return created.opportunity.id;
  }

  /** Lista de Caja: un ítem por reporte (varios por ciclo). Por defecto solo pending. */
  async listPending() {
    return this.listCaja('pending');
  }

  /** Pagos y ventas que no cuadran (solo lectura). `with_advisor`: los confirma o descarta el asesor; el resto son fallos de datos. */
  async reconciliation() {
    // shortcut: trae todos los casos y se filtran en memoria; paginar en SQL si pasan de unos miles.
    const rows = await this.prisma.$queryRaw<Array<{
      reason: string; sale_id: string | null; opportunity_id: string | null; code: string | null; advisor: string | null;
      person: string | null; document_id: string | null; amount: string | null; date: Date; closed: boolean; with_advisor: boolean;
      search: string;
    }>>`
      WITH pendientes AS (
        SELECT o.id AS opportunity_id, NULL::text AS sale_id,
               NULL::text AS code, o."advisorEmail" AS advisor, 'Sin venta. El asesor debe completar el pago' AS reason
        FROM "EducacionOpportunity" o
        WHERE o."paymentReviewPending" AND NOT EXISTS (
          SELECT 1 FROM "EducacionSale" s WHERE s."opportunityId" = o.id OR s."waCycleId" = o."waCycleId"
        )
      ), ventas AS (
        SELECT o.id AS opportunity_id, s.id AS sale_id,
          s."reportedTxnCode" AS code, COALESCE(o."advisorEmail", s."advisorEmail") AS advisor,
          CASE
            WHEN s."opportunityId" IS NULL AND wa.n > 1 THEN 'Varios ciclos coinciden con la venta de WhatsApp'
            WHEN o.id IS NULL THEN 'Venta sin ciclo identificado'
            WHEN o."closedAt" IS NOT NULL AND o."closeReason" IS DISTINCT FROM 'venta_exitosa'
              THEN 'Ciclo cerrado sin venta. Revisar antes de vincular'
            WHEN s."opportunityId" IS NULL THEN 'Venta sin vincular. Verificar ciclo, contacto y operación'
            WHEN (s."waContactId" <> o."waContactId" OR s."waCycleId" <> o."waCycleId")
              THEN 'Los datos de WhatsApp difieren entre venta y ciclo'
            WHEN EXISTS (SELECT 1 FROM "EducacionPaymentReport" r WHERE r."saleId" = s.id
              AND (r."opportunityId" <> o.id OR r.amount <= 0))
              THEN 'Reporte con ciclo o importe inconsistente'
            WHEN o."paymentReviewPending" <> EXISTS (SELECT 1 FROM "EducacionPaymentReport" r
              WHERE r."saleId" = s.id AND r.status = 'pending')
              THEN 'La revisión del ciclo no coincide con los reportes pendientes'
            WHEN EXISTS (SELECT 1 FROM "EducacionPaymentReport" r WHERE r."saleId" = s.id AND r.status = 'confirmed'
              AND NOT EXISTS (SELECT 1 FROM "EducacionPaymentApplication" a WHERE a.id = r."applicationId"
                AND a."saleId" = s.id AND a."reversedAt" IS NULL AND NULLIF(trim(a."receiptNumber"), '') IS NOT NULL))
              THEN 'Reporte confirmado sin aplicación vigente o comprobante'
            WHEN EXISTS (SELECT 1 FROM "EducacionPaymentApplication" a WHERE a."saleId" = s.id AND a."reversedAt" IS NULL
              AND (SELECT count(*) FROM "EducacionPaymentReport" r WHERE r."applicationId" = a.id
                   AND r."saleId" = s.id AND r.status = 'confirmed') <> 1)
              THEN 'Aplicación sin reporte confirmado único'
            WHEN s."billingStatus" = 'boleteado' AND NOT EXISTS (
              SELECT 1 FROM "EducacionPaymentApplication" a WHERE a."saleId" = s.id AND a."reversedAt" IS NULL)
              THEN 'Venta boleteada sin aplicación vigente'
            WHEN s.status = 'open' AND s."reportedTxnCode" IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM "EducacionPaymentReport" r WHERE r."saleId" = s.id)
              THEN 'Operación sin reporte. Verificar el saldo y la vinculación'
          END AS reason
        FROM "EducacionSale" s
        LEFT JOIN LATERAL (
          SELECT count(*) AS n, min(x.id) AS id FROM "EducacionOpportunity" x
          WHERE s."opportunityId" IS NULL AND x."waCycleId" = s."waCycleId"
        ) wa ON true
        LEFT JOIN "EducacionOpportunity" o ON o.id = COALESCE(s."opportunityId", CASE WHEN wa.n = 1 THEN wa.id END)
        WHERE s.status <> 'cancelled'
      )
      SELECT issues.*,
        COALESCE(NULLIF(trim(concat_ws(' ', p.name, p."lastName")), ''), s2."studentName", s2."buyerName") AS person,
        p."documentId" AS document_id, s2."amountAgreed"::text AS amount,
        -- Para el buscador: contacto, alumno, curso y sede.
        concat_ws(' ', c."searchText", p."searchText", o2."searchText") AS search,
        COALESCE(o2."paymentReportedAt", s2."createdAt", o2."createdAt") AS date,
        o2."closedAt" IS NOT NULL AS closed,
        -- El asesor decide si nadie ha reportado ni aplicado nada todavía y la venta es de ese ciclo.
        COALESCE(o2.id IS NOT NULL AND NULLIF(o2."advisorEmail", '') IS NOT NULL
          AND (o2."closedAt" IS NULL OR o2."closeReason" IS DISTINCT FROM 'venta_exitosa')
          AND (s2.id IS NULL OR (s2.status = 'open'
            AND (s2."waContactId" IS NULL OR o2."waContactId" IS NULL OR s2."waContactId" = o2."waContactId")
            AND (s2."waCycleId" IS NULL OR o2."waCycleId" IS NULL OR s2."waCycleId" = o2."waCycleId")
            AND NOT EXISTS (SELECT 1 FROM "EducacionPaymentReport" r WHERE r."saleId" = s2.id)
            AND NOT EXISTS (SELECT 1 FROM "EducacionPaymentApplication" a WHERE a."saleId" = s2.id)
            AND NOT EXISTS (SELECT 1 FROM "EducacionPaymentAllocation" x WHERE x."saleId" = s2.id))), false) AS with_advisor
      FROM (
        SELECT * FROM pendientes UNION ALL SELECT * FROM ventas WHERE reason IS NOT NULL
      ) issues
      LEFT JOIN "EducacionOpportunity" o2 ON o2.id = issues.opportunity_id
      LEFT JOIN "EducacionPerson" p ON p.id = COALESCE(o2."beneficiaryPersonId", o2."personId")
      LEFT JOIN "EducacionPerson" c ON c.id = o2."personId"
      LEFT JOIN "EducacionSale" s2 ON s2.id = issues.sale_id
      ORDER BY date DESC, issues.sale_id, issues.opportunity_id`;
    return rows.map(row => ({ ...row, amount: row.amount === null ? null : Number(row.amount), date: row.date.toISOString() }));
  }

  /**
   * El asesor aclara un pago que no cuadra. Sí pagó: el ciclo queda abierto y la venta vinculada, listos para reportar
   * (Caja valida después). No pagó: se descarta con motivo y queda en el historial.
   */
  async resolveUnclear(input: {
    opportunityId: string; paid: boolean; note?: string; actorEmail: string; isCoordinator: boolean;
  }) {
    const note = input.note?.trim();
    if (!input.paid && !note) throw new BadRequestException('Escribe el motivo');
    const gone = () => new ConflictException('Este pago ya no está por confirmar. Actualiza la ficha.');
    const issue = (await this.reconciliation()).find(row => row.opportunity_id === input.opportunityId && row.with_advisor);
    if (!issue) throw gone();
    try {
      return await this.prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(20261219::integer, hashtext(${`pago:${input.opportunityId}`}))`;
        const opp = await tx.educacionOpportunity.findUniqueOrThrow({ where: { id: input.opportunityId } });
        const actor = input.actorEmail.trim().toLowerCase();
        if (!input.isCoordinator && ![opp.advisorEmail?.toLowerCase(), opp.nextActionOwnerEmail?.toLowerCase()].includes(actor)) {
          throw new ForbiddenException('Solo el asesor del ciclo puede aclarar este pago');
        }
        if (Boolean(opp.closedAt) !== issue.closed) throw gone();
        if (input.paid && opp.closedAt && await tx.educacionOpportunity.count({
          where: { personId: opp.personId, category: opp.category, closedAt: null },
        })) throw new ConflictException('El cliente ya tiene otro ciclo abierto en este programa. Reporta el pago ahí y marca este como «No pagó».');
        if (issue.sale_id) {
          const changed = await tx.educacionSale.updateMany({
            where: { id: issue.sale_id, status: 'open', paymentReports: { none: {} }, applications: { none: {} }, allocations: { none: {} } },
            // Abierto y sin pagar: la venta se conserva sin la operación, para poder reportar otro pago.
            data: input.paid ? { opportunityId: opp.id }
              : opp.closedAt ? { status: 'cancelled' } : { opportunityId: opp.id, reportedTxnCode: null, reportedMethod: null },
          });
          if (!changed.count) throw gone();
        }
        const reopens = input.paid && opp.closedAt;
        const stepsBack = !input.paid && !opp.closedAt && normalizeEducacionStage(opp.stageSlug) === 'pago_reportado';
        const sale = [issue.code && `operación ${issue.code}`, issue.amount != null && `S/ ${issue.amount.toFixed(2)}`].filter(Boolean).join(' · ');
        const text = [input.paid ? 'El cliente sí pagó' : 'Pago descartado', sale, note].filter(Boolean).join(' · ');
        await tx.educacionOpportunity.update({ where: { id: opp.id }, data: {
          ...(input.paid ? {} : { paymentReviewPending: false }),
          ...(reopens ? {
            closedAt: null, closeReason: null, nextActionOwnerEmail: opp.advisorEmail,
            // Sin esto el cierre por inactividad lo volvería a cerrar esta noche.
            lastInteractionAt: new Date(), inactivitySide: 'team',
          } : {}),
          ...(reopens || stepsBack ? {
            stageSlug: 'promesa_de_compra', stageChangeActor: actor, stageChangeSource: 'mali_one', stageChangeNote: text,
          } : {}),
          // Si cambia la etapa, el historial ya guarda la nota.
          ...(input.paid || stepsBack ? {} : { activities: { create: {
            waCycleId: opp.waCycleId, channel: 'observation', result: 'observation', occurredAt: new Date(), actorEmail: actor,
            externalSystem: 'mali_one', notes: text,
            payload: { stage: normalizeEducacionStage(opp.stageSlug), from: 'pago_por_confirmar' },
          } } }),
        } });
        return { opportunity_id: opp.id, reopened: Boolean(reopens) };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('El cliente ya tiene otro ciclo u otra venta abierta con estos datos.');
      }
      throw error;
    }
  }

  async listCaja(status: 'pending' | 'confirmed' | 'observed' | 'all' = 'pending', filters: {
    page?: number; limit?: number; q?: string; from?: string; to?: string;
  } = {}) {
    const limit = filters.limit && [25, 50, 100].includes(filters.limit) ? filters.limit : 25;
    const start = (value: string) => {
      const date = new Date(value + 'T00:00:00-05:00');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
        throw new BadRequestException('Fecha de reporte inválida');
      }
      return date;
    };
    const from = filters.from ? start(filters.from) : undefined;
    const to = filters.to ? start(filters.to) : undefined;
    if (from && to && from > to) throw new BadRequestException('La fecha inicial debe ser anterior o igual a la final');
    const where: Prisma.EducacionPaymentReportWhereInput = {};
    if (from || to) where.createdAt = { gte: from, lt: to && new Date(to.getTime() + 86400000) };
    const q = filters.q?.trim().slice(0, 120);
    const words = searchWords(q);
    if (q && words.length) {
      const contains = (value: string) => ({ contains: value, mode: 'insensitive' as const });
      where.OR = [
        { reportedTxnCode: contains(q) },
        { invoiceRuc: contains(q) }, { invoiceName: contains(q) },
        { sale: { applications: { some: { reversedAt: null, receiptNumber: contains(q) } } } },
        { sale: { opportunity: cycleSearch(words) } },
        { sale: { opportunityId: null, AND: words.map(word => ({ searchText: { contains: word } })) } },
      ];
    }
    const issues = (await this.reconciliation()).filter(issue => {
      const text = plain([issue.person, issue.document_id, issue.code, issue.search].join(' '));
      const date = new Date(issue.date);
      return issue.with_advisor && words.every(word => text.includes(word)) && (!from || date >= from)
        && (!to || date.getTime() < to.getTime() + 86400000);
    });
    const groups = await this.prisma.educacionPaymentReport.groupBy({ by: ['status'], where, _count: { _all: true } });
    const counts = { pending: 0, confirmed: 0, observed: 0, all: 0 };
    for (const group of groups) {
      counts.all += group._count._all;
      if (group.status === 'pending' || group.status === 'confirmed' || group.status === 'observed') {
        counts[group.status] = group._count._all;
      }
    }
    const reportTotal = counts[status];
    counts.observed += issues.length;
    counts.all += issues.length;
    const total = counts[status];
    const page = Math.min(Math.max(1, Math.trunc(filters.page || 1)), Math.max(1, Math.ceil(total / limit)));
    const reports = await this.prisma.educacionPaymentReport.findMany({
      where: status === 'all' ? where : { ...where, status },
      include: {
        proof: { select: { reportId: true } },
        sale: {
          include: {
            items: true,
            allocations: { include: { pool: true } },
            applications: { where: { reversedAt: null } },
            opportunity: { include: { person: true, beneficiary: true } },
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit, take: limit,
    });
    // Reportes cuya venta no tiene opportunityId (espejo WA): cargar por report.opportunityId.
    const missingOppIds = [...new Set(
      reports.filter(r => !r.sale.opportunity).map(r => r.opportunityId),
    )];
    const orphanOpps = missingOppIds.length
      ? await this.prisma.educacionOpportunity.findMany({
        where: { id: { in: missingOppIds } },
        include: { person: true, beneficiary: true },
      })
      : [];
    const oppById = new Map(orphanOpps.map(o => [o.id, o]));

    const pendingOrAll = status === 'pending' || status === 'all';
    const hitsByCode = new Map<string, TreasuryHit[]>();
    if (pendingOrAll) {
      for (const code of new Set(reports.flatMap(r =>
        r.status === 'pending' && r.reportedTxnCode ? [r.reportedTxnCode] : []))) {
        hitsByCode.set(code, await this.lookupExact(code));
      }
    }
    const allHits = [...hitsByCode.values()].flat();
    const used = allHits.length ? await this.prisma.educacionPaymentApplication.groupBy({
      by: ['provider', 'providerPaymentId'],
      where: { reversedAt: null, providerPaymentId: { in: allHits.map(hit => hit.providerPaymentId) } },
      _sum: { amountApplied: true },
    }) : [];
    const usedOf = (hit: TreasuryHit) => Number(used.find(row =>
      row.provider === hit.provider && row.providerPaymentId === hit.providerPaymentId)?._sum.amountApplied ?? 0);
    const personOf = (p: { id: string; name: string | null; lastName: string | null; phone: string | null; email: string | null; documentId: string | null }) =>
      ({ id: p.id, name: p.name, last_name: p.lastName, phone: p.phone, email: p.email, document_id: p.documentId });

    return {
      page, limit, counts, total,
      /** Van después de los reportes, en la misma paginación. */
      issues: status === 'observed' || status === 'all'
        ? issues.slice(Math.max(0, (page - 1) * limit - reportTotal), Math.max(0, page * limit - reportTotal)) : [],
      items: reports.flatMap(report => {
        const sale = report.sale;
        const row = sale.opportunity ?? oppById.get(report.opportunityId) ?? null;
        if (!row) return [];
        const applied = sum(sale.applications);
        const agreed = Number(sale.amountAgreed);
        const code = report.reportedTxnCode ?? null;
        const share = sale.allocations.find(a => a.pool.status === 'family' && a.pool.transactionCode === code);
        const item = (report.soldItem as unknown as typeof sale.items[number] | null) ?? sale.items[0] ?? null;
        const reportAmount = Number(report.amount);
        return [{
          report_id: report.id,
          application_id: report.applicationId,
          report_status: report.status,
          receipt_type: report.receiptType, invoice_ruc: report.invoiceRuc, invoice_name: report.invoiceName,
          caja_note: report.cajaNote, oferta_codigo: report.ofertaCodigo,
          receipt_number: sale.applications.find(a => a.id === report.applicationId)?.receiptNumber ?? null,
          /** Fecha de boleteo: la pone el sistema al validar Caja. */
          billed_at: sale.applications.find(a => a.id === report.applicationId)?.validatedAt.toISOString() ?? null,
          opportunity_id: row.id,
          sale_id: sale.id,
          reported_at: report.createdAt.toISOString(),
          stage_slug: normalizeEducacionStage(row.stageSlug),
          closed: Boolean(row.closedAt),
          category: row.category,
          interest_course: row.interestCourse,
          interest_sede: row.interestSede,
          advisor_email: row.advisorEmail,
          person: personOf(row.person),
          beneficiary: row.beneficiary ? personOf(row.beneficiary) : null,
          missing_fields: missingSaleData(row.person, row.beneficiary),
          item: item ? {
            catalog_ref: item.catalogRef, label: item.label, version: item.version,
            modality: item.modality, schedule: item.schedule, sede: item.sede,
          } : null,
          /** Carrito: los demás cursos de este pago (Caja confirma todos). */
          extra_items: ((report.soldItems as unknown as Array<typeof sale.items[number]> | null) ?? []).slice(1).map(extra => ({
            catalog_ref: extra.catalogRef, label: extra.label, version: extra.version,
            modality: extra.modality, schedule: extra.schedule, sede: extra.sede,
          })),
          currency: sale.currency ?? 'PEN',
          amount_agreed: agreed,
          amount_applied: applied,
          balance: Math.max(0, agreed - applied),
          report_amount: reportAmount,
          family_share: share ? { amount: Number(share.amount), total: Number(share.pool.amountTotal) } : null,
          reported_txn_code: code,
          reported_method: report.reportedMethod ?? null,
          without_treasury_note: report.notes ?? null,
          has_proof: Boolean(report.proof),
          proof_url: report.proofUrl ?? null,
          observed_note: report.observedNote ?? null,
          candidates: report.status === 'pending'
            ? (code ? hitsByCode.get(code) ?? [] : []).map(hit => ({
              provider: hit.provider,
              provider_payment_id: hit.providerPaymentId,
              transaction_code: hit.transactionCode,
              amount: hit.amount,
              currency: hit.currency,
              status: hit.status,
              settlement_kind: classifyTreasurySettlementStatus(hit.status),
              available: Number((hit.amount - usedOf(hit)).toFixed(2)),
              customer_name: hit.customerName,
              transacted_at: hit.transactedAt?.toISOString() ?? null,
            }))
            : [],
        }];
      }),
    };
  }

  private async lookupExact(code: string): Promise<TreasuryHit[]> {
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
        customerName: p.customerName,
        transactedAt: p.transactedAt,
      })),
      ...paycash.map((p) => ({
        provider: 'paycash' as const,
        providerPaymentId: p.id,
        transactionCode: p.cip,
        amount: Number(p.amount),
        currency: String(p.currency),
        status: p.status,
        customerName: null,
        transactedAt: p.paidAt ?? p.purchasedAt,
      })),
      ...mp.map((p) => ({
        provider: 'mercadopago' as const,
        providerPaymentId: p.id,
        transactionCode: p.externalReference || p.paymentId,
        amount: Number(p.grossAmount),
        currency: String(p.currency || 'PEN'),
        status: p.status,
        customerName: p.payerName,
        transactedAt: p.createdAtMp,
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
    const total = allocations.reduce((s, a) => s + a.amount, 0);
    if (allocations.length && total > input.amountTotal + 0.009) {
      throw new BadRequestException('La suma asignada supera el importe recibido');
    }

    return this.prisma.$transaction(async (tx) => {
      if ((await tx.educacionPaymentPool.findUnique({ where: { transactionCode: code } }))?.status === 'family') {
        throw new ConflictException('Operación con reparto familiar');
      }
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

      const status = Math.abs(total - input.amountTotal) < 0.02
        ? 'allocated'
        : 'partial';
      await tx.educacionPaymentPool.update({
        where: { id: pool.id },
        data: { status },
      });

      return { pool_id: pool.id, status, allocated: total };
    });
  }

  /**
   * Caja valida un pago reportado: pago + datos completos + N° de comprobante = «Venta exitosa».
   * El primer pago validado cierra el ciclo; el saldo queda en la venta y cada cuota lleva su comprobante.
   * Con operación de Treasury se controla estado, moneda y remanente; «sin_operacion» solo para pagos
   * reportados sin Treasury (permisivo mientras faltan fuentes).
   */
  async confirmByCaja(input: {
    saleId: string;
    /** Reporte concreto a validar; si falta, toma el pending más antiguo de la venta. */
    reportId?: string;
    provider: CajaProvider;
    providerPaymentId?: string;
    amountApplied: number;
    receiptNumber: string;
    /** Obligatoria sin Treasury; con Treasury se toma de la operación. */
    paidAt?: Date;
    item: SoldItem;
    /** Carrito: los demás cursos del mismo pago. */
    extraItems?: SoldItem[];
    actorEmail: string;
  }) {
    if (!(input.amountApplied > 0)) {
      throw new BadRequestException('amountApplied debe ser > 0');
    }
    const receiptNumber = input.receiptNumber?.trim().toUpperCase();
    if (!receiptNumber || receiptNumber.length < 3) throw new BadRequestException('Indica el N° de comprobante');
    const item = await this.soldItem(input.item);
    const extras = await Promise.all((input.extraItems ?? []).map(extra => this.soldItem(extra)));
    const withTreasury = input.provider !== SIN_OPERACION;
    if (!withTreasury && !input.paidAt) throw new BadRequestException('Indica la fecha de pago');
    const operationId = withTreasury ? input.providerPaymentId?.trim() : `${SIN_OPERACION}:${randomUUID()}`;
    if (!operationId) throw new BadRequestException('Elige la operación de Treasury');
    let providerPaymentId: string = operationId;

    const treasury = withTreasury
      ? await this.loadTreasuryOperation(input.provider as Exclude<CajaProvider, typeof SIN_OPERACION>, providerPaymentId)
      : null;
    if (withTreasury && !treasury) {
      throw new NotFoundException('Operación Treasury no encontrada');
    }
    if (treasury) {
      const kind = classifyTreasurySettlementStatus(treasury.status);
      if (kind === 'negative' || kind === 'unknown') {
        throw new BadRequestException(
          `Operación Treasury en estado no confirmable («${treasury.status}»)`,
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      // Bloqueo de concurrencia: venta + aplicaciones del mismo depósito.
      await tx.$queryRaw`
        SELECT id FROM "EducacionSale" WHERE id = ${input.saleId} FOR UPDATE`;
      await tx.$queryRaw`
        SELECT id FROM "EducacionPaymentApplication"
        WHERE provider = ${input.provider}
          AND "providerPaymentId" = ${providerPaymentId}
          AND "reversedAt" IS NULL
        FOR UPDATE`;

      const sale = await tx.educacionSale.findUnique({
        where: { id: input.saleId },
        include: {
          applications: { where: { reversedAt: null } },
          allocations: { include: { pool: true } },
          paymentReports: { where: { status: 'pending' }, orderBy: { createdAt: 'asc' } },
        },
      });
      if (!sale) throw new NotFoundException('Venta no encontrada');
      const report = input.reportId
        ? sale.paymentReports.find(r => r.id === input.reportId) ?? null
        : sale.paymentReports[0] ?? null;
      if (!report) throw new ConflictException('Este reporte ya no está pendiente de Caja');
      if (!sale.opportunityId || report.opportunityId !== sale.opportunityId) {
        throw new ConflictException('El reporte y la venta requieren conciliación en Caja.');
      }
      const reportCode = report?.reportedTxnCode ?? sale.reportedTxnCode;
      const reportMethod = report?.reportedMethod ?? sale.reportedMethod;
      const share = sale.allocations.find(a => a.pool.status === 'family' && a.pool.transactionCode === reportCode);
      if (!share && treasury && await tx.educacionPaymentPool.count({
        where: { transactionCode: { in: treasury.codes.filter((code): code is string => Boolean(code)) }, status: 'family' },
      })) throw new BadRequestException('Esta operación está reservada para otro reparto familiar');
      if (share) {
        // Sin Tesorería, los alumnos del pago comparten una misma operación: así aceptan un solo comprobante.
        if (!treasury) providerPaymentId = `${SIN_OPERACION}:${share.poolId}`;
        const started = await tx.educacionPaymentAllocation.count({ where: { poolId: share.poolId, confirmedByCaja: true } });
        if (!share.amount.equals(input.amountApplied) || (treasury && !share.pool.amountTotal.equals(treasury.amount)) ||
            (started && (share.pool.providerPaymentId !== providerPaymentId || share.pool.provider !== input.provider))) {
          throw new BadRequestException('La operación y el importe deben coincidir con el reparto familiar');
        }
        await tx.educacionPaymentPool.update({ where: { id: share.poolId },
          data: { provider: input.provider, providerPaymentId } });
        await tx.educacionPaymentAllocation.update({ where: { id: share.id },
          data: { confirmedByCaja: true, confirmedAt: new Date(), confirmedByEmail: input.actorEmail } });
      }
      if (treasury && reportCode && !treasury.codes.some(code => code?.trim().toLowerCase() === reportCode.trim().toLowerCase())) {
        throw new BadRequestException(`La operación elegida no es la reportada (${reportCode}). Obsérvalo para que el asesor la corrija`);
      }
      // Un comprobante puede cubrir varias matrículas del mismo depósito; fuera de eso no se repite.
      if (await tx.educacionPaymentApplication.findFirst({
        where: { receiptNumber, reversedAt: null, NOT: { provider: input.provider, providerPaymentId } }, select: { id: true },
      })) throw new ConflictException(`El comprobante ${receiptNumber} ya está registrado en otro pago`);
      if (!withTreasury && !reportMethod) {
        throw new BadRequestException('Este pago se reportó con código: elige su operación de Treasury u obsérvalo');
      }
      const opp = sale.opportunityId
        ? await tx.educacionOpportunity.findUnique({
            where: { id: sale.opportunityId }, include: { person: true, beneficiary: true },
          })
        : null;
      if (!opp || (opp.closedAt && opp.closeReason !== 'venta_exitosa')
        || (sale.waCycleId && opp.waCycleId && sale.waCycleId !== opp.waCycleId)
        || (sale.waContactId && opp.waContactId && sale.waContactId !== opp.waContactId)) {
        throw new ConflictException('El ciclo requiere conciliación en Caja.');
      }
      if (opp) {
        const missing = missingSaleData(opp.person, opp.beneficiary);
        if (missing.length) throw missingDataError(missing, 'Obsérvalo para que el asesor los complete.');
      }
      if (sale.distributionPending) {
        throw new BadRequestException(
          'Depósito con distribución pendiente; confirma el reparto antes de validar',
        );
      }
      if (treasury && treasury.currency.toUpperCase() !== (sale.currency || 'PEN').toUpperCase()) {
        throw new BadRequestException('La moneda no coincide con Treasury');
      }

      const already = sale.applications.find(
        (a) => a.provider === input.provider && a.providerPaymentId === providerPaymentId,
      );
      if (already) {
        throw new BadRequestException('Esta operación ya está aplicada a esta venta');
      }

      let depositRemaining: number | null = null;
      if (treasury) {
        const depositApplied = await tx.educacionPaymentApplication.aggregate({
          where: {
            provider: input.provider,
            providerPaymentId,
            reversedAt: null,
          },
          _sum: { amountApplied: true },
        });
        depositRemaining = Number(treasury.amount) - Number(depositApplied._sum.amountApplied ?? 0);
        if (input.amountApplied > depositRemaining + 0.009) {
          throw new BadRequestException(
            `El importe supera el remanente del depósito (disponible ${depositRemaining.toFixed(2)})`,
          );
        }
      }

      const next = sum(sale.applications) + input.amountApplied;
      const agreed = Number(sale.amountAgreed);
      if (next > agreed + 0.009) {
        throw new BadRequestException('El importe aplicado supera el saldo de la venta');
      }

      const transactionCode = treasury?.transactionCode ?? reportCode ?? 'SIN-OPERACION';
      const application = await tx.educacionPaymentApplication.create({
        data: {
          saleId: sale.id,
          provider: input.provider,
          providerPaymentId,
          transactionCode,
          amountApplied: new Prisma.Decimal(input.amountApplied),
          currency: sale.currency,
          validatedByEmail: input.actorEmail,
          receiptNumber,
          paidAt: treasury?.transactedAt ?? input.paidAt ?? null,
          method: withTreasury ? input.provider : reportMethod,
        },
      });
      if (report) {
        await tx.educacionPaymentReport.update({
          where: { id: report.id, status: 'pending' },
          data: {
            status: 'confirmed', soldItem: item, soldItems: extras.length ? [item, ...extras] : Prisma.DbNull,
            confirmedAt: new Date(), applicationId: application.id,
          },
        });
      }
      const remainingPending = await tx.educacionPaymentReport.count({
        where: { saleId: sale.id, status: 'pending' },
      });
      const observed = await tx.educacionPaymentReport.count({ where: { saleId: sale.id, status: 'observed' } });
      // Una venta de un curso se corrige entera; con carrito (o ya con varios cursos) se actualiza curso por curso.
      if (!extras.length && await tx.educacionSaleItem.count({ where: { saleId: sale.id } }) <= 1) {
        const items = await tx.educacionSaleItem.updateMany({ where: { saleId: sale.id }, data: item });
        if (!items.count) await tx.educacionSaleItem.create({ data: { ...item, saleId: sale.id, amount: sale.amountAgreed } });
      } else {
        await syncCartItems(tx, sale.id, [item, ...extras], Number(sale.amountAgreed));
      }

      const paymentStatus = next >= agreed - 0.009 ? 'pagado' : 'parcial';
      let closedAsWon = false;
      if (opp && !opp.closedAt) {
        await tx.educacionOpportunity.update({
          where: { id: opp.id },
          data: {
            stageSlug: 'venta_exitosa',
            stageChangeActor: input.actorEmail,
            stageChangeSource: 'mali_one',
            closeReason: 'venta_exitosa',
            closedAt: new Date(),
            paymentReviewPending: remainingPending > 0,
            ...(observed ? { nextActionType: 'observacion_caja', inactivitySide: 'team' } : {
              nextActionType: null, nextActionAt: null, nextActionOwnerEmail: null,
              inactivitySide: remainingPending > 0 ? 'caja' : null,
            }),
          },
        });
        closedAsWon = true;
      } else if (opp) {
        // Cuota posterior: baja de Caja solo si no quedan otros reportes.
        await tx.educacionOpportunity.update({
          where: { id: opp.id },
          data: { paymentReviewPending: remainingPending > 0 },
        });
      }

      const updatedSale = await tx.educacionSale.update({
        where: { id: sale.id },
        data: { paymentStatus, reportedTxnCode: transactionCode, status: 'won', billingStatus: 'boleteado' },
        include: { items: true, applications: { orderBy: { createdAt: 'desc' } } },
      });

      return {
        sale: updatedSale,
        report_id: report?.id ?? null,
        closed_as_venta_exitosa: closedAsWon,
        payment_status: paymentStatus,
        deposit_remaining: depositRemaining == null ? null : Number((depositRemaining - input.amountApplied).toFixed(2)),
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async observedPayments(opportunityId: string) {
    const reports = await this.prisma.educacionPaymentReport.findMany({
      where: { opportunityId, status: 'observed' }, orderBy: { createdAt: 'asc' },
    });
    return reports.map(r => ({ id: r.id, code: r.reportedTxnCode, amount: Number(r.amount),
      method: r.reportedMethod, note: r.observedNote, item: r.soldItem,
      items: r.soldItems ?? (r.soldItem ? [r.soldItem] : []) }));
  }

  async proof(reportId: string) {
    const proof = await this.prisma.educacionPaymentProof.findUnique({ where: { reportId } });
    if (!proof) throw new NotFoundException('Comprobante no encontrado');
    return { image: `data:${proof.mime};base64,${Buffer.from(proof.image).toString('base64')}` };
  }

  /** Caja observa un reporte: vuelve al asesor; otros pending del ciclo siguen en Caja. */
  async observeByCaja(input: { opportunityId: string; note: string; actorEmail: string; reportId?: string }) {
    const note = input.note.trim();
    if (!note) throw new BadRequestException('Escribe la observación');
    const opp = await this.prisma.educacionOpportunity.findUnique({ where: { id: input.opportunityId } });
    if (!opp) throw new NotFoundException('Oportunidad no encontrada');
    const report = input.reportId
      ? await this.prisma.educacionPaymentReport.findFirst({
        where: { id: input.reportId, opportunityId: opp.id, status: 'pending' },
      })
      : await this.prisma.educacionPaymentReport.findFirst({
        where: { opportunityId: opp.id, status: 'pending' }, orderBy: { createdAt: 'asc' },
      });
    if (!report) throw new ConflictException('Este pago ya no está pendiente de Caja');
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "EducacionSale" WHERE id = ${report.saleId} FOR UPDATE`;
      const changed = await tx.educacionPaymentReport.updateMany({
        where: { id: report.id, status: 'pending' },
        data: { status: 'observed', observedNote: note, observedAt: new Date() },
      });
      if (!changed.count) throw new ConflictException('Este pago ya no está pendiente de Caja');
      const remaining = await tx.educacionPaymentReport.count({
        where: { opportunityId: opp.id, status: 'pending' },
      });
      await tx.educacionOpportunity.update({
        where: { id: opp.id },
        data: {
          paymentReviewPending: remaining > 0,
          inactivitySide: 'team',
          nextActionType: 'observacion_caja',
          nextActionAt: new Date(),
          nextActionOwnerEmail: opp.nextActionOwnerEmail ?? opp.advisorEmail,
        },
      });
      await tx.educacionCrmActivity.create({
        data: {
          opportunityId: opp.id,
          waCycleId: opp.waCycleId,
          channel: 'observation',
          result: 'observation',
          occurredAt: new Date(),
          actorEmail: input.actorEmail,
          notes: `Caja: ${note}`,
          externalSystem: 'mali_one',
          payload: { stage: normalizeEducacionStage(opp.stageSlug), from: 'caja', report_id: report?.id ?? null },
        },
      });
      return { opportunity_id: opp.id, report_id: report?.id ?? null, observed: true };
    });
  }

  /** Oferta vigente de SIGE con vacantes: da el curso, el horario (edad · días) y la sede de lo vendido. */
  private async saleOffer(id: string) {
    const row = await this.prisma.educacionCatalogOferta.findUnique({
      where: { id },
      include: { curso: { select: { codigo: true, area: { select: { codigo: true } } } }, sede: { select: { nombre: true, slug: true } } },
    });
    if (!row?.vigente || !row.cursoId) throw new BadRequestException('El horario ya no está vigente. Vuelve a elegirlo.');
    if (row.libres <= 0) throw new BadRequestException('El horario ya no tiene vacantes');
    return {
      id: row.id,
      codigo: ofertaCodigo({ linea: row.curso?.area?.codigo, curso: row.curso?.codigo, sedeSlug: row.sede?.slug, fechaInicio: row.fechaInicio }),
      item: {
        catalogRef: `curso:${row.cursoId}`,
        schedule: [row.edad, row.horario, row.periodo].filter(Boolean).join(' · '),
        sede: row.sede?.nombre ?? row.sedeNombre,
      },
    };
  }

  /** Lo vendido debe existir en el catálogo: programa para Extensión Profesional, curso para el resto. */
  private async soldItem(input: SoldItem) {
    const [kind, id] = String(input?.catalogRef ?? '').split(':');
    const found = kind === 'programa'
      ? await this.prisma.educacionCatalogPrograma.findUnique({ where: { id: id ?? '' }, select: { nombre: true } })
      : kind === 'curso'
        ? await this.prisma.educacionCatalogCurso.findUnique({ where: { id: id ?? '' }, select: { nombre: true } })
        : null;
    if (!found) throw new BadRequestException('Elige el programa o curso vendido del catálogo');
    const text = (value?: string | null) => value?.trim() || null;
    return {
      catalogRef: `${kind}:${id}`,
      label: found.nombre,
      version: text(input.version),
      modality: text(input.modality),
      schedule: text(input.schedule),
      sede: text(input.sede),
    };
  }

  private async loadTreasuryOperation(
    provider: 'niubiz' | 'paycash' | 'mercadopago',
    providerPaymentId: string,
  ): Promise<{
    amount: number;
    currency: string;
    status: string;
    transactionCode: string;
    /** Códigos con los que se puede reportar (los mismos que busca lookupExact). */
    codes: Array<string | null>;
    transactedAt: Date | null;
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
        codes: [row.transactionCode],
        transactedAt: row.transactedAt,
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
        codes: [row.cip],
        transactedAt: row.paidAt ?? row.purchasedAt,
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
      codes: [row.externalReference, row.paymentId],
      transactedAt: row.createdAtMp,
    };
  }
}

/**
 * Carrito confirmado: un ítem de venta por curso. Reusa los que ya existen (por curso o sin curso aún) y crea los que faltan.
 * shortcut: el precio por curso no se pide; el importe de la venta se reparte en partes iguales entre sus cursos. Pedirlo si la boleta lo necesita.
 */
async function syncCartItems(tx: Prisma.TransactionClient, saleId: string, items: Array<{
  catalogRef: string; label: string; version: string | null; modality: string | null; schedule: string | null; sede: string | null;
}>, total: number) {
  const existing = await tx.educacionSaleItem.findMany({ where: { saleId }, orderBy: { id: 'asc' } });
  const free = [...existing];
  for (const item of items) {
    const match = free.findIndex(row => row.catalogRef === item.catalogRef && row.schedule === item.schedule);
    const reuse = match >= 0 ? match : free.findIndex(row => !row.catalogRef);
    const row = reuse >= 0 ? free.splice(reuse, 1)[0] : null;
    if (row) await tx.educacionSaleItem.update({ where: { id: row.id }, data: item });
    else await tx.educacionSaleItem.create({ data: { ...item, saleId, amount: 0 } });
  }
  const all = await tx.educacionSaleItem.findMany({ where: { saleId }, orderBy: { id: 'asc' }, select: { id: true } });
  const shares = cartShares(total, all.length);
  for (const [index, row] of all.entries()) {
    await tx.educacionSaleItem.update({ where: { id: row.id }, data: { amount: new Prisma.Decimal(shares[index]) } });
  }
}
