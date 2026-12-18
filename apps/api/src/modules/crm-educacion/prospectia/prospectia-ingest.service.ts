import { initialAdvisor, lockProgram } from '../educacion-advisor';
import { matchOpenCycle } from '../educacion-intake.service';
import { EducacionWaQueueService } from '../educacion-wa-queue.service';
import { Injectable, Logger, Optional } from '@nestjs/common';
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
  prospectiaWhatsappUserId,
} from './prospectia-mapping';
import { rememberSignals, resolvePersonBySignals } from '../educacion-person-identity';
import { EducacionCaptacionService } from '../educacion-captacion.service';
import { matchWhatsappLink } from '../../links/whatsapp-ref.util';

const CURSOR_ID = 'default';
const CHANNEL = 'prospectia';
/** Actividad que llega poco después de cerrar (despedida, etiqueta) no es «volvió a escribir». */
export const RETURN_GRACE_MS = 24 * 60 * 60 * 1000;
const PAGE_DELAY_MS = 600;
const MAX_PAGES_PER_RUN = 20;
/** Primera pasada incremental sin marca previa: 14 días hacia atrás. */
const FIRST_PASS_MS = 14 * 24 * 60 * 60_000;
const WATERMARK_MARGIN_MS = 10 * 60_000;

/** Fallos seguidos que ya no son de un contacto, sino de la API o de la base. */
const MAX_CONSECUTIVE_FAILURES = 5;

/** Ciclos de un contacto de Prospectia: el que abrió y los de otro canal a los que se unió (llegada «contacto:ciclo»). */
const contactCyclesWhere = (externalId: string): Prisma.EducacionOpportunityWhereInput => ({ OR: [
  { channel: CHANNEL, externalId },
  { captures: { some: { sourceChannel: CHANNEL, externalId: { startsWith: `${externalId}:` } } } },
] });

/** Contacto de Prospectia del ciclo; si el ciclo nació en otro canal, el de la llegada que se unió. */
export const prospectiaContactOf = (cycle: { channel: string; externalId: string; captures: Array<{ externalId: string }> }) =>
  Number(cycle.channel === CHANNEL ? cycle.externalId : cycle.captures[0]?.externalId.split(':')[0]);
export const prospectiaArrival = {
  where: { sourceChannel: CHANNEL }, orderBy: { createdAt: 'asc' as const }, take: 1, select: { externalId: true },
};

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

@Injectable()
export class ProspectiaIngestService {
  private readonly logger = new Logger(ProspectiaIngestService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly prospectia: ProspectiaClientService,
    private readonly jobs: BackgroundJobsService,
    @Optional() private readonly captacion?: EducacionCaptacionService,
    @Optional() private readonly waQueue?: EducacionWaQueueService,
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
      let consecutive = 0;
      let retryFrom: number | null = null;
      const failures: string[] = [];

      while (pagesDone < opts.maxPages) {
        const listed = await this.prospectia.listContactsPage(page, incremental ? '-last_activity_at' : undefined);
        if (!listed.contacts.length) { passDone = true; break; }

        for (const contact of listed.contacts) {
          if (incremental && ((contact.last_activity_at ?? contact.created_at ?? 0) * 1000) < watermark) {
            passDone = true;
            break;
          }
          try {
            const result = await this.upsertFromProspectiaContact(contact);
            if (result === 'created') created += 1;
            else if (result === 'updated') updated += 1;
            else skipped += 1;
            consecutive = 0;
          } catch (error) {
            // Un contacto con un dato roto no detiene a los demás.
            consecutive += 1;
            if (consecutive >= MAX_CONSECUTIVE_FAILURES) throw error;
            const message = error instanceof Error ? error.message : String(error);
            this.logger.warn(`Prospectia contacto ${contact.id}: ${message}`);
            failures.push(`${contact.id}: ${message.slice(0, 120)}`);
            const seen = (contact.last_activity_at ?? contact.created_at ?? 0) * 1000;
            retryFrom = Math.min(retryFrom ?? seen, seen);
          }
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
        // Lo que falló se vuelve a leer en las pasadas siguientes, hasta 24 h después de su última actividad.
        const next = retryFrom === null ? passStart.getTime()
          : Math.min(passStart.getTime(), Math.max(retryFrom, passStart.getTime() - 24 * 60 * 60_000));
        await this.prisma.educacionProspectiaCursor.update({
          where: { id: CURSOR_ID },
          data: { watermarkAt: new Date(next), passStartedAt: null, lastPage: 1 },
        });
      }

      await this.prisma.educacionProspectiaCursor.update({
        where: { id: CURSOR_ID },
        data: {
          lastRunStatus: 'ok',
          lastRunAt: new Date(),
          lastError: failures.length ? `${failures.length} contacto(s) sin guardar. ${failures.join(' · ')}`.slice(0, 500) : null,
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
    // WhatsApp con @usuario puede llegar sin teléfono: el BSUID basta para reconocerlo.
    const waUserId = prospectiaWhatsappUserId(contact);
    if (!phone && !email && !waUserId) return 'skipped';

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

    const latest = await this.prisma.educacionOpportunity.findFirst({
      where: contactCyclesWhere(externalId),
      orderBy: { createdAt: 'desc' },
      include: { person: true },
    });
    // Ciclo cerrado y la persona vuelve: ciclo nuevo. Abierto: el mismo ciclo, aunque cambie el curso.
    const returned = Boolean(latest?.closedAt && isReturn(latest.closedAt, lastInteractionAt));
    const existing = returned ? null : latest;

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
      interestCourse: enrichment.interestCourse,
    };

    if (existing) {
      const native = existing.channel === CHANNEL;
      const course = native ? courseChange(existing, enrichment.interestCourse) : {};
      await rememberSignals(this.prisma, existing.personId, {
        phone, email, name, lastName, waUserId, prospectiaContactId: externalId,
      });
      await this.prisma.$transaction([
        this.prisma.educacionOpportunity.update({
          where: { id: existing.id },
          // El ciclo de otro canal conserva los datos de su propia llegada.
          data: {
            ...(native ? channelData : { prospectiaStatus: enrichment.prospectiaStatus, leadScore: enrichment.leadScore }),
            ...course, ...(hasProspectiaChat ? { cameWithInbound: true } : {}),
          },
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

    const link = linkedConversation ? await this.oneLink(linkedConversation, returned ? latest?.closedAt : null) : null;
    const directory = await this.waQueue?.advisorDirectory().catch(() => []) ?? [];
    const saved = await this.prisma.$transaction(async tx => {
      const personId = latest?.personId ?? (await resolvePersonBySignals(tx, {
        phone, email, name, lastName, waUserId, prospectiaContactId: externalId,
      }, { channel: CHANNEL, externalId })).personId;
      // La conversación pasa al ciclo nuevo: la etapa se sincroniza con un solo ciclo por conversación.
      if (latest && linkedConversation && latest.prospectiaConversationId === linkedConversation) {
        await tx.educacionOpportunity.update({ where: { id: latest.id }, data: { prospectiaConversationId: null } });
      }
      await lockProgram(tx, personId, enrichment.category);
      const course = enrichment.interestCourse ?? link?.curso ?? null;
      const open = matchOpenCycle(await tx.educacionOpportunity.findMany({
        where: { personId, category: enrichment.category, closedAt: null }, orderBy: { createdAt: 'desc' },
      }), course);
      if (open) {
        // Ya tiene un ciclo abierto por otro canal: es otra llegada de ese ciclo.
        await tx.educacionCapture.upsert({
          where: { sourceChannel_externalId: { sourceChannel: CHANNEL, externalId: `${externalId}:${open.id}` } },
          create: {
            sourceChannel: CHANNEL, externalId: `${externalId}:${open.id}`, personId, opportunityId: open.id,
            sourceLabel: channelData.sourceLabel, payload,
          },
          update: {},
        });
        await tx.educacionOpportunity.update({ where: { id: open.id }, data: {
          prospectiaStatus: enrichment.prospectiaStatus, leadScore: enrichment.leadScore,
          prospectiaConversationId: open.prospectiaConversationId ?? linkedConversation,
          interestCourse: open.interestCourse?.trim() || course,
          ...(hasProspectiaChat ? { cameWithInbound: true } : {}),
          ...(!open.lastInteractionAt || open.lastInteractionAt < lastInteractionAt ? { lastInteractionAt } : {}),
        } });
        return { id: open.id, result: 'updated' as const };
      }
      // Sin titular en ONE, hereda a quien ya tiene la conversación en Prospectia (si está habilitado).
      const advisorEmail = await initialAdvisor(tx, personId, enrichment.category, directory, enrichment.advisorEmail);
      const now = new Date();
      const created = await tx.educacionOpportunity.create({
        data: {
          advisorEmail, nextActionOwnerEmail: advisorEmail,
          ...(enrichment.stageSlug === 'por_contactar'
            ? { nextActionType: 'primer_contacto', nextActionAt: now, deadlineStartedAt: now, inactivitySide: 'team' } : {}),
          personId,
          channel: CHANNEL,
          externalId,
          ...channelData,
          ...(link ? { payload: { ...(payload as Prisma.JsonObject), link } } : {}),
          ...initialCommercialData,
          ...(link?.curso && !initialCommercialData.interestCourse ? { interestCourse: link.curso } : {}),
          ...(link?.sede ? { interestSede: link.sede } : {}),
          prospectiaConversationId: linkedConversation,
          cameWithInbound: hasProspectiaChat,
          lastInteractionAt,
        },
      });
      return { id: created.id, result: 'created' as const };
    });
    await this.captacion?.fillOne(saved.id).catch(error => this.logger.warn(`Captación: ${error}`));
    return saved.result;
  }

  /** Enlace de ONE con el que la persona escribió a Prospectia (primer mensaje del ciclo). Sin API o sin enlace: null. */
  private async oneLink(conversationId: number, since?: Date | null) {
    if (!this.captacion) return null;
    try {
      const text = await this.prospectia.firstClientMessage(conversationId, since);
      const catalog = await this.captacion.linkCatalog();
      const hit = matchWhatsappLink(text, catalog);
      const item = hit && !hit.ambiguous ? catalog.find(entry => entry.slug === hit.slug) : undefined;
      return item ? {
        slug: item.slug, tag: item.tags[0] ?? item.slug, first_message_text: text,
        curso: item.curso ?? null, programa: item.programa ?? null, sede: item.sede ?? null,
      } : null;
    } catch (error) {
      this.logger.warn(`Enlace en Prospectia ${conversationId}: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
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
      whatsapp_user_id: input.whatsapp_user_id || result.contact.whatsapp_user_id,
    };
    await this.upsertFromProspectiaContact(contact, {
      advisorEmail: result.advisorEmail,
      category: input.category ?? 'general',
    });
    const opportunity = await this.prisma.educacionOpportunity.findFirst({
      where: contactCyclesWhere(String(result.contact.id)),
      orderBy: { createdAt: 'desc' },
      include: { person: true },
    });
    return { ok: true as const, match: result.match, opportunity };
  }

  private async ensureCursor() {
    return this.prisma.educacionProspectiaCursor.upsert({
      where: { id: CURSOR_ID },
      create: { id: CURSOR_ID },
      update: {},
    });
  }
}

export function isReturn(closedAt: Date, lastInteractionAt: Date) {
  return lastInteractionAt.getTime() > closedAt.getTime() + RETURN_GRACE_MS;
}

/**
 * Curso que cambió en Prospectia con el ciclo abierto: se actualiza y el anterior queda en las opciones.
 * Solo si cambió allá (no pisa un curso que el asesor corrigió en ONE).
 */
export function courseChange(
  opp: { closedAt: Date | null; interestCourse: string | null; interestOptions: unknown; payload: unknown },
  incoming: string | null | undefined,
): { interestCourse?: string; interestOptions?: Prisma.InputJsonValue } {
  const next = incoming?.trim();
  const payload = opp.payload && typeof opp.payload === 'object' ? opp.payload as { enrichment?: { interestCourse?: string | null } } : {};
  const before = payload.enrichment?.interestCourse?.trim();
  if (opp.closedAt || !next || next === before || next === opp.interestCourse?.trim()) return {};
  const options = Array.isArray(opp.interestOptions) ? opp.interestOptions as Array<{ course?: string; sede?: string }> : [];
  const seen = new Set(options.map(item => item.course?.trim().toLowerCase()));
  const add = [opp.interestCourse?.trim(), next].filter((c): c is string => Boolean(c) && !seen.has(c!.toLowerCase()));
  return { interestCourse: next, interestOptions: [...options, ...add.map(course => ({ course }))] };
}
