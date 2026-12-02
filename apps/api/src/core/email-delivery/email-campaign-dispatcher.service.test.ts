import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { ConfigService } from '@nestjs/config';
import { EmailCampaignStatus, EmailSendStatus, type Prisma } from '@prisma/client';
import { EmailCampaignDispatcherService } from './email-campaign-dispatcher.service';

const now = Date.UTC(2026, 11, 2, 14);
const day = 24 * 60 * 60 * 1000;
const sentAt = new Date(now - day + 30_000);

function setup(t: TestContext, recentCount: number, sendError?: Error) {
  const campaign = {
    id: 'campaign',
    audienceArea: 'malichimp',
    status: EmailCampaignStatus.queued,
    subjectSnapshot: 'Asunto',
    htmlSnapshot: '<p>Contenido</p>',
  };
  const candidates = [{ id: 'a' }, { id: 'b' }];
  const emailCampaign = {
    findFirst: t.mock.fn(async ({ where }: Prisma.EmailCampaignFindFirstArgs) =>
      where?.audienceArea ? null : campaign,
    ),
    updateMany: t.mock.fn(async (_query: Prisma.EmailCampaignUpdateManyArgs) => ({ count: 1 })),
    update: async () => ({}),
  };
  const emailSend = {
    findMany: async ({ where, select, skip = 0, take = 0 }: Prisma.EmailSendFindManyArgs) => {
      if (!select?.sentAt) return candidates;
      const cutoff = (where?.sentAt as Prisma.DateTimeNullableFilter).gt as Date;
      const size = sentAt > cutoff ? Math.max(0, Math.min(take, recentCount - skip)) : 0;
      return Array.from({ length: size }, () => ({ sentAt }));
    },
    findUniqueOrThrow: async ({ where }: Prisma.EmailSendFindUniqueOrThrowArgs) => ({
      id: where.id,
      email: `${where.id}@example.com`,
      openToken: 'token',
      status: EmailSendStatus.pending,
      claimedAt: new Date(),
      attemptCount: 3,
    }),
    updateMany: t.mock.fn(async (_query: Prisma.EmailSendUpdateManyArgs) => ({ count: 1 })),
    update: async () => ({}),
    count: async () => 1,
  };
  const prisma = {
    emailCampaign,
    emailSend,
    emailGlobalSuppression: { findUnique: async () => null },
    $queryRaw: async () => [{ id: 'contact' }],
    $transaction: async (writes: Promise<unknown>[]) => Promise.all(writes),
  };
  const sendHtml = t.mock.fn(async (_message: { to: string }) => {
    if (sendError) throw sendError;
    return { messageId: 'ses-message' };
  });
  const delivery = { status: { configured: true }, sendHtml };
  const tracking = { publicUrl: (path: string) => path, inject: (html: string) => html };
  const config = new ConfigService({ SES_SEND_RATE_PER_SECOND: '30' });
  const dispatcher = new EmailCampaignDispatcherService(
    prisma as never,
    delivery as never,
    tracking as never,
    config,
  );
  return { dispatcher, emailCampaign, emailSend, sendHtml };
}

test('MALICHIMP limita el lote al cupo restante y aplica el máximo de 14 envíos por segundo', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
  const { dispatcher, sendHtml } = setup(t, 52_999);
  let completed = false;
  const processing = dispatcher.processQueue().then(() => { completed = true; });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(sendHtml.mock.callCount(), 1);
  t.mock.timers.tick(71);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(completed, false);
  t.mock.timers.tick(1);
  await processing;
  assert.equal(sendHtml.mock.callCount(), 1);
});

test('MALICHIMP deja la audiencia en cola hasta que un envío anterior sale de la ventana de 24 horas', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const { dispatcher, emailCampaign, emailSend, sendHtml } = setup(t, 53_000);
  await dispatcher.processQueue();
  assert.equal(sendHtml.mock.callCount(), 0);
  assert.equal(emailSend.updateMany.mock.callCount(), 0);
  assert.equal(emailCampaign.updateMany.mock.calls.some(({ arguments: [query] }) =>
    query.data.status === EmailCampaignStatus.sending,
  ), false);

  await dispatcher.processQueue();
  assert.deepEqual(emailCampaign.findFirst.mock.calls.at(-1)?.arguments[0].where?.audienceArea, {
    not: 'malichimp',
  });
  t.mock.timers.setTime(now + 30_000);
  await dispatcher.processQueue();
  assert.equal(sendHtml.mock.callCount(), 2);
});

test('un rechazo por cuota de SES pausa MALICHIMP y restituye el intento al destinatario', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const { dispatcher, emailSend, sendHtml } = setup(t, 0, new Error('Daily message quota exceeded.'));
  await dispatcher.processQueue();
  assert.equal(sendHtml.mock.callCount(), 1);
  assert.deepEqual(emailSend.updateMany.mock.calls[1]?.arguments[0].data, {
    attemptCount: { decrement: 1 },
    claimedAt: null,
    nextAttemptAt: new Date(now + 10 * 60 * 1000),
    error: 'Daily message quota exceeded.',
  });
  await dispatcher.processQueue();
  assert.equal(sendHtml.mock.callCount(), 1);
});
