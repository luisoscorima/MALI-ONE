import assert from 'node:assert/strict';
import test from 'node:test';
import type { Prisma } from '@prisma/client';
import { EmailDeliveryQuotaService } from './email-delivery-quota.service';

test('estima la cuota sobre todos los envíos registrados en las últimas 24 horas', async (t) => {
  const measuredAt = new Date('2026-12-02T23:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now: measuredAt });
  const count = t.mock.fn(async (_args: Prisma.EmailSendCountArgs) => 12_500);
  const quota = new EmailDeliveryQuotaService({ emailSend: { count } } as never);

  assert.deepEqual(await quota.estimate(), {
    used: 12_500,
    limit: 53_000,
    remaining: 40_500,
    measuredAt: measuredAt.toISOString(),
  });
  assert.deepEqual(count.mock.calls[0]?.arguments[0], {
    where: { sentAt: { gt: new Date('2026-12-01T23:00:00Z'), lte: measuredAt } },
  });
});

test('muestra cero envíos disponibles cuando el registro supera la cuota', async () => {
  const quota = new EmailDeliveryQuotaService({
    emailSend: { count: async () => 54_189 },
  } as never);

  const estimate = await quota.estimate();
  assert.equal(estimate.used, 54_189);
  assert.equal(estimate.remaining, 0);
});
