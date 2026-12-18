import { Module } from '@nestjs/common';
import { CrmEducacionController } from './crm-educacion.controller';
import { CrmEducacionInternalController } from './crm-educacion-internal.controller';
import { CrmEducacionService } from './crm-educacion.service';
import { EducacionActivityService } from './educacion-activity.service';
import { EducacionSaleService } from './educacion-sale.service';
import { EducacionOpportunityService } from './prospectia/educacion-opportunity.service';
import { ProspectiaClientService } from './prospectia/prospectia-client.service';
import { ProspectiaIngestService } from './prospectia/prospectia-ingest.service';
import { ProspectiaStageSyncService } from './prospectia/prospectia-stage-sync.service';
import { ProspectiaStageInboundService } from './prospectia/prospectia-stage-inbound.service';
import { ProspectiaWebhookController } from './prospectia/prospectia-webhook.controller';
import { AnuraClientService } from './anura/anura-client.service';
import { AnuraIngestService } from './anura/anura-ingest.service';
import { AnuraWebhookController } from './anura/anura-webhook.controller';
import { EducacionChannelEventService } from './educacion-channel-event.service';
import { EducacionIntakeService } from './educacion-intake.service';
import { EducacionLeadEntryService } from './educacion-lead-entry.service';
import { EducacionCycleService } from './educacion-cycle.service';
import { EducacionShiftService } from './educacion-shift.service';
import { EducacionPaymentFlowService } from './educacion-payment-flow.service';
import { EducacionChannelApplyService } from './educacion-channel-apply.service';
import { EducacionWaQueueService } from './educacion-wa-queue.service';
import { EducacionOwnerReviewService } from './educacion-owner-review.service';
import { EducacionWaStageSyncService } from './educacion-wa-stage-sync.service';
import { EducacionSyncListenerService } from './educacion-sync-listener.service';
import { EducacionLiveService } from './educacion-live.service';
import { CatalogEducacionModule } from '../catalog-educacion/catalog-educacion.module';
import { EducacionDuplicatesService } from './educacion-duplicates.service';
import { EducacionFamilyService } from './educacion-family.service';
import { EducacionMembersService } from './educacion-members.service';
import { EducacionRoleGuard } from './educacion-role.guard';
import { EducacionCaptacionService } from './educacion-captacion.service';

@Module({
  imports: [CatalogEducacionModule],
  controllers: [CrmEducacionController, CrmEducacionInternalController, AnuraWebhookController, ProspectiaWebhookController],
  providers: [
    CrmEducacionService,
    EducacionFamilyService,
    EducacionDuplicatesService,
    EducacionCaptacionService,
    EducacionMembersService,
    EducacionRoleGuard,
    EducacionActivityService,
    EducacionSaleService,
    EducacionChannelEventService,
    EducacionIntakeService,
    EducacionLeadEntryService,
    EducacionCycleService,
    EducacionWaQueueService,
    EducacionWaStageSyncService,
    EducacionOwnerReviewService,
    EducacionSyncListenerService,
    EducacionLiveService,
    EducacionShiftService,
    EducacionPaymentFlowService,
    EducacionChannelApplyService,
    ProspectiaClientService,
    ProspectiaIngestService,
    ProspectiaStageSyncService,
    ProspectiaStageInboundService,
    EducacionOpportunityService,
    AnuraClientService,
    AnuraIngestService,
  ],
  exports: [
    EducacionSaleService,
    EducacionOpportunityService,
    ProspectiaIngestService,
    EducacionChannelEventService,
    EducacionIntakeService,
    EducacionCycleService,
    EducacionShiftService,
    EducacionPaymentFlowService,
    EducacionChannelApplyService,
  ],
})
export class CrmEducacionModule {}
