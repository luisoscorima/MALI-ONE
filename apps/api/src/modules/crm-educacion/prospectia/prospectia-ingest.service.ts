import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { BackgroundJobType, Prisma } from '@prisma/client';
import { BackgroundJobsService } from '../../../core/background-jobs/background-jobs.service';
import { isBackgroundProcess, shouldEnqueueBackgroundWork } from '../../../core/process-role';
import { PrismaService } from '../../../core/prisma/prisma.service';
import {
  ProspectiaClientService,
  prospectiaOnlyConversationIds,
  type ProspectiaContact,
} from './prospectia-client.service';
import {
  enrichFromProspectiaConversation,
  prospectiaSourceLabel,
} from './prospectia-mapping';

const CURSOR_ID = 'default';
const CHANNEL = 'prospectia';
const PAGE_DELAY_MS = 600;
const MAX_PAGES_PER_RUN = 20;
/** Primera pasada incremental sin marca previa: 14 días hacia atrás. */
const FIRST_PASS_MS = 14 * 24 * 60 * 60_000;
const WATERMARK_MARGIN_MS = 10 * 60_000;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mergePhonesJson(existing: unknown, phone: string | null | undefined): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  const next = String(phone ?? '').trim();
  const list = Array.isArray(existing)
    ? existing.map((item) => String(item)).filter(Boolean)
    : [];
  if (next && !list.includes(next)) list.push(next);
  return list.length ? (list as Prisma.InputJsonValue) : Prisma.JsonNull;
}

@Injectable()
export class ProspectiaIngestService {
  private readonly logger = new Logger(ProspectiaIngestService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly prospectia: ProspectiaClientService,
    private readonly jobs: BackgroundJobsService,
  ) {}

  async status() {
    const cursor = await this.ensureCursor();
    return {
      enabled: this.prospectia.enabled,
      running: this.running || cursor.lastRunStatus === 'running',
      lastPolledAt: cursor.lastPolledAt?.toISOString() ?? null,
      lastPage: cursor.lastPage,
      lastSeenExternalId: cursor.lastSeenExternalId,
      lastRunStatus: cursor.lastRunStatus,
      lastRunAt: cursor.lastRunAt?.toISOString() ?? null,
      lastError: cursor.lastError,
      processedTotal: cursor.processedTotal,
      lastRunCreated: cursor.lastRunCreated,
      lastRunUpdated: cursor.lastRunUpdated,
      lastRunSkipped: cursor.lastRunSkipped,
    };
  }

  /** Cron cada 10 min (Lima). Sin token no corre. */
  @Cron('0 */10 * * * *', { timeZone: 'America/Lima' })
  async cronIngest() {
    if (!isBackgroundProcess()) return;
    if (!this.prospectia.enabled || prospectiaOnlyConversationIds()) return;
    await this.run({ mode: 'incremental', maxPages: MAX_PAGES_PER_RUN });
  }

  async start(
    opts?: { mode?: 'incremental' | 'backfill'; maxPages?: number },
    startOpts?: { forceLocal?: boolean },
  ) {
    if (!this.prospectia.enabled) {
      return { started: false, reason: 'no_token' as const };
    }
    if (!startOpts?.forceLocal && shouldEnqueueBackgroundWork()) {
      await this.jobs.enqueue(BackgroundJobType.prospectia_ingest, {
        mode: opts?.mode ?? 'incremental',
        maxPages: opts?.maxPages ?? MAX_PAGES_PER_RUN,
      });
      return { started: true as const, queued: true as const };
    }
    if (this.running) {
      return { started: false, reason: 'already_running' as const };
    }
    const runOpts = {
      mode: opts?.mode ?? 'incremental' as const,
      maxPages: opts?.maxPages ?? MAX_PAGES_PER_RUN,
    };
    if (startOpts?.forceLocal) {
      await this.run(runOpts);
    } else {
      void this.run(runOpts);
    }
    return { started: true as const };
  }

  async run(opts: { mode: 'incremental' | 'backfill'; maxPages: number }) {
    if (this.running) return;
    this.running = true;
    let created = 0;
    let updated = 0;
    let skipped = 0;
    try {
      await this.prisma.educacionProspectiaCursor.upsert({
        where: { id: CURSOR_ID },
        create: {
          id: CURSOR_ID,
          lastRunStatus: 'running',
          lastRunAt: new Date(),
          lastError: null,
        },
        update: {
          lastRunStatus: 'running',
          lastRunAt: new Date(),
          lastError: null,
          lastRunCreated: 0,
          lastRunUpdated: 0,
          lastRunSkipped: 0,
        },
      });

      const cursor = await this.ensureCursor();
      // Incremental: de la actividad más reciente hacia atrás, hasta la marca de la pasada anterior.
      // Una pasada larga sigue en la próxima corrida desde lastPage.
      const incremental = opts.mode === 'incremental';
      const runStart = new Date();
      const passStart = (incremental && cursor.passStartedAt) || runStart;
      const watermark = (cursor.watermarkAt ?? new Date(runStart.getTime() - FIRST_PASS_MS)).getTime() - WATERMARK_MARGIN_MS;
      let page = incremental && cursor.passStartedAt ? Math.max(1, cursor.lastPage || 1) : 1;
      let pagesDone = 0;
      let lastSeen: string | null = cursor.lastSeenExternalId;
      let passDone = false;

      while (pagesDone < opts.maxPages) {
        const listed = await this.prospectia.listContactsPage(page, incremental ? '-last_activity_at' : undefined);
        if (!listed.contacts.length) { passDone = true; break; }

        for (const contact of listed.contacts) {
          if (incremental && ((contact.last_activity_at ?? contact.created_at ?? 0) * 1000) < watermark) {
            passDone = true;
            break;
          }
          const result = await this.upsertFromProspectiaContact(contact);
          if (result === 'created') created += 1;
          else if (result === 'updated') updated += 1;
          else skipped += 1;
          if (contact.id) lastSeen = String(contact.id);
          await sleep(PAGE_DELAY_MS);
        }

        pagesDone += 1;
        const nextPage = page + 1;
        if (!listed.hasMore) passDone = true;
        await this.prisma.educacionProspectiaCursor.update({
          where: { id: CURSOR_ID },
          data: {
            lastPage: listed.hasMore ? nextPage : page,
            ...(incremental ? { passStartedAt: passStart } : {}),
            lastSeenExternalId: lastSeen,
            lastPolledAt: new Date(),
            lastRunCreated: created,
            lastRunUpdated: updated,
            lastRunSkipped: skipped,
            processedTotal: { increment: listed.contacts.length },
          },
        });

        if (passDone) break;
        page = nextPage;
      }
      if (incremental && passDone) {
        await this.prisma.educacionProspectiaCursor.update({
          where: { id: CURSOR_ID },
          data: { watermarkAt: passStart, passStartedAt: null, lastPage: 1 },
        });
      }

      await this.prisma.educacionProspectiaCursor.update({
        where: { id: CURSOR_ID },
        data: {
          lastRunStatus: 'ok',
          lastRunAt: new Date(),
          lastError: null,
          lastRunCreated: created,
          lastRunUpdated: updated,
          lastRunSkipped: skipped,
        },
      });
      this.logger.log(
        `Prospectia ingest ${opts.mode}: created=${created} updated=${updated} skipped=${skipped}`,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Prospectia ingest falló: ${message}`);
      await this.prisma.educacionProspectiaCursor.update({
        where: { id: CURSOR_ID },
        data: {
          lastRunStatus: 'error',
          lastRunAt: new Date(),
          lastError: message.slice(0, 500),
          lastRunCreated: created,
          lastRunUpdated: updated,
          lastRunSkipped: skipped,
        },
      }).catch(() => undefined);
    } finally {
      this.running = false;
    }
  }

  async upsertFromProspectiaContact(
    contact: ProspectiaContact,
    extras?: { advisorEmail?: string | null; category?: string },
  ): Promise<'created' | 'updated' | 'skipped'> {
    if (!contact?.id) return 'skipped';
    const phone = contact.phone_number
      ? this.prospectia.normalizePhone(contact.phone_number)
      : null;
    const email = contact.email?.trim().toLowerCase() || null;
    if (!phone && !email) return 'skipped';

    const { name, lastName } = this.prospectia.splitName(contact.name);
    const conversation = await this.prospectia.primaryConversation(contact.id);
    const enrichment = {
      ...enrichFromProspectiaConversation({
        labels: conversation?.labels ?? contact.labels ?? [],
        customAttributes: conversation?.custom_attributes ?? null,
        contactAttributes: contact.custom_attributes ?? null,
        contactLeadScore: contact.last_lead_scoring ?? null,
        assigneeEmail:
          extras?.advisorEmail !== undefined
            ? extras.advisorEmail
            : conversation?.meta?.assignee?.email ?? null,
        teamName: conversation?.meta?.team?.name ?? null,
        inboxId: conversation?.inbox_id ?? null,
      }),
    };
    if (extras?.category === 'ca' || extras?.category === 'ep' || extras?.category === 'general') {
      enrichment.category = extras.category;
    }
    const externalId = String(contact.id);
    const lastActivity = Math.max(contact.last_activity_at ?? 0, conversation?.last_activity_at ?? 0);
    const lastInteractionAt = lastActivity
      ? new Date(lastActivity * 1000)
      : contact.created_at
        ? new Date(contact.created_at * 1000)
        : new Date();

    const payload = {
      contact,
      conversation: conversation
        ? {
            id: conversation.id,
            status: conversation.status,
            inbox_id: conversation.inbox_id,
            labels: conversation.labels,
            custom_attributes: conversation.custom_attributes,
            additional_attributes: conversation.additional_attributes,
            meta: conversation.meta,
            last_activity_at: conversation.last_activity_at,
            created_at: conversation.created_at,
          }
        : null,
      enrichment,
    } as unknown as Prisma.InputJsonValue;

    const existing = await this.prisma.educacionOpportunity.findUnique({
      where: { channel_externalId: { channel: CHANNEL, externalId } },
      include: { person: true },
    });

    /** Solo contacto Prospectia = sin conversación Chatwoot. No mira mali-whatsapp. */
    const hasProspectiaChat = Boolean(conversation?.id);
    const conversationId = conversation?.id;
    const linkedConversation = typeof conversationId === 'number' && Number.isInteger(conversationId)
      && conversationId > 0 && conversationId <= 2147483647 ? conversationId : null;
    const channelData = {
      prospectiaStatus: enrichment.prospectiaStatus,
      leadScore: enrichment.leadScore,
      sourceLabel: prospectiaSourceLabel({
        fromMeta: enrichment.fromMeta,
        interestCourse: enrichment.interestCourse,
        inboxLabel: enrichment.inbox?.label ?? null,
      }),
      payload,
    };
    const initialCommercialData = {
      category: enrichment.category,
      stageSlug: enrichment.stageSlug,
      advisorEmail: enrichment.advisorEmail,
      interestCourse: enrichment.interestCourse,
      // venta_exitosa_* histórica = comprobante enviado → Pago reportado (no cierra).
      ...(enrichment.paymentReportedOnly
        ? {
            paymentReportedAt: lastInteractionAt,
            paymentReviewPending: true,
            inactivitySide: 'caja' as const,
            closedAt: null,
            closeReason: null,
          }
        : enrichment.stageSlug === 'venta_exitosa'
          ? {
              closedAt: lastInteractionAt,
              closeReason: 'venta_exitosa',
            }
          : {}),
    };

    if (existing) {
      await this.prisma.$transaction([
        this.prisma.educacionPerson.update({
          where: { id: existing.personId },
          data: {
            phone: phone ?? existing.person.phone,
            email: email ?? existing.person.email,
            name: name ?? existing.person.name,
            lastName: lastName ?? existing.person.lastName,
            prospectiaContactId: externalId,
            phones: mergePhonesJson(existing.person.phones, phone),
          },
        }),
        this.prisma.educacionOpportunity.update({
          where: { id: existing.id },
          data: { ...channelData, ...(hasProspectiaChat ? { cameWithInbound: true } : {}) },
        }),
        this.prisma.educacionOpportunity.updateMany({
          where: { id: existing.id, OR: [{ lastInteractionAt: null }, { lastInteractionAt: { lt: lastInteractionAt } }] },
          data: { lastInteractionAt },
        }),
        ...(linkedConversation ? [this.prisma.educacionOpportunity.updateMany({
          where: { id: existing.id, prospectiaConversationId: null },
          data: { prospectiaConversationId: linkedConversation },
        })] : []),
      ]);
      return 'updated';
    }

    const person = await this.findOrCreatePerson({
      phone,
      email,
      name,
      lastName,
      prospectiaContactId: externalId,
    });
    await this.prisma.educacionOpportunity.create({
      data: {
        personId: person.id,
        channel: CHANNEL,
        externalId,
        commercialAuthority: 'one',
        ...channelData,
        ...initialCommercialData,
        prospectiaConversationId: linkedConversation,
        cameWithInbound: hasProspectiaChat,
        lastInteractionAt,
      },
    });
    return 'created';
  }

  /** Alta asistida: lookup por teléfono/username y crear oportunidad nativa. */
  async importByLookup(input: {
    phone?: string;
    username?: string;
    whatsapp_user_id?: string;
    category?: 'ca' | 'ep' | 'general';
    name?: string;
    lastName?: string;
    email?: string;
  }) {
    const result = await this.prospectia.lookup({
      key: 'manual-import',
      phone: input.phone,
      username: input.username,
      whatsapp_user_id: input.whatsapp_user_id,
    });
    if (result.match !== 'exists' || !result.contact?.id) {
      return {
        ok: false as const,
        match: result.match,
        opportunity: null,
      };
    }
    const contact: ProspectiaContact = {
      ...result.contact,
      name: input.name || result.contact.name,
      email: input.email || result.contact.email,
      phone_number: input.phone || result.contact.phone_number,
    };
    await this.upsertFromProspectiaContact(contact, {
      advisorEmail: result.advisorEmail,
      category: input.category ?? 'general',
    });
    const opportunity = await this.prisma.educacionOpportunity.findUnique({
      where: {
        channel_externalId: {
          channel: CHANNEL,
          externalId: String(result.contact.id),
        },
      },
      include: { person: true },
    });
    return { ok: true as const, match: result.match, opportunity };
  }

  private async findOrCreatePerson(input: {
    phone: string | null;
    email: string | null;
    name: string | null;
    lastName: string | null;
    prospectiaContactId?: string | null;
  }) {
    if (input.prospectiaContactId) {
      const byPx = await this.prisma.educacionPerson.findFirst({
        where: { prospectiaContactId: input.prospectiaContactId },
      });
      if (byPx) {
        return this.prisma.educacionPerson.update({
          where: { id: byPx.id },
          data: {
            phone: input.phone ?? byPx.phone,
            email: input.email ?? byPx.email,
            name: input.name ?? byPx.name,
            lastName: input.lastName ?? byPx.lastName,
            phones: mergePhonesJson(byPx.phones, input.phone),
          },
        });
      }
    }
    if (input.phone) {
      const byPhone = await this.prisma.educacionPerson.findFirst({
        where: { phone: input.phone },
      });
      if (byPhone) {
        return this.prisma.educacionPerson.update({
          where: { id: byPhone.id },
          data: {
            email: input.email ?? byPhone.email,
            name: input.name ?? byPhone.name,
            lastName: input.lastName ?? byPhone.lastName,
            prospectiaContactId: input.prospectiaContactId ?? byPhone.prospectiaContactId,
            phones: mergePhonesJson(byPhone.phones, input.phone),
          },
        });
      }
    }
    if (input.email) {
      const byEmail = await this.prisma.educacionPerson.findFirst({
        where: { email: input.email },
      });
      if (byEmail) {
        return this.prisma.educacionPerson.update({
          where: { id: byEmail.id },
          data: {
            phone: input.phone ?? byEmail.phone,
            name: input.name ?? byEmail.name,
            lastName: input.lastName ?? byEmail.lastName,
            prospectiaContactId: input.prospectiaContactId ?? byEmail.prospectiaContactId,
            phones: mergePhonesJson(byEmail.phones, input.phone),
          },
        });
      }
    }
    return this.prisma.educacionPerson.create({
      data: {
        phone: input.phone,
        email: input.email,
        name: input.name,
        lastName: input.lastName,
        prospectiaContactId: input.prospectiaContactId ?? null,
        phones: input.phone ? ([input.phone] as Prisma.InputJsonValue) : Prisma.JsonNull,
      },
    });
  }

  private async ensureCursor() {
    return this.prisma.educacionProspectiaCursor.upsert({
      where: { id: CURSOR_ID },
      create: { id: CURSOR_ID },
      update: {},
    });
  }
}
