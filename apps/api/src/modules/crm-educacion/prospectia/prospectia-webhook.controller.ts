import { Body, Controller, HttpCode, Logger, Post, Query, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { Public } from '../../../core/guards/public.decorator';
import { ProspectiaStageInboundService } from './prospectia-stage-inbound.service';

/** Webhook de Prospectia (Chatwoot). Chatwoot no envía cabeceras propias: el token va en la URL. */
@Controller('crm-educacion/webhooks')
export class ProspectiaWebhookController {
  private readonly logger = new Logger(ProspectiaWebhookController.name);

  constructor(private readonly inbound: ProspectiaStageInboundService) {}

  @Public()
  @Post('prospectia')
  @HttpCode(200)
  receive(@Query('token') token: string | undefined, @Body() body: Record<string, unknown>) {
    const expected = Buffer.from(process.env.PROSPECTIA_WEBHOOK_TOKEN?.trim() ?? '');
    const provided = Buffer.from(String(token ?? ''));
    if (!expected.length || expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
      throw new UnauthorizedException('Token de webhook inválido');
    }
    if (!this.inbound.enabled) return { ok: true, ignored: true };
    if (body?.event === 'message_created') {
      const conversationId = Number((body.conversation as { id?: unknown } | undefined)?.id);
      const messageId = Number(body.id);
      if (!Number.isSafeInteger(conversationId) || !Number.isSafeInteger(messageId)) return { ok: true, ignored: true };
      void this.inbound.applyMessage(conversationId, messageId).catch(error =>
        this.logger.warn(`Mensaje Prospectia ${conversationId}/${messageId}: ${error instanceof Error ? error.message : String(error)}`));
      return { ok: true };
    }
    if (body?.event !== 'conversation_updated') return { ok: true, ignored: true };
    const changed = Array.isArray(body.changed_attributes) ? body.changed_attributes : null;
    const has = (key: string) => Boolean(changed?.some(item => item && typeof item === 'object' && key in item));
    const assigneeChanged = has('assignee_id');
    if (changed && !has('custom_attributes') && !assigneeChanged) return { ok: true, ignored: true };
    const id = Number(body.id);
    if (!Number.isSafeInteger(id) || id <= 0) return { ok: true, ignored: true };
    // Se responde de inmediato; si se pierde, la revisión periódica lo recoge (solo la etapa).
    void this.inbound.applyConversation(id, { assigneeChanged }).catch(error =>
      this.logger.warn(`Webhook Prospectia ${id}: ${error instanceof Error ? error.message : String(error)}`));
    return { ok: true };
  }
}
