import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsObject, IsOptional, IsString, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { DOCUMENT_TYPES, GENDERS } from '@mali-one/shared';
import { Public } from '../../core/guards/public.decorator';
import { EducacionSaleService } from './educacion-sale.service';
import { CatalogEducacionService } from '../catalog-educacion/catalog-educacion.service';
import { SigeOfertasService } from '../catalog-educacion/sige-ofertas.service';
import { duplicateNotice } from './educacion-duplicates';
import { EducacionFamilyService } from './educacion-family.service';
import { AssociatePaymentBody, newParticipant, ParticipantBody, SaleLineBody, SoldItemBody } from './crm-educacion.controller';
import { EducacionPaymentFlowService } from './educacion-payment-flow.service';
import { EducacionOpportunityService } from './prospectia/educacion-opportunity.service';
import { EducacionChannelEventService } from './educacion-channel-event.service';
import { EducacionChannelApplyService } from './educacion-channel-apply.service';
import { EducacionIntakeService } from './educacion-intake.service';
import { EducacionWaStageSyncService } from './educacion-wa-stage-sync.service';
import { EducacionCycleService } from './educacion-cycle.service';

class WaContactSnapshot {
  @IsOptional() @IsString() @MaxLength(150) name?: string;
  @IsOptional() @IsString() @MaxLength(150) lastName?: string;
  @IsOptional() @IsString() @MaxLength(180) email?: string;
  @IsOptional() @IsString() @MaxLength(20) documentId?: string;
}

class CompletePaymentDataBody extends WaContactSnapshot {
  @IsInt() @Min(1) waCycleId!: number;
  @IsString() @MaxLength(120) participantId!: string;
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
  @IsOptional() @IsEmail() @MaxLength(180) declare email?: string;
  @IsOptional() @IsIn(Object.keys(DOCUMENT_TYPES)) documentType?: string;
  @IsOptional() @IsIn(Object.keys(GENDERS)) gender?: string;
}

class PaymentOptionsBody extends ParticipantBody {
  @IsInt() @Min(1) waCycleId!: number;
  @IsOptional() @IsString() actorEmail?: string;
  /** Solo los horarios de Cursos de Arte de esa sede (copia de SIGE). */
  @IsOptional() @IsString() @MaxLength(64) sede_id?: string;
}

class InternalAssociateBody extends AssociatePaymentBody {
  @IsOptional() @IsString() @MaxLength(120) correctedFromId?: string;
  @IsOptional() @IsString() @MaxLength(11200000) proofImage?: string;
  @IsOptional() @ValidateNested() @Type(() => SoldItemBody) item?: SoldItemBody;
  /** Carrito: varios horarios de una sede en un mismo pago. */
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => SaleLineBody) lines?: SaleLineBody[];
  @IsOptional() @IsString() @MaxLength(120) participantId?: string;
  @IsOptional() @IsString() @MaxLength(200) actorEmail?: string;
  /** Datos del contacto en mali-whatsapp para completar los vacíos en ONE. */
  @IsOptional() @ValidateNested() @Type(() => WaContactSnapshot) contact?: WaContactSnapshot;
}

class InternalLinkCycleBody {
  @IsOptional() @IsString() @MaxLength(40) category?: string;
  @IsInt() @Min(1) waCycleId!: number;
  @IsOptional() @IsInt() @Min(1) waContactId?: number;
  @IsOptional() @IsString() @MaxLength(32) phone?: string;
  @IsOptional() @IsEmail() @MaxLength(255) email?: string;
  /** BSUID de WhatsApp (contactos con @usuario pueden no tener teléfono). */
  @IsOptional() @IsString() @MaxLength(132) waUserId?: string;
  @IsOptional() @IsString() @MaxLength(100) waUsername?: string;
  @IsOptional() @IsString() @MaxLength(32) documentId?: string;
  @IsOptional() @IsBoolean() markInbound?: boolean;
}

class InternalChannelEventBody {
  @IsString() @MaxLength(120) eventId!: string;
  @IsString() @MaxLength(80) eventType!: string;
  @IsOptional() @IsString() @MaxLength(40) occurredAt?: string;
  @IsOptional() @IsObject() payload?: Record<string, unknown>;
}

class InternalAssignByWaBody {
  @IsEmail() advisor_email!: string;
  @IsEmail() actor_email!: string;
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
  /** Claim del asesor: falla si ONE ya tiene titular. */
  @IsOptional() @IsBoolean() claim_only?: boolean;
}

/**
 * Lookup/asociación de pagos + link ciclo↔oportunidad Prospectia para mali-whatsapp.
 * Auth: `x-crm-educacion-service-token` o Bearer = CRM_EDUCACION_SERVICE_TOKEN.
 */
@Controller('crm-educacion/internal')
export class CrmEducacionInternalController {
  constructor(
    private readonly sales: EducacionSaleService,
    private readonly opportunities: EducacionOpportunityService,
    private readonly channelEvents: EducacionChannelEventService,
    private readonly channelApply: EducacionChannelApplyService,
    private readonly intake: EducacionIntakeService,
    private readonly waStageSync: EducacionWaStageSyncService,
    private readonly paymentFlow: EducacionPaymentFlowService,
    private readonly config: ConfigService,
    private readonly cycles: EducacionCycleService,
    private readonly catalog: CatalogEducacionService,
    private readonly families: EducacionFamilyService,
    private readonly sigeOfertas: SigeOfertasService,
  ) {}

  private assertServiceToken(headerToken?: string, authorization?: string): void {
    const expected = String(
      this.config.get('CRM_EDUCACION_SERVICE_TOKEN') ?? '',
    ).trim();
    if (!expected) {
      throw new UnauthorizedException('CRM_EDUCACION_SERVICE_TOKEN no configurado');
    }
    const bearer = String(authorization ?? '')
      .trim()
      .toLowerCase()
      .startsWith('bearer ')
      ? String(authorization).trim().slice(7).trim()
      : '';
    const provided = String(headerToken ?? '').trim() || bearer;
    if (provided !== expected) {
      throw new UnauthorizedException('Token de servicio inválido');
    }
  }

  @Public()
  @Get('payments/lookup')
  lookup(
    @Query('code') code: string,
    @Query('provider') provider: string | undefined,
    @Headers('x-crm-educacion-service-token') headerToken?: string,
    @Headers('authorization') authorization?: string,
  ) {
    this.assertServiceToken(headerToken, authorization);
    const p = String(provider ?? 'all').trim().toLowerCase();
    const allowed = ['all', 'niubiz', 'paycash', 'mercadopago'] as const;
    const selected = (allowed as readonly string[]).includes(p)
      ? (p as (typeof allowed)[number])
      : 'all';
    return this.sales.lookupTransaction(code, selected);
  }

  @Public()
  @Post('payments/complete')
  completePaymentData(
    @Body() body: CompletePaymentDataBody,
    @Headers('x-crm-educacion-service-token') headerToken?: string,
    @Headers('authorization') authorization?: string,
  ) {
    this.assertServiceToken(headerToken, authorization);
    return this.paymentFlow.completePaymentData(body);
  }

  @Public()
  @Post('payments/options')
  async paymentOptions(@Body() body: PaymentOptionsBody,
    @Headers('x-crm-educacion-service-token') token?: string) {
    this.assertServiceToken(token);
    if (body.sede_id) return this.sigeOfertas.list({ sedeId: body.sede_id });
    const cycle = await this.cycles.summaryForWaCycle(body.waCycleId);
    if (!cycle) throw new UnauthorizedException('Ciclo de ONE no disponible');
    const { members, duplicates } = await this.families.family(cycle.payment_data.contactId);
    if (body.person_id || body.same_as_contact || body.person) {
      if (body.person_id && !members.some(m => m.id === body.person_id)) throw new UnauthorizedException();
      return this.families.setParticipant(cycle.opportunity_id, {
        sameAsContact: body.same_as_contact, personId: body.person_id,
        person: newParticipant(body.person),
      }, body.actorEmail || 'mali-whatsapp@system');
    }
    return { ...await this.catalog.saleOptions(), observed: await this.paymentFlow.observedPayments(cycle.opportunity_id),
      contactId: cycle.payment_data.contactId,
      duplicate_notice: duplicateNotice(duplicates, cycle.category),
      members: members.map(m => ({ id: m.id, name: [m.name, m.last_name].filter(Boolean).join(' ') })) };
  }

  @Public()
  @Post('payments/associate')
  associate(
    @Body() body: InternalAssociateBody,
    @Headers('x-crm-educacion-service-token') headerToken?: string,
    @Headers('authorization') authorization?: string,
  ) {
    this.assertServiceToken(headerToken, authorization);
    return this.paymentFlow.reportFromWaCycle({
      waCycleId: body.waCycleId,
      waContactId: body.waContactId,
      transactionCode: body.transactionCode,
      amountAgreed: body.amountAgreed,
      withoutTreasury: body.withoutTreasuryMethod ? { method: body.withoutTreasuryMethod, note: body.note } : undefined,
      itemLabel: body.itemLabel,
      proofUrl: body.proofUrl,
      correctedFromId: body.correctedFromId,
      proofImage: body.proofImage,
      item: body.item && { ...body.item, catalogRef: body.item.catalog_ref },
      lines: body.lines?.map(line => ({
        offerId: line.offer_id, item: line.item && { ...line.item, catalogRef: line.item.catalog_ref },
      })),
      contact: body.contact,
      participantId: body.participantId,
      actorEmail: body.actorEmail?.trim().toLowerCase() || 'mali-whatsapp@system',
    });
  }

  /** Identificador pago↔ciclo para inbox WA. */
  @Public()
  @Get('sales/by-cycle/:waCycleId')
  async saleLinkByCycle(
    @Param('waCycleId', ParseIntPipe) waCycleId: number,
    @Headers('x-crm-educacion-service-token') headerToken?: string,
    @Headers('authorization') authorization?: string,
  ) {
    this.assertServiceToken(headerToken, authorization);
    const sale = await this.sales.getByCycle(waCycleId);
    return { payment_link: this.sales.paymentLinkOf(sale) };
  }

  /** Panel de solo lectura junto al chat de mali-whatsapp: el ciclo según ONE y el enlace a su ficha. */
  @Public()
  @Get('cycles/by-wa/:waCycleId')
  async cycleByWa(
    @Param('waCycleId', ParseIntPipe) waCycleId: number,
    @Headers('x-crm-educacion-service-token') headerToken?: string,
    @Headers('authorization') authorization?: string,
  ) {
    this.assertServiceToken(headerToken, authorization);
    const cycle = await this.cycles.summaryForWaCycle(waCycleId);
    if (!cycle) return { cycle: null };
    const appUrl = String(this.config.get('APP_URL') ?? '').replace(/\/$/, '');
    return {
      cycle: {
        ...cycle,
        payment_link: this.sales.paymentLinkOf(await this.sales.getByCycle(waCycleId)),
        ficha_url: appUrl ? `${appUrl}/admin/crm-educacion?ciclo=${encodeURIComponent(cycle.opportunity_id)}` : null,
      },
    };
  }

  /** Puente: asignación desde el chat de mali-whatsapp → titular en ONE (persona+programa). */
  @Public()
  @Post('cycles/by-wa/:waCycleId/assign')
  assignByWa(
    @Param('waCycleId', ParseIntPipe) waCycleId: number,
    @Body() body: InternalAssignByWaBody,
    @Headers('x-crm-educacion-service-token') headerToken?: string,
    @Headers('authorization') authorization?: string,
  ) {
    this.assertServiceToken(headerToken, authorization);
    return this.cycles.assignByWaCycleId({
      waCycleId,
      advisorEmail: body.advisor_email,
      actorEmail: body.actor_email,
      reason: body.reason,
      claimOnly: body.claim_only === true,
    });
  }

  /**
   * Vincula ciclo WA a oportunidad Prospectia nativa en ONE (piloto autoridad).
   * Aditivo: si no hay match, linked=false y el chat sigue.
   */
  @Public()
  @Post('opportunities/link-cycle')
  linkCycle(
    @Body() body: InternalLinkCycleBody,
    @Headers('x-crm-educacion-service-token') headerToken?: string,
    @Headers('authorization') authorization?: string,
  ) {
    this.assertServiceToken(headerToken, authorization);
    return this.opportunities.linkCycle({
      category: body.category,
      waCycleId: body.waCycleId,
      waContactId: body.waContactId,
      phone: body.phone,
      email: body.email,
      waUserId: body.waUserId,
      waUsername: body.waUsername,
      documentId: body.documentId,
      markInbound: body.markInbound !== false,
    });
  }

  /**
   * Outbox WA→ONE. Idempotente por eventId.
   * La recepción se confirma al instante; la aplicación comercial se procesa en apply.
   */
  @Public()
  @Post('channel-events')
  async ingestChannelEvent(
    @Body() body: InternalChannelEventBody,
    @Headers('x-crm-educacion-service-token') headerToken?: string,
    @Headers('authorization') authorization?: string,
  ) {
    this.assertServiceToken(headerToken, authorization);
    const ingested = await this.channelEvents.ingest({
      eventId: body.eventId,
      eventType: body.eventType,
      occurredAt: body.occurredAt,
      payload: body.payload,
    });
    // Aplicación best-effort del evento recién recibido (idempotente).
    const applied = await this.channelApply.applyPending(5);
    return { ...ingested, apply: applied };
  }

  /** Conciliación de asesores ONE ↔ WA (gana el último mensaje del asesor). Sin apply=1 solo devuelve el plan. */
  @Public()
  @Post('reconcile/wa-advisors')
  reconcileWaAdvisors(
    @Query('apply') apply: string | undefined,
    @Headers('x-crm-educacion-service-token') headerToken?: string,
    @Headers('authorization') authorization?: string,
  ) {
    this.assertServiceToken(headerToken, authorization);
    return this.waStageSync.reconcileAdvisors(apply === '1');
  }

  /** Conciliación única de etapas ONE ↔ WA. Sin apply=1 solo devuelve el plan. */
  @Public()
  @Post('reconcile/wa-stages')
  reconcileWaStages(
    @Query('apply') apply: string | undefined,
    @Headers('x-crm-educacion-service-token') headerToken?: string,
    @Headers('authorization') authorization?: string,
  ) {
    this.assertServiceToken(headerToken, authorization);
    return this.waStageSync.reconcileStages(apply === '1');
  }

  @Public()
  @Post('channel-events/apply')
  applyChannelEvents(
    @Query('limit') limitRaw: string | undefined,
    @Headers('x-crm-educacion-service-token') headerToken?: string,
    @Headers('authorization') authorization?: string,
  ) {
    this.assertServiceToken(headerToken, authorization);
    const limit = limitRaw ? Number(limitRaw) : 50;
    return this.channelApply.applyPending(Number.isFinite(limit) ? limit : 50);
  }

  @Public()
  @Post('captures')
  ingestCapture(
    @Body() body: Record<string, unknown>,
    @Headers('x-crm-educacion-service-token') headerToken?: string,
    @Headers('authorization') authorization?: string,
  ) {
    this.assertServiceToken(headerToken, authorization);
    return this.intake.ingestCapture({
      sourceChannel: String(body.sourceChannel ?? body.source_channel ?? 'web') as
        'widget' | 'meta' | 'tiktok' | 'web' | 'manual' | 'prospectia',
      externalId: String(body.externalId ?? body.external_id ?? ''),
      category: (body.category as 'ca' | 'ep' | 'general') || 'general',
      name: body.name ? String(body.name) : undefined,
      lastName: body.lastName || body.last_name
        ? String(body.lastName ?? body.last_name)
        : undefined,
      phone: body.phone ? String(body.phone) : undefined,
      email: body.email ? String(body.email) : undefined,
      interestCourse: body.interestCourse || body.interest_course
        ? String(body.interestCourse ?? body.interest_course)
        : undefined,
      interestSede: body.interestSede || body.interest_sede
        ? String(body.interestSede ?? body.interest_sede)
        : undefined,
      sourceLabel: body.sourceLabel || body.source_label
        ? String(body.sourceLabel ?? body.source_label)
        : undefined,
      payload: body as Record<string, unknown>,
    });
  }

  @Public()
  @Get('channel-events/recent')
  recentChannelEvents(
    @Query('limit') limitRaw: string | undefined,
    @Headers('x-crm-educacion-service-token') headerToken?: string,
    @Headers('authorization') authorization?: string,
  ) {
    this.assertServiceToken(headerToken, authorization);
    const limit = limitRaw ? Number(limitRaw) : 20;
    return this.channelEvents.recent(Number.isFinite(limit) ? limit : 20);
  }
}
