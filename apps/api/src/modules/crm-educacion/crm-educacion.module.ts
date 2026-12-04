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
import { AnuraClientService } from './anura/anura-client.service';
import { AnuraIngestService } from './anura/anura-ingest.service';
import { AnuraWebhookController } from './anura/anura-webhook.controller';
import { EducacionBandejaService } from './educacion-bandeja.service';
import { EducacionChannelEventService } from './educacion-channel-event.service';
import { EducacionIntakeService } from './educacion-intake.service';
import { EducacionCycleService } from './educacion-cycle.service';
import { EducacionShiftService } from './educacion-shift.service';
import { EducacionPaymentFlowService } from './educacion-payment-flow.service';
import { EducacionChannelApplyService } from './educacion-channel-apply.service';
import { EducacionWaQueueService } from './educacion-wa-queue.service';
import { EducacionWaPilotService } from './educacion-wa-pilot.service';

@Module({
  controllers: [CrmEducacionController, CrmEducacionInternalController, AnuraWebhookController],
  providers: [
    CrmEducacionService,
    EducacionActivityService,
    EducacionSaleService,
    EducacionBandejaService,
    EducacionChannelEventService,
    EducacionIntakeService,
    EducacionCycleService,
    EducacionWaQueueService,
    EducacionWaPilotService,
    EducacionShiftService,
    EducacionPaymentFlowService,
    EducacionChannelApplyService,
    ProspectiaClientService,
    ProspectiaIngestService,
    ProspectiaStageSyncService,
    EducacionOpportunityService,
    AnuraClientService,
    AnuraIngestService,
  ],
  exports: [
    EducacionSaleService,
    EducacionOpportunityService,
    ProspectiaIngestService,
    EducacionBandejaService,
    EducacionChannelEventService,
    EducacionIntakeService,
    EducacionCycleService,
    EducacionShiftService,
    EducacionPaymentFlowService,
    EducacionChannelApplyService,
  ],
})
export class CrmEducacionModule {}
