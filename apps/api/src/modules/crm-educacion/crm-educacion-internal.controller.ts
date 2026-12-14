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
  IsBoolean, IsEmail, IsInt, IsObject, IsOptional, IsString, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { Public } from '../../core/guards/public.decorator';
import { EducacionSaleService } from './educacion-sale.service';
import { AssociatePaymentBody } from './crm-educacion.controller';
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

class InternalAssociateBody extends AssociatePaymentBody {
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

  /** Lectura informativa para WA (facade); no cambia escritor. */
  @Public()
  @Get('commercial-authority')
  commercialAuthority(
    @Headers('x-crm-educacion-service-token') headerToken?: string,
    @Headers('authorization') authorization?: string,
  ) {
    this.assertServiceToken(headerToken, authorization);
    const raw = String(this.config.get('COMMERCIAL_AUTHORITY') ?? 'wa').trim().toLowerCase();
    const authority = raw === 'one' ? 'one' : 'wa';
    const waChannelsPending = String(this.config.get('COMMERCIAL_AUTHORITY_WA_SOURCES') ?? 'meta,tiktok,wa_inbound')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      authority,
      messaging: 'whatsapp',
      per_opportunity: true,
      wa_ux: 'stable',
      wa_channels_pending: waChannelsPending,
      note: 'Shadow/outbox only; WA keeps commercial writer until F4.',
    };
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
      contact: body.contact,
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

  /** Vincula el mismo lead en ONE y WA (pares claros) y concilia su etapa. Sin apply=1 solo devuelve el plan. */
  @Public()
  @Post('reconcile/wa-links')
  linkWaCycles(
    @Query('apply') apply: string | undefined,
    @Headers('x-crm-educacion-service-token') headerToken?: string,
    @Headers('authorization') authorization?: string,
  ) {
    this.assertServiceToken(headerToken, authorization);
    return this.waStageSync.linkWaCycles(apply === '1');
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
