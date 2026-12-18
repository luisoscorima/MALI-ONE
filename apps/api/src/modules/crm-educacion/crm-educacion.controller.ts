import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  Sse,
  UseGuards,
  type MessageEvent,
} from '@nestjs/common';
import { interval, map, merge, type Observable } from 'rxjs';
import { AppModule, type User } from '@prisma/client';
import type { Request, Response } from 'express';
import { EducacionLiveService } from './educacion-live.service';
import { EducacionLeadEntryService } from './educacion-lead-entry.service';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsEmail, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { DOCUMENT_TYPES, GENDERS, LIMA_DISTRICTS, PERU_DEPARTMENTS, RECEIPT_TYPES, type DocumentType, type Gender, type ReceiptType } from '@mali-one/shared';
import { Type } from 'class-transformer';
import { RequireModule } from '../../core/guards/module.decorator';
import { CrmEducacionService } from './crm-educacion.service';
import { EducacionActivityService } from './educacion-activity.service';
import { EducacionSaleService } from './educacion-sale.service';
import { EDUCATION_CATEGORY_SCOPES, EDUCATION_WRITE_AREA } from './education-scope';
import { EducacionOpportunityService } from './prospectia/educacion-opportunity.service';
import { ProspectiaIngestService } from './prospectia/prospectia-ingest.service';
import { AnuraIngestService } from './anura/anura-ingest.service';
import { EducacionIntakeService } from './educacion-intake.service';
import {
  EDUCACION_INTERACTION_CHANNELS, EDUCACION_ORIGIN_CHANNELS, EducacionCycleService,
  type EducacionInteraction, type EducacionOrigin,
} from './educacion-cycle.service';
import { EducacionShiftService } from './educacion-shift.service';
import { EducacionPaymentFlowService, SIN_OPERACION } from './educacion-payment-flow.service';
import { DOCUMENT_PATTERN, PAYMENT_METHODS_WITHOUT_TREASURY, type PaymentMethodWithoutTreasury } from './educacion-sale-data';
import { CatalogEducacionService } from '../catalog-educacion/catalog-educacion.service';
import { SigeOfertasService } from '../catalog-educacion/sige-ofertas.service';
import { EducacionChannelApplyService } from './educacion-channel-apply.service';
import { EducacionDuplicatesService } from './educacion-duplicates.service';
import { EducacionOwnerReviewService } from './educacion-owner-review.service';
import { EducacionWaStageSyncService } from './educacion-wa-stage-sync.service';
import { commercialStagesCatalog } from './educacion-stages';
import {
  educacionActorEmail,
  canManageEducacionTeam,
  isEducacionCoordinator,
  type EducacionAuthUser,
} from './educacion-access';
import { EducacionFamilyService } from './educacion-family.service';
import { EducacionCaptacionService } from './educacion-captacion.service';
import { EducacionMembersService } from './educacion-members.service';
import { EducacionRoleGuard } from './educacion-role.guard';

class ListContactsQuery {
  @IsOptional() @IsIn([...EDUCATION_CATEGORY_SCOPES]) categoria?: string;
  @IsOptional() @IsString() @MaxLength(120) q?: string;
  @IsOptional() @IsString() @MaxLength(50) segment?: string;
  @IsOptional() @IsString() @MaxLength(64) attr_key?: string;
  @IsOptional() @IsString() @MaxLength(255) attr_value?: string;
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() limit?: string;
}

class ListLeadsQuery {
  @IsOptional() @IsIn([...EDUCATION_CATEGORY_SCOPES]) categoria?: string;
  @IsOptional() @IsString() @MaxLength(32) channel?: string;
  @IsOptional() @IsString() @MaxLength(120) q?: string;
  @IsOptional() @IsIn(['recent', 'new_number', 'duplicate', 'reassignable', 'conflict', 'in_progress', 'all']) view?: string;
  @IsOptional() @IsIn(['true', 'false']) unassigned?: string;
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() limit?: string;
}

class ListCyclesQuery {
  @IsOptional() @IsIn([...EDUCATION_CATEGORY_SCOPES]) categoria?: string;
  @IsOptional() @IsString() @MaxLength(32) channel?: string;
  @IsOptional() @IsString() @MaxLength(120) q?: string;
  @IsOptional() @IsIn(['open', 'closed', 'review', 'unassigned', 'stale', 'solo_contacto']) view?: string;
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() limit?: string;
}

class SlaQuery {
  @IsOptional() @IsIn([...EDUCATION_CATEGORY_SCOPES]) categoria?: string;
  @IsOptional() @IsString() @MaxLength(10) from?: string;
  @IsOptional() @IsString() @MaxLength(10) to?: string;
}

class ManagementBody {
  @IsIn([EDUCATION_WRITE_AREA]) area!: typeof EDUCATION_WRITE_AREA;
  @IsOptional() @IsInt() @Min(1) assigned_user_id?: number | null;
  @IsOptional() @IsInt() @Min(1) lead_status_id?: number | null;
  @IsOptional() @IsInt() @Min(1) lead_id?: number;
  @IsOptional() @IsString() @MaxLength(40) promise_at?: string | null;
  @IsOptional() @IsString() @MaxLength(64) lost_reason?: string | null;
}

class DistributeBody {
  @IsIn([...EDUCATION_CATEGORY_SCOPES]) categoria!: string;
  @IsOptional() @IsString() @MaxLength(32) channel?: string;
  @IsOptional() @IsString() @MaxLength(120) q?: string;
  /** carga: al de menos ciclos abiertos; equitativo: la misma cantidad a cada asesor, sin mirar su carga. */
  @IsOptional() @IsIn(['carga', 'equitativo']) modo?: 'carga' | 'equitativo';
}

class ReviewBody {
  @IsIn([EDUCATION_WRITE_AREA]) area!: typeof EDUCATION_WRITE_AREA;
  @IsIn(['open_new', 'keep_existing', 'dismiss']) action!: 'open_new' | 'keep_existing' | 'dismiss';
}

class PatchContactBody {
  @IsIn([EDUCATION_WRITE_AREA]) area!: typeof EDUCATION_WRITE_AREA;
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() last_name?: string;
  @IsOptional() @IsString() email?: string | null;
  @IsOptional() @IsString() dni?: string | null;
  @IsOptional() @IsObject() attributes?: Record<string, string>;
  @IsOptional() @IsArray() @IsString({ each: true }) segment_slugs?: string[];
  @IsOptional() @IsBoolean() opt_in_email?: boolean;
  @IsOptional() @IsBoolean() opt_in?: boolean;
}

class ProspectiaSubjectBody {
  @IsString() @MaxLength(160) key!: string;
  @IsOptional() @IsString() @MaxLength(32) phone?: string | null;
  @IsOptional() @IsString() @MaxLength(64) username?: string | null;
  @IsOptional() @IsString() @MaxLength(128) whatsapp_user_id?: string | null;
}

class ProspectiaCheckBody {
  @IsArray() @ValidateNested({ each: true }) @Type(() => ProspectiaSubjectBody)
  subjects!: ProspectiaSubjectBody[];
}

class PatchOpportunityBody {
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  @IsOptional() @IsString() @MaxLength(64) stage_slug?: string;
  @IsOptional() @IsString() @MaxLength(180) advisor_email?: string | null;
  @IsOptional() @IsString() @MaxLength(200) interest_course?: string | null;
  @IsOptional() @IsString() @MaxLength(200) interest_sede?: string | null;
  @IsOptional() @IsBoolean() close?: boolean;
  @IsOptional() @IsString() @MaxLength(500) observation?: string;
  @IsOptional() @IsDateString() observation_at?: string;
  @IsOptional() @IsBoolean() reviewed?: boolean;
}

class CreateOneOpportunityBody {
  @IsIn(['manual', 'widget', 'anura']) channel!: 'manual' | 'widget' | 'anura';
  @IsIn(['ca', 'ep', 'general']) category!: 'ca' | 'ep' | 'general';
  @IsOptional() @IsString() @MaxLength(150) name?: string;
  @IsOptional() @IsString() @MaxLength(150) last_name?: string;
  @IsOptional() @IsString() @MaxLength(32) phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(200) interest_course?: string;
  @IsOptional() @IsEmail() advisor_email?: string;
  @IsOptional() @IsString() @MaxLength(120) source_label?: string;
}

class AddLeadBody {
  @IsString() @MaxLength(32) phone!: string;
  @IsOptional() @IsString() @MaxLength(150) name?: string;
  @IsOptional() @IsString() @MaxLength(150) last_name?: string;
  @IsOptional() @IsEmail() @MaxLength(255) email?: string;
  @IsIn(['ca', 'ep', 'general']) category!: 'ca' | 'ep' | 'general';
  @IsOptional() @IsString() @MaxLength(200) course?: string;
  @IsOptional() @IsString() @MaxLength(200) sede?: string;
  @IsIn(['llamada', 'whatsapp_corporativo', 'presencial', 'correo', 'manual']) channel!: 'llamada' | 'manual' | 'whatsapp_corporativo' | 'presencial' | 'correo';
  /** Fuente elegida por el asesor (slug o nombre de la lista de fuentes). */
  @IsOptional() @IsString() @MaxLength(60) source?: string;
}

class ImportLeadRow {
  @IsOptional() @IsString() @MaxLength(32) phone?: string;
  @IsOptional() @IsString() @MaxLength(150) name?: string;
  @IsOptional() @IsString() @MaxLength(150) last_name?: string;
  @IsOptional() @IsString() @MaxLength(255) email?: string;
  @IsOptional() @IsString() @MaxLength(20) category?: string;
  @IsOptional() @IsString() @MaxLength(200) course?: string;
  @IsOptional() @IsString() @MaxLength(200) sede?: string;
  @IsOptional() @IsString() @MaxLength(60) source?: string;
}

class LeadSourceBody {
  @IsOptional() @IsString() @MaxLength(40) slug?: string;
  @IsString() @MaxLength(60) label!: string;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsInt() @Min(0) sort_order?: number;
}

class FillCaptacionBody {
  @IsOptional() @IsInt() @Min(1) @Max(5000) limit?: number;
}

class ImportLeadsBody {
  @IsArray() @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => ImportLeadRow) rows!: ImportLeadRow[];
}

class ManualLeadBody {
  @IsIn(['manual_call', 'manual_historical', 'manual_organic']) source_key!: string;
  @IsIn(['ca', 'ep']) categoria!: string;
  @IsString() @MaxLength(150) name!: string;
  @IsOptional() @IsString() @MaxLength(150) last_name?: string;
  @IsOptional() @IsString() @MaxLength(32) phone?: string;
  @IsOptional() @IsEmail() @MaxLength(255) email?: string;
  @IsOptional() @IsString() @MaxLength(32) dni?: string;
  @IsOptional() @IsString() @MaxLength(200) curso?: string;
}

class ProspectiaImportBody {
  @IsOptional() @IsString() @MaxLength(32) phone?: string;
  @IsOptional() @IsString() @MaxLength(64) username?: string;
  @IsOptional() @IsString() @MaxLength(128) whatsapp_user_id?: string;
  @IsOptional() @IsIn(['ca', 'ep', 'general']) category?: 'ca' | 'ep' | 'general';
  @IsOptional() @IsString() @MaxLength(150) name?: string;
  @IsOptional() @IsString() @MaxLength(150) last_name?: string;
  @IsOptional() @IsEmail() @MaxLength(255) email?: string;
}

class AnuraImportBody {
  @IsOptional() @IsInt() @Min(1) hours?: number;
  @IsOptional() @IsInt() @Min(1) limit?: number;
}

class ProspectiaIngestBody {
  @IsOptional() @IsIn(['incremental', 'backfill']) mode?: 'incremental' | 'backfill';
  @IsOptional() @IsInt() @Min(1) maxPages?: number;
}

class ListOpportunitiesQuery {
  @IsOptional() @IsIn([...EDUCATION_CATEGORY_SCOPES]) categoria?: string;
  @IsOptional() @IsString() @MaxLength(32) channel?: string;
  @IsOptional() @IsString() @MaxLength(120) q?: string;
  @IsOptional() @IsIn(['recent', 'solo_contacto', 'open', 'closed', 'unassigned', 'all']) view?: string;
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() limit?: string;
}

class ActivityBody {
  @IsOptional() @IsInt() @Min(1) waCycleId?: number;
  @IsOptional() @IsString() @MaxLength(40) opportunityId?: string;
  @IsOptional() @IsInt() @Min(1) waContactId?: number;
  @IsIn(['call', 'email', 'whatsapp', 'other']) channel!: string;
  @IsOptional() @IsIn(['inbound', 'outbound']) direction?: string;
  @IsString() occurredAt!: string;
  @IsIn(['attempted', 'reached', 'no_answer', 'left_voicemail', 'bounced', 'other']) result!: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @IsString() @MaxLength(120) externalRef?: string;
  @IsOptional() @IsString() @MaxLength(40) externalSystem?: string;
}

export class AssociatePaymentBody {
  @IsInt() @Min(1) waCycleId!: number;
  @IsOptional() @IsInt() @Min(1) waContactId?: number;
  @IsOptional() @IsString() @MaxLength(120) transactionCode?: string;
  @IsNumber() @Min(0.01) amountAgreed!: number;
  /** Sin operación en Treasury: medio de pago (la transferencia exige su N° de operación). */
  @IsOptional() @IsIn(Object.keys(PAYMENT_METHODS_WITHOUT_TREASURY)) withoutTreasuryMethod?: PaymentMethodWithoutTreasury;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  @IsOptional() @IsString() @MaxLength(200) itemLabel?: string;
  /** URL del comprobante (imagen en mali-whatsapp). */
  @IsOptional() @IsString() @MaxLength(2000) proofUrl?: string;
}

class PatchPersonBody {
  @IsOptional() @Matches(/^\+?[0-9]{7,15}$/) phone?: string;
  @IsOptional() @IsString() @MaxLength(150) name?: string;
  @IsOptional() @IsString() @MaxLength(150) last_name?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @Matches(DOCUMENT_PATTERN, { message: 'Documento: 8 a 12 letras o números' }) document_id?: string;
  @IsOptional() @IsDateString() birth_date?: string | null;
  @IsOptional() @IsIn([...LIMA_DISTRICTS], { message: 'Elige un distrito de Lima Metropolitana de la lista' }) district?: string | null;
  @IsOptional() @IsIn([...PERU_DEPARTMENTS], { message: 'Elige un departamento de la lista' }) department?: string | null;
  @IsOptional() @IsIn(Object.keys(DOCUMENT_TYPES)) document_type?: DocumentType;
  @IsOptional() @IsIn(Object.keys(GENDERS)) gender?: Gender;
  @IsOptional() @IsString() @MaxLength(200) address?: string | null;
}

class NewParticipantBody {
  @IsString() @MaxLength(150) name!: string;
  @IsOptional() @IsString() @MaxLength(150) last_name?: string;
  @IsOptional() @Matches(DOCUMENT_PATTERN, { message: 'Documento: 8 a 12 letras o números' }) document_id?: string;
  @IsOptional() @IsIn(Object.keys(DOCUMENT_TYPES)) document_type?: DocumentType;
  @IsOptional() @IsIn(Object.keys(GENDERS)) gender?: Gender;
  /** Confirmado por el asesor: usar la ficha que ya tiene ese documento. */
  @IsOptional() @IsBoolean() use_existing?: boolean;
}

/** Uno de los tres: el mismo contacto, una persona existente o una nueva. */
export class ParticipantBody {
  @IsOptional() @IsBoolean() same_as_contact?: boolean;
  @IsOptional() @IsString() @MaxLength(64) person_id?: string;
  @IsOptional() @ValidateNested() @Type(() => NewParticipantBody) person?: NewParticipantBody;
}

export const newParticipant = (person?: NewParticipantBody) => person && {
  name: person.name, lastName: person.last_name, documentId: person.document_id,
  documentType: person.document_type, gender: person.gender, useExisting: person.use_existing,
};

class JoinFamilyBody {
  @IsString() @MaxLength(64) person_id!: string;
}

class MergeAdvisorBody {
  @IsIn(['ca', 'ep', 'general']) category!: string;
  @IsEmail() email!: string;
}

class MergePersonBody extends JoinFamilyBody {
  /** Ciclos abiertos de la misma compra, que se cierran como duplicados. */
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) close_cycle_ids?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(3) @ValidateNested({ each: true }) @Type(() => MergeAdvisorBody) advisors?: MergeAdvisorBody[];
}

class ReversePaymentBody {
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

class FirstContactBody {
  @IsIn(['no_exchange', 'conversation']) outcome!: 'no_exchange' | 'conversation';
  @IsOptional() @IsIn(['call', 'whatsapp', 'other', 'whatsapp_corporativo', 'presencial', 'correo']) channel?: 'call' | 'whatsapp' | 'other' | 'whatsapp_corporativo' | 'presencial' | 'correo';
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @IsString() @MaxLength(80) technical_result?: string;
}

class AssignBody {
  @IsEmail() advisor_email!: string;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

class ReviewOwnerBody extends AssignBody {
  @IsString() @MaxLength(64) version!: string;
}

class UnclearPaymentBody {
  @IsBoolean() paid!: boolean;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

class OwnerBatchBody {
  @IsBoolean() dry_run!: boolean;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

class ScheduleNextActionBody {
  @IsString() @MaxLength(64) next_action_type!: string;
  @IsString() @MaxLength(40) next_action_at!: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

class CoverTaskBody {
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @IsIn(['attempted', 'reached', 'no_answer', 'other'])
  result?: 'attempted' | 'reached' | 'no_answer' | 'other';
}

class LinkMessageBody {
  @IsOptional() @IsBoolean() mark_general_inquiry?: boolean;
  @IsOptional() @IsString() @MaxLength(120) event_id?: string;
  @IsOptional() @IsString() @MaxLength(120) wa_message_id?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

class ConfirmAnuraBody {
  @IsBoolean() produced_conversation!: boolean;
  @IsOptional() @IsString() activity_id?: string;
  @IsOptional() @IsString() @MaxLength(80) technical_result?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

export class SoldItemBody {
  /** programa:<id> (Extensión Profesional) | curso:<id> (Cursos) */
  @IsString() @MaxLength(80) catalog_ref!: string;
  @IsOptional() @IsString() @MaxLength(80) version?: string;
  @IsOptional() @IsIn(['presencial', 'virtual', 'hibrida']) modality?: string;
  @IsOptional() @IsString() @MaxLength(120) schedule?: string;
  @IsOptional() @IsString() @MaxLength(120) sede?: string;
}

export class SaleLineBody {
  @IsOptional() @IsString() @MaxLength(64) offer_id?: string;
  @IsOptional() @ValidateNested() @Type(() => SoldItemBody) item?: SoldItemBody;
}

const soldItemOf = (item?: SoldItemBody) => item && { ...item, catalogRef: item.catalog_ref };
const saleLinesOf = (lines?: SaleLineBody[]) => lines?.map(line => ({ offerId: line.offer_id, item: soldItemOf(line.item) }));

class ReportPaymentBody {
  /** Carrito: varios cursos de una sede en un mismo pago. */
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => SaleLineBody) lines?: SaleLineBody[];
  @IsOptional() @IsString() @MaxLength(120) correctedFromId?: string;
  @IsOptional() @IsString() @MaxLength(120) participantId?: string;
  @IsOptional() @ValidateNested() @Type(() => SoldItemBody) item?: SoldItemBody;
  @IsOptional() @IsString() @MaxLength(120) transaction_code?: string;
  /** Importe de este pago. */
  @IsNumber() @Min(0.01) amount_agreed!: number;
  /** Precio total acordado, si paga en partes. */
  @IsOptional() @IsNumber() @Min(0.01) price_total?: number;
  @IsOptional() @IsIn(Object.keys(PAYMENT_METHODS_WITHOUT_TREASURY)) without_treasury_method?: PaymentMethodWithoutTreasury;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  @IsOptional() @IsString() @MaxLength(200) item_label?: string;
  @IsOptional() @IsString() @MaxLength(2000) proof_url?: string;
  /** Imagen del comprobante en base64 (jpeg/png/webp, hasta 8 MB). */
  @IsOptional() @IsString() @MaxLength(11200000) proof_image?: string;
  /** Oferta de SIGE (Cursos de Arte): fija curso, horario y sede. */
  @IsOptional() @IsString() @MaxLength(64) offer_id?: string;
  @IsOptional() @IsIn(Object.keys(RECEIPT_TYPES)) receipt_type?: ReceiptType;
  @IsOptional() @IsString() @MaxLength(11) invoice_ruc?: string;
  @IsOptional() @IsString() @MaxLength(200) invoice_name?: string;
  /** Anotaciones para Caja (con o sin operación en Tesorería). */
  @IsOptional() @IsString() @MaxLength(500) caja_note?: string;
}

class SharedDepositAllocBody {
  @IsString() sale_id!: string;
  @IsNumber() amount!: number;
}

class SharedDepositBody {
  @IsString() @MaxLength(120) transaction_code!: string;
  @IsNumber() amount_total!: number;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() @IsString() provider?: string;
  @IsOptional() @IsString() provider_payment_id?: string;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => SharedDepositAllocBody)
  allocations?: SharedDepositAllocBody[];
}

class ConfirmCajaBody {
  @IsString() @MaxLength(64) sale_id!: string;
  @IsOptional() @IsString() @MaxLength(64) report_id?: string;
  @IsIn(['niubiz', 'paycash', 'mercadopago', SIN_OPERACION]) provider!: 'niubiz' | 'paycash' | 'mercadopago' | typeof SIN_OPERACION;
  @IsOptional() @IsString() @MaxLength(64) provider_payment_id?: string;
  @IsNumber() @Min(0.01) amount_applied!: number;
  @IsString() @MaxLength(40) receipt_number!: string;
  /** Obligatoria sin operación de Treasury. */
  @IsOptional() @IsDateString() paid_at?: string;
  @ValidateNested() @Type(() => SoldItemBody) item!: SoldItemBody;
  /** Carrito: los demás cursos del mismo pago. */
  @IsOptional() @IsArray() @ArrayMaxSize(9) @ValidateNested({ each: true }) @Type(() => SoldItemBody) extra_items?: SoldItemBody[];
}

class ObservePaymentBody {
  @IsString() @MaxLength(64) opportunity_id!: string;
  @IsOptional() @IsString() @MaxLength(64) report_id?: string;
  @IsString() @MaxLength(1000) note!: string;
}

class CaptureBeneficiaryBody {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() last_name?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() document_id?: string;
}

class CaptureBody {
  @IsIn(['widget', 'meta', 'tiktok', 'web', 'manual', 'prospectia'])
  source_channel!: 'widget' | 'meta' | 'tiktok' | 'web' | 'manual' | 'prospectia';
  @IsString() @MaxLength(160) external_id!: string;
  @IsOptional() @IsIn(['ca', 'ep', 'general']) category?: 'ca' | 'ep' | 'general';
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() last_name?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() interest_course?: string;
  @IsOptional() @IsString() interest_sede?: string;
  @IsOptional() @IsArray() interest_options?: Array<{ course?: string; sede?: string }>;
  @IsOptional() @ValidateNested() @Type(() => CaptureBeneficiaryBody)
  beneficiary?: CaptureBeneficiaryBody;
  @IsOptional() @IsBoolean() force_new_cycle?: boolean;
  @IsOptional() @IsString() source_label?: string;
  @IsOptional() @IsObject() payload?: Record<string, unknown>;
}

class FamilyRoleBody {
  @IsIn(['', 'Madre', 'Padre', 'Hijo', 'Hija', 'Apoderado', 'Otro']) role!: string;
}

class FamilyShare {
  @IsString() cycleId!: string;
  @IsString() participantId!: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) amount!: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) price_total?: number;
  @IsOptional() @ValidateNested() @Type(() => SoldItemBody) item?: SoldItemBody;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => SaleLineBody) lines?: SaleLineBody[];
}

class FamilyPaymentBody {
  @IsString() @MaxLength(100) code!: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) total!: number;
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => FamilyShare) shares!: FamilyShare[];
  @IsOptional() @IsIn(Object.keys(PAYMENT_METHODS_WITHOUT_TREASURY)) without_treasury_method?: PaymentMethodWithoutTreasury;
  @IsOptional() @IsString() @MaxLength(11200000) proof_image?: string;
  @IsOptional() @IsIn(Object.keys(RECEIPT_TYPES)) receipt_type?: ReceiptType;
  @IsOptional() @IsString() @MaxLength(11) invoice_ruc?: string;
  @IsOptional() @IsString() @MaxLength(200) invoice_name?: string;
  @IsOptional() @IsString() @MaxLength(500) caja_note?: string;
}

class AdditionalCycleBody {
  @IsOptional() @IsString() member_id?: string;
  @IsIn(['ca', 'ep', 'general']) category!: 'ca' | 'ep' | 'general';
  @IsOptional() @IsString() interest_course?: string;
  @IsOptional() @IsString() interest_sede?: string;
  @IsOptional() @ValidateNested() @Type(() => CaptureBeneficiaryBody)
  beneficiary?: CaptureBeneficiaryBody;
  @IsOptional() @IsString() source_label?: string;
}

class ShiftBody {
  @IsEmail() advisor_email!: string;
  @IsInt() weekday!: number;
  @IsString() start_time!: string;
  @IsString() end_time!: string;
  @IsOptional() @IsBoolean() active?: boolean;
}

class AvailabilityEntryBody {
  @IsEmail() advisor_email!: string;
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) day_key!: string;
  @IsBoolean() available!: boolean;
}

class AvailabilityBody {
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => AvailabilityEntryBody)
  entries!: AvailabilityEntryBody[];
}

class TeamMemberBody {
  @IsOptional() @IsIn(['asesor_comercial', 'analista', 'gestor', 'supervisor', 'coordinador', 'cajero']) role?: string;
  @IsOptional() @IsIn(['ca', 'ep']) team?: 'ca' | 'ep';
}

@Controller('crm-educacion')
@RequireModule(AppModule.crm_educacion)
@UseGuards(EducacionRoleGuard)
export class CrmEducacionController {
  constructor(
    private readonly crm: CrmEducacionService,
    private readonly activities: EducacionActivityService,
    private readonly sales: EducacionSaleService,
    private readonly opportunities: EducacionOpportunityService,
    private readonly prospectiaIngest: ProspectiaIngestService,
    private readonly anuraIngest: AnuraIngestService,
    private readonly intake: EducacionIntakeService,
    private readonly cycleService: EducacionCycleService,
    private readonly shifts: EducacionShiftService,
    private readonly paymentFlow: EducacionPaymentFlowService,
    private readonly channelApply: EducacionChannelApplyService,
    private readonly ownerReview: EducacionOwnerReviewService,
    private readonly duplicates: EducacionDuplicatesService,
    private readonly waStageSync: EducacionWaStageSyncService,
    private readonly live: EducacionLiveService,
    private readonly leadEntry: EducacionLeadEntryService,
    private readonly catalog: CatalogEducacionService,
    private readonly sigeOfertas: SigeOfertasService,
    private readonly families: EducacionFamilyService,
    private readonly captacion: EducacionCaptacionService,
    private readonly members: EducacionMembersService,
  ) {}

  /** Qué vistas del CRM abre quien entra (lo resuelve EducacionRoleGuard). */
  @Get('me')
  me(@Req() req: Request) {
    const user = req.user as EducacionAuthUser;
    return { access: user.educacionAccess, role: user.educacionRole, can_manage_team: canManageEducacionTeam(user) };
  }

  /** Personas de mali-whatsapp con rol, equipo, acceso y horario. */
  @Get('team')
  team() {
    return this.members.list();
  }

  /** Cambia el rol o el equipo; se guarda en mali-whatsapp. */
  @Patch('team/:email')
  updateTeam(@Param('email') email: string, @Body() body: TeamMemberBody, @Req() req: Request) {
    const user = req.user as EducacionAuthUser;
    if (!canManageEducacionTeam(user)) throw new ForbiddenException('Solo coordinación cambia roles y equipos');
    if (!body.role && !body.team) throw new BadRequestException('Indica el rol o el equipo');
    return this.members.update(email, { role: body.role, team: body.team }, educacionActorEmail(user));
  }

  /** Fuentes, medios y sistemas de la captación (para filtros, ficha y formularios). */
  @Get('captacion/catalog')
  captacionCatalog() {
    return this.captacion.catalog();
  }

  /** Leads, ventas y monto por Fuente y Campaña en un rango de días. */
  @Get('captacion/report')
  captacionReport(@Query('from') from = '', @Query('to') to = '', @Query('category') category?: string) {
    return this.captacion.report({ from, to, category });
  }

  /** Coordinación agrega o edita una fuente (la lista es editable sin cambiar código). */
  @Post('captacion/sources')
  saveLeadSource(@Body() body: LeadSourceBody, @Req() req: Request) {
    if (!isEducacionCoordinator(req.user as EducacionAuthUser)) throw new ForbiddenException('Solo coordinación edita fuentes');
    return this.captacion.saveSource({ slug: body.slug, label: body.label, active: body.active, sortOrder: body.sort_order });
  }

  /** Coordinación rellena la captación de los ciclos que aún no la tienen (también corre cada minuto). */
  @Post('captacion/fill')
  fillCaptacion(@Body() body: FillCaptacionBody, @Req() req: Request) {
    if (!isEducacionCoordinator(req.user as EducacionAuthUser)) throw new ForbiddenException('Solo coordinación rellena la captación');
    return this.captacion.fill({ limit: body.limit ?? 5000 });
  }

  /** ¿El número ya existe en ONE? Devuelve la persona y sus ciclos abiertos. */
  @Get('leads/lookup')
  lookupLead(@Req() req: Request, @Query('phone') phone = '') {
    return this.leadEntry.lookup(phone.slice(0, 32), educacionActorEmail(req.user as EducacionAuthUser));
  }

  /** Asesor añade un lead: si existe, registra el toque; si no, lo crea a su nombre. */
  @Post('leads/add')
  addLead(@Body() body: AddLeadBody, @Req() req: Request) {
    return this.leadEntry.add({
      phone: body.phone, name: body.name, lastName: body.last_name, email: body.email, category: body.category,
      course: body.course, sede: body.sede, channel: body.channel, source: body.source,
    }, educacionActorEmail(req.user as EducacionAuthUser));
  }

  /** Coordinador importa una plantilla: los números que ya existen se ignoran; los nuevos quedan para repartir. */
  @Post('leads/import')
  importLeads(@Body() body: ImportLeadsBody, @Req() req: Request) {
    if (!isEducacionCoordinator(req.user as EducacionAuthUser)) throw new ForbiddenException('Solo coordinación importa leads');
    return this.leadEntry.import(body.rows);
  }

  /** Avisos en vivo para las pantallas abiertas: «one» o «wa» cuando algo cambió; «ping» mantiene viva la conexión. */
  @Sse('events')
  events(@Res({ passthrough: true }) res: Response): Observable<MessageEvent> {
    res.setHeader('X-Accel-Buffering', 'no'); // nginx entrega cada aviso sin acumularlo
    return merge(
      this.live.changes.pipe(map(source => ({ data: source }))),
      interval(25_000).pipe(map(() => ({ type: 'ping', data: '' }))),
    );
  }

  /** Quién validó. EducacionRoleGuard ya limitó Caja a cajeros y coordinación. */
  private cajaEmail(req: Request) {
    const user = req.user as EducacionAuthUser;
    return educacionActorEmail(user) || user.email;
  }

  @Get('contacts')
  contacts(@Query() query: ListContactsQuery) {
    return this.crm.contacts(query);
  }

  @Post('prospectia/check')
  prospectiaCheck(@Body() body: ProspectiaCheckBody) {
    if (body.subjects.length > 50 || body.subjects.some((subject) =>
      subject.key.length > 160 || (subject.phone?.length ?? 0) > 32 ||
      (subject.username?.length ?? 0) > 64 || (subject.whatsapp_user_id?.length ?? 0) > 128)) {
      throw new BadRequestException('Máximo 50 contactos');
    }
    return this.crm.checkProspectia(body.subjects);
  }

  @Patch('contacts/:id')
  patchContact(@Param('id', ParseIntPipe) id: number, @Body() body: PatchContactBody) {
    return this.crm.patchContact(id, body);
  }

  @Get('catalogs')
  catalogs() {
    return this.crm.catalogs();
  }

  @Get('leads')
  leads(@Query() query: ListLeadsQuery) {
    return this.crm.leads(query);
  }

  @Get('cycles')
  cycles(@Query() query: ListCyclesQuery) {
    return this.crm.cycles(query);
  }

  @Get('sla')
  sla(@Query() query: SlaQuery) {
    return this.crm.sla(query);
  }

  @Get('management-catalogs')
  managementCatalogs() {
    return this.crm.managementCatalogs();
  }

  /**
   * Catálogo de etapas comerciales destino ONE (acuerdos CRM Educación).
   * Mientras WA escriba etapas, el CRUD operativo de estados sigue espejado vía catalog-educacion → WA.
   */
  @Get('commercial-stages')
  commercialStages() {
    return commercialStagesCatalog();
  }

  @Get('opportunities')
  listOpportunities(@Query() query: ListOpportunitiesQuery) {
    return this.opportunities.list({
      categoria: query.categoria,
      channel: query.channel,
      q: query.q,
      view: query.view,
      page: query.page ? Number(query.page) : undefined,
      limit: query.limit ? Number(query.limit) : undefined,
    });
  }

  @Get('opportunities/:id')
  getOpportunity(@Param('id') id: string) {
    return this.opportunities.getById(id);
  }

  @Patch('opportunities/:id')
  patchOpportunity(@Param('id') id: string, @Body() body: PatchOpportunityBody, @Req() req: Request) {
    const user = req.user as EducacionAuthUser;
    return this.opportunities.patchCommercial(id, {
      note: body.note,
      stageSlug: body.stage_slug,
      advisorEmail: body.advisor_email,
      interestCourse: body.interest_course,
      interestSede: body.interest_sede,
      close: body.close,
      observation: body.observation,
      observationAt: body.observation_at ? new Date(body.observation_at) : undefined,
      reviewed: body.reviewed,
    }, {
      actorEmail: educacionActorEmail(user),
      isCoordinator: isEducacionCoordinator(user),
    });
  }

  @Post('opportunities')
  createOneOpportunity(@Body() body: CreateOneOpportunityBody, @Req() req: Request) {
    return this.opportunities.createNative({
      channel: body.channel,
      category: body.category,
      name: body.name,
      lastName: body.last_name,
      phone: body.phone,
      email: body.email,
      interestCourse: body.interest_course,
      advisorEmail: body.channel === 'manual' ? (req.user as User).email : undefined,
      sourceLabel: body.source_label,
    });
  }

  @Post('prospectia/ingest')
  prospectiaIngestStart(@Body() body: ProspectiaIngestBody) {
    return this.prospectiaIngest.start({
      mode: body.mode ?? 'incremental',
      maxPages: body.maxPages,
    });
  }

  @Get('prospectia/ingest')
  prospectiaIngestStatus() {
    return this.prospectiaIngest.status();
  }

  @Post('prospectia/import')
  prospectiaImport(@Body() body: ProspectiaImportBody) {
    if (!body.phone && !body.username && !body.whatsapp_user_id) {
      throw new BadRequestException('Indica phone, username o whatsapp_user_id');
    }
    return this.prospectiaIngest.importByLookup({
      phone: body.phone,
      username: body.username,
      whatsapp_user_id: body.whatsapp_user_id,
      category: body.category,
      name: body.name,
      lastName: body.last_name,
      email: body.email,
    });
  }

  @Patch('contacts/:id/management')
  management(@Param('id', ParseIntPipe) id: number, @Body() body: ManagementBody, @Req() req: Request) {
    return this.crm.management(id, body, (req.user as User).email);
  }

  @Post('distribute')
  distribute(@Body() body: DistributeBody, @Req() req: Request) {
    const user = req.user as EducacionAuthUser;
    return this.cycleService.distributeUnassigned({
      categoria: body.categoria, modo: body.modo ?? 'carga',
      actorEmail: educacionActorEmail(user) || user.email, isCoordinator: isEducacionCoordinator(user),
    });
  }

  @Patch('leads/:id/review')
  review(@Param('id', ParseIntPipe) id: number, @Body() body: ReviewBody, @Req() req: Request) {
    return this.crm.review(id, body, (req.user as User).email);
  }

  @Post('leads/manual')
  async createManualLead(@Body() body: ManualLeadBody, @Req() req: Request) {
    const wa = await this.crm.createManualLead(body, (req.user as User).email);
    // También oportunidad nativa ONE (escritor one) para bandeja unificada.
    let oneOpportunity: unknown = null;
    try {
      oneOpportunity = await this.opportunities.createNative({
        channel: 'manual',
        advisorEmail: (req.user as User).email,
        category: body.categoria === 'ca' || body.categoria === 'ep' ? body.categoria : 'general',
        name: body.name,
        lastName: body.last_name,
        phone: body.phone,
        email: body.email,
        interestCourse: body.curso,
        sourceLabel: body.source_key,
        waCycleId: typeof (wa as { cycle_id?: number })?.cycle_id === 'number'
          ? (wa as { cycle_id: number }).cycle_id
          : undefined,
      });
    } catch {
      oneOpportunity = null;
    }
    return { ...((wa && typeof wa === 'object') ? wa : { wa }), one_opportunity: oneOpportunity };
  }

  @Get('activities')
  listActivities(
    @Query('waCycleId') waCycleIdRaw?: string,
    @Query('opportunityId') opportunityId?: string,
  ) {
    const waCycleId = waCycleIdRaw ? Number(waCycleIdRaw) : NaN;
    if (opportunityId?.trim()) {
      return this.activities.listByOpportunity(opportunityId.trim());
    }
    if (!Number.isInteger(waCycleId) || waCycleId < 1) {
      throw new BadRequestException('Indica waCycleId u opportunityId');
    }
    return this.activities.listByCycle(waCycleId);
  }

  @Post('activities')
  createActivity(@Body() body: ActivityBody, @Req() req: Request) {
    return this.activities.create({
      ...body,
      actorEmail: (req.user as User).email,
    });
  }

  @Get('activities/anura-contract')
  anuraContract() {
    return {
      ...this.activities.anuraContract(),
      status: this.anuraIngest.status().enabled ? 'ready' : 'needs_credentials',
      runtime: this.anuraIngest.status(),
    };
  }

  @Get('activities/anura/recent')
  anuraRecent(
    @Query('page') pageRaw?: string,
    @Query('pageSize') pageSizeRaw?: string,
    @Query('limit') limitRaw?: string,
    @Query('q') q?: string,
  ) {
    const page = pageRaw ? Number(pageRaw) : 1;
    const pageSize = pageSizeRaw ? Number(pageSizeRaw) : (limitRaw ? Number(limitRaw) : 25);
    return this.anuraIngest.listRecent({
      page: Number.isFinite(page) ? page : 1,
      pageSize: Number.isFinite(pageSize) ? pageSize : 25,
      q: typeof q === 'string' ? q : undefined,
    });
  }

  @Post('activities/anura/import')
  anuraImport(@Body() body: AnuraImportBody) {
    return this.anuraIngest.importHours(body.hours ?? 24, body.limit ?? 2000);
  }

  @Get('sales/by-cycle/:waCycleId')
  saleByCycle(@Param('waCycleId', ParseIntPipe) waCycleId: number) {
    return this.sales.getByCycle(waCycleId);
  }

  @Get('payments/lookup')
  lookupPayment(
    @Query('code') code: string,
    @Query('provider') provider?: string,
  ) {
    const p = String(provider ?? 'all').trim().toLowerCase();
    const allowed = ['all', 'niubiz', 'paycash', 'mercadopago'] as const;
    const selected = (allowed as readonly string[]).includes(p)
      ? (p as (typeof allowed)[number])
      : 'all';
    return this.sales.lookupTransaction(code, selected);
  }

  /** Pago reportado sobre un ciclo de mali-whatsapp (mismo camino que la ficha). */
  @Post('payments/associate')
  associatePayment(@Body() body: AssociatePaymentBody, @Req() req: Request) {
    return this.paymentFlow.reportFromWaCycle({
      waCycleId: body.waCycleId,
      waContactId: body.waContactId,
      transactionCode: body.transactionCode,
      amountAgreed: body.amountAgreed,
      withoutTreasury: body.withoutTreasuryMethod ? { method: body.withoutTreasuryMethod, note: body.note } : undefined,
      itemLabel: body.itemLabel,
      proofUrl: body.proofUrl,
      actorEmail: educacionActorEmail(req.user as EducacionAuthUser),
      source: 'mali_one',
    });
  }

  @Post('payments/applications/:id/reverse')
  reversePayment(
    @Param('id') id: string,
    @Body() body: ReversePaymentBody,
    @Req() req: Request,
  ) {
    return this.sales.reverseApplication(id, {
      actorEmail: this.cajaEmail(req),
      reason: body.reason,
    });
  }

  @Patch('persons/:id')
  patchPerson(@Param('id') id: string, @Body() body: PatchPersonBody) {
    return this.opportunities.patchPerson(id, {
      phone: body.phone,
      name: body.name,
      lastName: body.last_name,
      email: body.email,
      documentId: body.document_id,
      birthDate: body.birth_date,
      district: body.district,
      department: body.department,
      documentType: body.document_type,
      gender: body.gender,
      address: body.address,
    });
  }

  /** Familia: buscar a quién unir (teléfono en cualquier formato, DNI o nombre). */
  @Get('persons/search')
  searchPersons(@Query('q') q = '') {
    return this.families.search(q.slice(0, 80));
  }

  /** Miembros de la familia y todos sus ciclos (trazabilidad de cada participante). */
  @Get('persons/:id/family')
  personFamily(@Param('id') id: string) {
    return this.families.family(id);
  }

  @Put('persons/:id/family/:memberId/role')
  familyRole(@Param('id') id: string, @Param('memberId') memberId: string, @Body() body: FamilyRoleBody) {
    return this.families.setRole(id, memberId, body.role);
  }

  @Post('persons/:id/family/payment')
  reportFamily(@Param('id') id: string, @Body() body: FamilyPaymentBody, @Req() req: Request) {
    const user = req.user as EducacionAuthUser;
    return this.paymentFlow.reportFamily({
      contactId: id, code: body.code, total: body.total,
      shares: body.shares.map(share => ({
        cycleId: share.cycleId, participantId: share.participantId, amount: share.amount, priceTotal: share.price_total,
        item: soldItemOf(share.item), lines: saleLinesOf(share.lines),
      })),
      withoutTreasury: body.without_treasury_method ? { method: body.without_treasury_method } : undefined,
      receipt: body.receipt_type ? { type: body.receipt_type, ruc: body.invoice_ruc, name: body.invoice_name } : undefined,
      cajaNote: body.caja_note, proofImage: body.proof_image,
      actorEmail: educacionActorEmail(user), coordinator: isEducacionCoordinator(user) });
  }

  @Post('persons/:id/family/join')
  joinFamily(@Param('id') id: string, @Body() body: JoinFamilyBody, @Req() req: Request) {
    return this.families.joinManual(id, body.person_id, educacionActorEmail(req.user as EducacionAuthUser));
  }

  @Post('persons/:id/family/leave')
  leaveFamily(@Param('id') id: string, @Req() req: Request) {
    return this.families.leave(id, educacionActorEmail(req.user as EducacionAuthUser));
  }

  /** Participante del ciclo; une contacto y participante en una familia. */
  @Put('opportunities/:id/participant')
  setParticipant(@Param('id') id: string, @Body() body: ParticipantBody, @Req() req: Request) {
    return this.families.setParticipant(id, {
      sameAsContact: body.same_as_contact,
      personId: body.person_id,
      person: newParticipant(body.person),
    }, educacionActorEmail(req.user as EducacionAuthUser));
  }

  /** Lo vendido: programas (Extensión Profesional), cursos y sedes del catálogo. */
  @Get('sale-options')
  saleOptions() {
    return this.catalog.saleOptions();
  }

  /** Ofertas vigentes de Cursos de Arte (SIGE) de una sede, para elegir horario al reportar el pago. */
  @Get('sale-offers')
  saleOffers(@Query('sede_id') sedeId?: string) {
    if (!sedeId?.trim()) throw new BadRequestException('Elige la sede');
    return this.sigeOfertas.list({ sedeId: sedeId.trim() });
  }

  // ─── CRM Educación v2: cola, gestión, turnos, pagos ─────────────────

  @Get('queue')
  async listQueue(
    @Query('categoria') categoria?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('view') view?: string,
    @Query('advisor') advisor?: string,
    @Query('q') query?: string,
    @Query('task') task?: string,
    @Query('cycle_state') cycleState?: string,
    @Query('contact_id') contactId?: string,
    @Query('wa_contact_id') waContactId?: string,
    @Query('system') system?: string,
    @Query('origin') origin?: string,
    @Query('interaction') interaction?: string,
    @Query('source') source?: string,
    @Query('medium') medium?: string,
    @Query('campaign') campaign?: string,
    @Query('bucket') bucket?: string,
    @Query('stage') stage?: string,
    @Query('course') course?: string,
    @Query('sede') sede?: string,
    @Query('sort') sort?: string,
    @Query('order') order?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('ciclo') opportunityId?: string,
    @Query('totals_only') totalsOnly?: string,
    @Query('by_client') byClient?: string,
    @Req() req?: Request,
  ) {
    const date = (value?: string) => {
      const parsed = value ? new Date(value) : null;
      return parsed && !Number.isNaN(parsed.getTime()) ? parsed : undefined;
    };
    const allowed = ['unassigned', 'all_open', 'all_cycles', 'closed', 'overdue', 'to_reassign', 'my_pending', 'my_cycles', 'portfolio'] as const;
    const selected = (allowed as readonly string[]).includes(String(view ?? ''))
      ? (view as (typeof allowed)[number])
      : 'unassigned';
    const user = req?.user as EducacionAuthUser;
    const coordinator = isEducacionCoordinator(user);
    // Los filtros por cliente, ciclo y asesor nunca amplían la bandeja.
    const scoped = coordinator || selected === 'my_pending' || selected === 'my_cycles' ? selected : 'portfolio';
    const byContact = scoped === 'portfolio' || scoped === 'all_cycles';
    const unclear = bucket === 'pending' || (byContact && contactId) ? (await this.paymentFlow.reconciliation()).filter(issue => issue.with_advisor) : [];
    const result = await this.cycleService.listQueue({
      unclearPaymentIds: unclear.map(issue => issue.opportunity_id!),
      categoria,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      view: scoped,
      contactId: byContact ? contactId : undefined,
      opportunityId: opportunityId?.trim().slice(0, 40) || undefined,
      waContactId: byContact && waContactId && /^\d+$/.test(waContactId) ? Number(waContactId) : undefined,
      advisorEmail: coordinator ? advisor : undefined,
      query,
      task: task === 'registered' || task === 'review' || task === 'overdue' ? task : undefined,
      cycleState: cycleState === 'open' || cycleState === 'closed' ? cycleState : undefined,
      system: system === 'one' || system === 'wa' ? system : undefined,
      origin: origin && Object.hasOwn(EDUCACION_ORIGIN_CHANNELS, origin) ? origin as EducacionOrigin : undefined,
      interaction: (EDUCACION_INTERACTION_CHANNELS as readonly string[]).includes(interaction ?? '')
        ? interaction as EducacionInteraction : undefined,
      source: source?.trim().slice(0, 40) || undefined,
      medium: medium?.trim().slice(0, 40) || undefined,
      campaign: campaign?.trim().slice(0, 120) || undefined,
      actorEmail: educacionActorEmail(user),
      isCoordinator: coordinator,
      bucket: bucket === 'pending' || bucket === 'active' || bucket === 'closed' ? bucket : undefined,
      stage: stage?.trim().slice(0, 64) || undefined,
      course: course?.trim().slice(0, 200) || undefined,
      sede: sede?.trim().slice(0, 200) || undefined,
      sort: sort === 'created' ? 'created' : 'last_contact',
      order: order === 'asc' ? 'asc' : 'desc',
      from: date(from),
      to: date(to),
      totalsOnly: totalsOnly === '1' || totalsOnly === 'true',
      byClient: byClient === '1',
    });
    return {
      ...result,
      items: result.items.map(item => ({ ...item, payment_unclear: unclear.some(issue => issue.opportunity_id === item.id) })),
    };
  }

  /** Valores para los filtros de curso y sede (los que existen en los ciclos). */
  @Get('queue/filter-options')
  queueFilterOptions() {
    return this.cycleService.queueFilterOptions();
  }

  @Get('queue/advisors')
  async listQueueAdvisors(@Req() req: Request) {
    const user = req.user as EducacionAuthUser;
    const advisors = await this.cycleService.listQueueAdvisors();
    return isEducacionCoordinator(user) ? advisors : advisors.filter(row => row.email === educacionActorEmail(user));
  }

  @Get('advisor/pending')
  advisorPending(@Req() req: Request) {
    return this.cycleService.listAdvisorPending((req.user as User).email);
  }

  @Get('cycles/:id/detail')
  async cycleDetail(@Param('id') id: string, @Req() req: Request) {
    const user = req.user as EducacionAuthUser;
    const [detail, issues] = await Promise.all([this.cycleService.getCycleDetail(id, {
      actorEmail: educacionActorEmail(user),
      isCoordinator: isEducacionCoordinator(user),
    }), this.paymentFlow.reconciliation()]);
    const unclear = issues.find(issue => issue.opportunity_id === detail.id && issue.with_advisor);
    return { ...detail, payment_unclear: unclear ? { amount: unclear.amount, code: unclear.code } : null };
  }

  @Post('opportunities/:id/schedule-next-action')
  scheduleNextAction(
    @Param('id') id: string,
    @Body() body: ScheduleNextActionBody,
    @Req() req: Request,
  ) {
    return this.cycleService.scheduleNextAction({
      opportunityId: id,
      nextActionType: body.next_action_type,
      nextActionAt: new Date(body.next_action_at),
      actorEmail: (req.user as User).email,
      notes: body.notes,
    });
  }

  @Post('opportunities/:id/first-contact')
  firstContact(
    @Param('id') id: string,
    @Body() body: FirstContactBody,
    @Req() req: Request,
  ) {
    return this.cycleService.registerFirstContact({
      opportunityId: id,
      outcome: body.outcome,
      channel: body.channel,
      notes: body.notes,
      technicalResult: body.technical_result,
      requireOwner: !isEducacionCoordinator(req.user as EducacionAuthUser),
      actorEmail: educacionActorEmail(req.user as EducacionAuthUser),
    });
  }

  /** Fichas que parecen la misma persona; con `person_id` y `other_id`, dos elegidas a mano. */
  @Get('duplicates')
  async listDuplicates(@Req() req: Request, @Query('person_id') personId?: string, @Query('other_id') otherId?: string) {
    if (!isEducacionCoordinator(req.user as EducacionAuthUser)) throw new ForbiddenException('Solo coordinación');
    return personId && otherId ? [await this.duplicates.pair(personId, otherId)] : this.duplicates.list();
  }

  /** :id es la ficha que queda. */
  @Post('persons/:id/merge')
  mergePerson(@Param('id') id: string, @Body() body: MergePersonBody, @Req() req: Request) {
    const user = req.user as EducacionAuthUser;
    if (!isEducacionCoordinator(user)) throw new ForbiddenException('Solo coordinación');
    return this.duplicates.merge(id, body.person_id, {
      closeCycleIds: body.close_cycle_ids, advisors: body.advisors, actorEmail: educacionActorEmail(user),
    });
  }

  @Post('persons/:id/distinct')
  distinctPerson(@Param('id') id: string, @Body() body: JoinFamilyBody, @Req() req: Request) {
    const user = req.user as EducacionAuthUser;
    if (!isEducacionCoordinator(user)) throw new ForbiddenException('Solo coordinación');
    return this.duplicates.dismiss(id, body.person_id, educacionActorEmail(user));
  }

  @Get('owner-review')
  listOwnerReview(@Req() req: Request) {
    if (!isEducacionCoordinator(req.user as EducacionAuthUser)) throw new ForbiddenException('Solo coordinación');
    return this.ownerReview.list();
  }

  @Post('owner-review/batch')
  batchOwnerReview(@Body() body: OwnerBatchBody, @Req() req: Request) {
    const user = req.user as EducacionAuthUser;
    if (!isEducacionCoordinator(user)) throw new ForbiddenException('Solo coordinación');
    return this.ownerReview.batch(body.dry_run, educacionActorEmail(user), body.reason);
  }

  @Post('owner-review/:id')
  resolveOwner(@Param('id') id: string, @Body() body: ReviewOwnerBody, @Req() req: Request) {
    const user = req.user as EducacionAuthUser;
    if (!isEducacionCoordinator(user)) throw new ForbiddenException('Solo coordinación');
    return this.ownerReview.resolve(id, body.version, body.advisor_email, educacionActorEmail(user), body.reason ?? '');
  }

  /** Quién puede recibir este cliente en su programa (la lista de «Reasignar»). */
  @Get('opportunities/:id/eligible-advisors')
  eligibleAdvisors(@Param('id') id: string, @Req() req: Request) {
    if (!isEducacionCoordinator(req.user as EducacionAuthUser)) throw new ForbiddenException('Solo coordinación');
    return this.cycleService.eligibleAdvisors(id);
  }

  @Post('opportunities/:id/assign')
  assignOpportunity(
    @Param('id') id: string,
    @Body() body: AssignBody,
    @Req() req: Request,
  ) {
    const user = req.user as EducacionAuthUser;
    return this.cycleService.assignFromQueue({
      opportunityId: id,
      advisorEmail: body.advisor_email,
      actorEmail: educacionActorEmail(user) || user.email,
      isCoordinator: isEducacionCoordinator(user),
      reason: body.reason,
    });
  }

  @Post('opportunities/:id/cover-task')
  coverTask(
    @Param('id') id: string,
    @Body() body: CoverTaskBody,
    @Req() req: Request,
  ) {
    return this.cycleService.coverTask({
      opportunityId: id,
      actorEmail: (req.user as User).email,
      notes: body.notes,
      result: body.result,
    });
  }

  @Post('opportunities/:id/link-message')
  linkMessage(
    @Param('id') id: string,
    @Body() body: LinkMessageBody,
    @Req() req: Request,
  ) {
    return this.cycleService.linkMessage({
      opportunityId: body.mark_general_inquiry ? null : id,
      markGeneralInquiry: body.mark_general_inquiry,
      eventId: body.event_id,
      waMessageId: body.wa_message_id,
      notes: body.notes,
      actorEmail: (req.user as User).email,
    });
  }

  @Post('opportunities/:id/confirm-anura')
  confirmAnura(
    @Param('id') id: string,
    @Body() body: ConfirmAnuraBody,
    @Req() req: Request,
  ) {
    return this.cycleService.confirmAnuraCommercial({
      opportunityId: id,
      activityId: body.activity_id,
      producedConversation: body.produced_conversation,
      technicalResult: body.technical_result,
      notes: body.notes,
      actorEmail: (req.user as User).email,
    });
  }

  @Post('opportunities/:id/report-payment')
  reportPayment(
    @Param('id') id: string,
    @Body() body: ReportPaymentBody,
    @Req() req: Request,
  ) {
    return this.paymentFlow.reportPayment({
      opportunityId: id,
      transactionCode: body.transaction_code,
      amountAgreed: body.amount_agreed,
      priceTotal: body.price_total,
      withoutTreasury: body.without_treasury_method ? { method: body.without_treasury_method, note: body.note } : undefined,
      correctedFromId: body.correctedFromId,
      participantId: body.participantId,
      item: soldItemOf(body.item),
      itemLabel: body.item_label,
      proofUrl: body.proof_url,
      proofImage: body.proof_image,
      offerId: body.offer_id,
      lines: saleLinesOf(body.lines),
      receipt: body.receipt_type ? { type: body.receipt_type, ruc: body.invoice_ruc, name: body.invoice_name } : undefined,
      cajaNote: body.caja_note,
      actorEmail: educacionActorEmail(req.user as EducacionAuthUser),
    });
  }

  /** Lista de Caja: por defecto pendientes; `status` = pending|confirmed|observed|all. */
  @Get('payments/:id/proof')
  paymentProof(@Param('id') id: string, @Req() req: Request) {
    this.cajaEmail(req);
    return this.paymentFlow.proof(id);
  }

  /** Fallos de datos que ningún rol puede corregir en pantalla: los ve el coordinador para avisar a sistemas. */
  @Get('payments/data-issues')
  async paymentDataIssues(@Req() req: Request) {
    if (!isEducacionCoordinator(req.user as EducacionAuthUser)) throw new ForbiddenException('Solo coordinación ve los fallos de datos');
    return (await this.paymentFlow.reconciliation()).filter(issue => !issue.with_advisor);
  }

  /** El asesor confirma o descarta un pago que no cuadra. */
  @Post('opportunities/:id/unclear-payment')
  resolveUnclearPayment(@Param('id') id: string, @Body() body: UnclearPaymentBody, @Req() req: Request) {
    const user = req.user as EducacionAuthUser;
    return this.paymentFlow.resolveUnclear({
      opportunityId: id, paid: body.paid, note: body.note,
      actorEmail: educacionActorEmail(user), isCoordinator: isEducacionCoordinator(user),
    });
  }

  @Get('payments/pending')
  pendingPayments(@Query('status') status?: string, @Query('page') page?: string,
    @Query('limit') limit?: string, @Query('q') q?: string, @Query('from') from?: string, @Query('to') to?: string) {
    const allowed = ['pending', 'confirmed', 'observed', 'all'] as const;
    const selected = allowed.includes(status as typeof allowed[number])
      ? (status as typeof allowed[number])
      : 'pending';
    return this.paymentFlow.listCaja(selected, { page: Number(page), limit: Number(limit), q, from, to });
  }

  @Post('payments/shared-deposit')
  sharedDeposit(@Body() body: SharedDepositBody, @Req() req: Request) {
    this.cajaEmail(req);
    return this.paymentFlow.reportSharedDeposit({
      transactionCode: body.transaction_code,
      amountTotal: body.amount_total,
      currency: body.currency,
      provider: body.provider,
      providerPaymentId: body.provider_payment_id,
      allocations: body.allocations?.map((a) => ({
        saleId: a.sale_id,
        amount: a.amount,
      })),
      actorEmail: (req.user as User).email,
    });
  }

  @Post('payments/confirm-caja')
  confirmCaja(@Body() body: ConfirmCajaBody, @Req() req: Request) {
    return this.paymentFlow.confirmByCaja({
      saleId: body.sale_id,
      reportId: body.report_id,
      provider: body.provider,
      providerPaymentId: body.provider_payment_id,
      amountApplied: body.amount_applied,
      receiptNumber: body.receipt_number,
      paidAt: body.paid_at ? new Date(body.paid_at) : undefined,
      item: {
        catalogRef: body.item.catalog_ref,
        version: body.item.version,
        modality: body.item.modality,
        schedule: body.item.schedule,
        sede: body.item.sede,
      },
      extraItems: body.extra_items?.map(extra => ({ ...extra, catalogRef: extra.catalog_ref })),
      actorEmail: this.cajaEmail(req),
    });
  }

  /** Caja devuelve el pago al asesor con una observación. */
  @Post('payments/observe')
  observePayment(@Body() body: ObservePaymentBody, @Req() req: Request) {
    return this.paymentFlow.observeByCaja({
      opportunityId: body.opportunity_id,
      reportId: body.report_id,
      note: body.note,
      actorEmail: this.cajaEmail(req),
    });
  }

  @Post('captures')
  ingestCapture(@Body() body: CaptureBody) {
    return this.intake.ingestCapture({
      sourceChannel: body.source_channel,
      externalId: body.external_id,
      category: body.category,
      name: body.name,
      lastName: body.last_name,
      phone: body.phone,
      email: body.email,
      interestCourse: body.interest_course,
      interestSede: body.interest_sede,
      interestOptions: body.interest_options,
      beneficiary: body.beneficiary
        ? {
            name: body.beneficiary.name,
            lastName: body.beneficiary.last_name,
            phone: body.beneficiary.phone,
            email: body.beneficiary.email,
            documentId: body.beneficiary.document_id,
          }
        : undefined,
      forceNewCycle: body.force_new_cycle,
      sourceLabel: body.source_label,
      payload: body.payload,
    });
  }

  @Post('persons/:id/additional-cycle')
  additionalCycle(
    @Param('id') id: string,
    @Body() body: AdditionalCycleBody,
    @Req() req: Request,
  ) {
    return this.intake.openAdditionalCycle({
      memberId: body.member_id,
      personId: id,
      category: body.category,
      interestCourse: body.interest_course,
      interestSede: body.interest_sede,
      beneficiary: body.beneficiary
        ? {
            name: body.beneficiary.name,
            lastName: body.beneficiary.last_name,
            phone: body.beneficiary.phone,
            email: body.beneficiary.email,
            documentId: body.beneficiary.document_id,
          }
        : undefined,
      actorEmail: (req.user as User).email,
      sourceLabel: body.source_label,
    });
  }

  @Get('shifts')
  listShifts() {
    return this.shifts.listShifts();
  }

  @Post('shifts')
  upsertShift(@Body() body: ShiftBody) {
    return this.shifts.upsertShift({
      advisorEmail: body.advisor_email,
      weekday: body.weekday,
      startTime: body.start_time,
      endTime: body.end_time,
      active: body.active,
    });
  }

  @Post('shifts/heartbeat')
  shiftHeartbeat(@Req() req: Request) {
    return this.shifts.heartbeat((req.user as User).email);
  }

  /** Disponibilidad de asesores (próximos días Lima). Coordinador. */
  @Get('availability')
  async listAvailability(@Req() req: Request) {
    const user = req.user as EducacionAuthUser;
    if (!isEducacionCoordinator(user)) {
      throw new ForbiddenException('Solo el coordinador programa la disponibilidad');
    }
    return this.shifts.listAvailability({ emails: await this.members.advisorEmails() });
  }

  @Put('availability')
  setAvailability(@Body() body: AvailabilityBody, @Req() req: Request) {
    const user = req.user as EducacionAuthUser;
    if (!isEducacionCoordinator(user)) {
      throw new ForbiddenException('Solo el coordinador programa la disponibilidad');
    }
    return this.shifts.setAvailability({
      entries: (body.entries ?? []).map((e) => ({
        advisorEmail: e.advisor_email,
        dayKey: e.day_key,
        available: e.available,
      })),
      actorEmail: educacionActorEmail(user) || user.email,
    });
  }

  @Post('channel-events/apply')
  applyChannelEvents(@Query('limit') limit?: string) {
    return this.channelApply.applyPending(limit ? Number(limit) : 50);
  }

  @Post('automations/run')
  runAutomations() {
    return Promise.all([
      this.shifts.applyAutoCloses(),
    ]).then(([closes]) => ({ closes }));
  }
}
