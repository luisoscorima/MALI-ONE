import {
  Body,
  ConflictException,
  Controller,
  Get,
  Headers,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  IsBoolean, IsDateString, IsEmail, IsInt, IsNumber, IsObject, IsOptional, IsString, IsUUID, MaxLength, Min, ValidateIf,
} from 'class-validator';
import { Public } from '../../core/guards/public.decorator';
import { EducacionSaleService } from './educacion-sale.service';
import { EducacionOpportunityService } from './prospectia/educacion-opportunity.service';
import { EducacionChannelEventService } from './educacion-channel-event.service';
import { EducacionChannelApplyService } from './educacion-channel-apply.service';
import { EducacionIntakeService } from './educacion-intake.service';
import { EducacionWaPilotService } from './educacion-wa-pilot.service';

class InternalWaPilotBody {
  @IsUUID() requestId!: string;
  @IsEmail() @MaxLength(255) actorEmail!: string;
  @IsOptional() @IsBoolean() canAssign?: boolean;
  @ValidateIf((_, value) => value !== undefined) @IsString() @MaxLength(80) stage?: string;
  @ValidateIf((_, value) => value !== undefined) @IsEmail() @MaxLength(255) advisorEmail?: string;
  @ValidateIf((_, value) => value !== undefined) @IsDateString() followupAt?: string;
}

class InternalAssociateBody {
  @IsInt() @Min(1) waCycleId!: number;
  @IsOptional() @IsInt() @Min(1) waContactId?: number;
  @IsString() @MaxLength(120) transactionCode!: string;
  @IsOptional() @IsNumber() amountAgreed?: number;
  @IsOptional() @IsString() @MaxLength(200) itemLabel?: string;
  @IsOptional() @IsString() @MaxLength(200) actorEmail?: string;
}

class InternalLinkCycleBody {
  @IsOptional() @IsString() @MaxLength(40) category?: string;
  @IsInt() @Min(1) waCycleId!: number;
  @IsOptional() @IsInt() @Min(1) waContactId?: number;
  @IsOptional() @IsString() @MaxLength(32) phone?: string;
  @IsOptional() @IsEmail() @MaxLength(255) email?: string;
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
    private readonly config: ConfigService,
    private readonly waPilot: EducacionWaPilotService,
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
  @Get('wa-pilot/:cycleId')
  getWaPilot(
    @Param('cycleId', ParseIntPipe) cycleId: number,
    @Headers('x-crm-educacion-service-token') token?: string,
  ) {
    this.assertServiceToken(token);
    return this.waPilot.get(cycleId);
  }

  @Public()
  @Patch('wa-pilot/:cycleId')
  updateWaPilot(
    @Param('cycleId', ParseIntPipe) cycleId: number,
    @Body() body: InternalWaPilotBody,
    @Headers('x-crm-educacion-service-token') token?: string,
  ) {
    this.assertServiceToken(token);
    return this.waPilot.update(cycleId, body);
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
    if (this.waPilot.includes(body.waCycleId)) {
      throw new ConflictException('Registra el comprobante en CRM Educación. Caja confirma la venta.');
    }
    return this.sales.associateCode({
      waCycleId: body.waCycleId,
      waContactId: body.waContactId,
      transactionCode: body.transactionCode,
      amountAgreed: body.amountAgreed,
      itemLabel: body.itemLabel,
      actorEmail: body.actorEmail || 'mali-whatsapp@system',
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
