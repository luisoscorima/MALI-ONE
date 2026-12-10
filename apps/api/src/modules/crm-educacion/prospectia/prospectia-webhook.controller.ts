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
    if (body?.event !== 'conversation_updated' || !this.inbound.enabled) return { ok: true, ignored: true };
    const changed = body.changed_attributes;
    if (Array.isArray(changed) && !changed.some(item => item && typeof item === 'object' && 'custom_attributes' in item)) {
      return { ok: true, ignored: true };
    }
    const id = Number(body.id);
    if (!Number.isSafeInteger(id) || id <= 0) return { ok: true, ignored: true };
    // Se responde de inmediato; si se pierde, la revisión periódica lo recoge.
    void this.inbound.applyConversation(id).catch(error =>
      this.logger.warn(`Webhook Prospectia ${id}: ${error instanceof Error ? error.message : String(error)}`));
    return { ok: true };
  }
}
