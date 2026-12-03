import type { EmailDeliveryQuotaDto } from '@mali-one/shared';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export const SES_DAILY_SEND_LIMIT = 53_000;
export const SES_QUOTA_WINDOW_MS = 24 * 60 * 60 * 1_000;

@Injectable()
export class EmailDeliveryQuotaService {
  constructor(private readonly prisma: PrismaService) {}

  async estimate(): Promise<EmailDeliveryQuotaDto> {
    const measuredAt = new Date();
    const used = await this.prisma.emailSend.count({
      where: {
        sentAt: {
          gt: new Date(measuredAt.getTime() - SES_QUOTA_WINDOW_MS),
          lte: measuredAt,
        },
      },
    });

    return {
      used,
      limit: SES_DAILY_SEND_LIMIT,
      remaining: Math.max(0, SES_DAILY_SEND_LIMIT - used),
      measuredAt: measuredAt.toISOString(),
    };
  }
}
