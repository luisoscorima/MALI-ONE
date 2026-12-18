import { BadRequestException, Injectable, Logger, Optional } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { WhatsappCrmClientService } from '../../crm/whatsapp-crm-client.service';
import { recordReply, recordTouch } from '../educacion-touch';
import { AnuraClientService, type AnuraCdr } from './anura-client.service';
import { findPersonIdsByPhone, phoneKey } from '../educacion-person-phone';
import { cycleSearch, searchWords } from '../educacion-search';
import { EducacionIntakeService } from '../educacion-intake.service';

function digits(raw: string | null | undefined): string {
  return String(raw ?? '').replace(/\D/g, '');
}

function partyPhone(cdr: AnuraCdr): string | null {
  const raw = String(cdr.direction ?? '').toUpperCase() === 'IN' ? cdr.calling : cdr.called;
  let d = digits(raw);
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 9) d = `51${d}`;
  return d.length >= 10 ? d : null;
}

/**
 * Anura no distingue el buzón de la operadora: lo da como ANSWER. Saliente contestada con menos de 5 s cobrados =
 * contestó el buzón y el asesor colgó.
 */
export function mapResult(cdr: Pick<AnuraCdr, 'status' | 'direction' | 'billSeconds'>):
  'reached' | 'left_voicemail' | 'no_answer' | 'attempted' | 'other' {
  const s = String(cdr.status ?? '').toUpperCase();
  if (s === 'ANSWER') {
    const outbound = String(cdr.direction ?? '').toUpperCase() !== 'IN';
    return outbound && cdr.billSeconds != null && cdr.billSeconds < 5 ? 'left_voicemail' : 'reached';
  }
  if (s === 'NOANSWER' || s === 'BUSY') return 'no_answer';
  if (s === 'CANCEL' || s === 'CONGESTION') return 'attempted';
  return 'other';
}

function formatPhoneDisplay(raw: string | null | undefined): string | null {
  let d = digits(raw);
  if (d.startsWith('00')) d = d.slice(2);
  if (!d) return null;
  if (d.startsWith('51') && d.length >= 11) return `+${d}`;
  if (d.length === 9) return `+51${d}`;
  return d;
}

/** Extensión corta tal cual; número largo como +51… */
function formatEndpoint(raw: string | null | undefined): string | null {
  let d = digits(raw);
  if (d.startsWith('00')) d = d.slice(2);
  if (!d) return null;
  if (d.length <= 4) return d;
  return formatPhoneDisplay(raw);
}

function endpointsFromPayload(payload: unknown): {
  originNumber: string | null;
  destinationNumber: string | null;
  disposition: string | null;
} {
  if (!payload || typeof payload !== 'object') {
    return { originNumber: null, destinationNumber: null, disposition: null };
  }
  const cdr = normalizeWebhookPayload(payload as Record<string, unknown>);
  return {
    originNumber: formatEndpoint(cdr.calling),
    destinationNumber: formatEndpoint(cdr.called),
    disposition: cdr.status ? String(cdr.status).toUpperCase() : null,
  };
}

/**
 * Anura no trae el nombre del lead: `calledName`/`callingName` son etiqueta de ruta
 * ("PERU - RESTO - MOVIL") o del ramal ("Karol-108"). El nombre humano sale de ONE/WA.
 * Agente legible: "Karol-108" → "Karol".
 */
export function agentDisplayName(raw: string | null | undefined): string | null {
  const value = String(raw ?? '').trim();
  if (!value) return null;
  const stripped = value.replace(/[-_ ]?\d{2,4}$/, '').trim();
  return stripped || value;
}

/** Rutas Anura / no-persona: no son asesores. */
export function looksLikeRouteLabel(raw: string | null | undefined): boolean {
  const value = String(raw ?? '').trim();
  if (!value) return false;
  if (/\b(PERU|MOVIL|MÓVIL|FIJO|RESTO|NACIONAL|INTERNACIONAL)\b/i.test(value)) return true;
  if (/\s-\s/.test(value) && !/^\S+-\d{2,4}$/.test(value)) return true;
  return false;
}

function normalizeMatchKey(raw: string | null | undefined): string {
  return String(raw ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

type CrmAdvisorHit = { id: number; label: string };

/** Match Anura (Karol-108) ↔ catálogo CRM (label del asesor). */
export function matchCrmAdvisor(
  candidates: Array<string | null | undefined>,
  advisors: CrmAdvisorHit[],
): CrmAdvisorHit | null {
  const tokens = [...new Set(
    candidates
      .flatMap((raw) => {
        const value = String(raw ?? '').trim();
        if (!value || looksLikeRouteLabel(value)) return [];
        const display = agentDisplayName(value);
        return [value, display].filter(Boolean) as string[];
      })
      .map(normalizeMatchKey)
      .filter((token) => token.length >= 3 && !/^\d+$/.test(token)),
  )];
  if (!tokens.length || !advisors.length) return null;

  let best: (CrmAdvisorHit & { score: number }) | null = null;
  for (const advisor of advisors) {
    const advKey = normalizeMatchKey(advisor.label);
    if (!advKey) continue;
    const advParts = advKey.split(/\s+/).filter(Boolean);
    const advFirst = advParts[0] ?? '';
    for (const token of tokens) {
      const tokFirst = token.split(/\s+/)[0] ?? '';
      let score = 0;
      if (advKey === token) score = 100;
      else if (advFirst && tokFirst && advFirst === tokFirst && advFirst.length >= 3) score = 80;
      else if (tokFirst.length >= 4 && advKey.includes(tokFirst)) score = 65;
      else if (advFirst.length >= 4 && token.includes(advFirst)) score = 55;
      if (score > (best?.score ?? 0)) best = { id: advisor.id, label: advisor.label, score };
    }
  }
  return best && best.score >= 55 ? { id: best.id, label: best.label } : null;
}

/**
 * Saliente → origen (account / callingName).
 * Entrante → destino (account / calledName), a veces.
 */
export function agentHintsFromCdr(cdr: AnuraCdr): string[] {
  const inbound = String(cdr.direction ?? '').toUpperCase() === 'IN';
  const account = String(cdr.account?.name ?? '').trim();
  const callingName = String(cdr.callingName ?? '').trim();
  const calledName = String(cdr.calledName ?? '').trim();
  const primary = inbound
    ? [account, calledName, callingName]
    : [account, callingName, calledName];
  return primary.filter((value) => value && !looksLikeRouteLabel(value));
}

export type AnuraCallFields = {
  phone: string | null;
  agentName: string | null;
  agentRaw: string | null;
  durationSeconds: number | null;
  talkSeconds: number | null;
  extension: string | null;
};

export function fieldsFromCdr(cdr: AnuraCdr): AnuraCallFields {
  const inbound = String(cdr.direction ?? '').toUpperCase() === 'IN';
  const hints = agentHintsFromCdr(cdr);
  const agentRaw = hints[0] ?? null;
  const talk = cdr.billSeconds != null ? Number(cdr.billSeconds) : null;
  const ring = cdr.duration != null ? Number(cdr.duration) : null;
  return {
    phone: formatPhoneDisplay(inbound ? cdr.calling : cdr.called),
    agentName: agentDisplayName(agentRaw),
    agentRaw,
    durationSeconds: talk != null && talk > 0 ? talk : ring,
    talkSeconds: talk,
    extension: inbound
      ? (digits(cdr.called).length <= 4 ? digits(cdr.called) : null)
      : (digits(cdr.calling).length <= 4 ? digits(cdr.calling) : null),
  };
}

/** Nota corta de respaldo (filas viejas sin payload). */
export function anuraCdrNote(cdr: AnuraCdr): string {
  const fields = fieldsFromCdr(cdr);
  return [fields.phone, fields.agentRaw, fields.durationSeconds != null ? `${fields.durationSeconds}s` : null]
    .filter(Boolean)
    .join(' · ')
    .slice(0, 500);
}

/** Tolera notas viejas ("200 → +51… · agente · 44s") y nuevas ("+51… · agente · 44s"). */
export function parseAnuraNote(notes: string | null | undefined): AnuraCallFields {
  if (!notes?.trim()) {
    return { phone: null, agentName: null, agentRaw: null, durationSeconds: null, talkSeconds: null, extension: null };
  }
  let text = notes.trim();
  text = text.replace(/^Anura CDR\s+\d+\s*·\s*/i, '');
  text = text.replace(/^(IN|OUT)\s*·\s*/i, '');
  text = text.replace(/^(ANSWER|CANCEL|NOANSWER|BUSY|CONGESTION)\s*·\s*/i, '');
  const chunks = text.split(/\s*·\s*/).map((part) => part.trim()).filter(Boolean);
  let phone: string | null = null;
  let agentRaw: string | null = null;
  let durationSeconds: number | null = null;
  let extension: string | null = null;
  for (const chunk of chunks) {
    const dur = chunk.match(/^(\d+)\s*s$/i);
    if (dur) {
      durationSeconds = Number(dur[1]);
      continue;
    }
    if (/→/.test(chunk)) {
      const [left, right] = chunk.split(/\s*→\s*/);
      if (digits(left).length <= 4) extension = digits(left) || null;
      phone = formatPhoneDisplay(right) || right || null;
      continue;
    }
    if (/^ramal\s+/i.test(chunk) || /^ext\s+/i.test(chunk)) {
      extension = digits(chunk) || null;
      continue;
    }
    const asPhone = formatPhoneDisplay(chunk);
    if (asPhone && digits(chunk).length >= 9) {
      phone = asPhone;
      continue;
    }
    if (!agentRaw) agentRaw = chunk;
  }
  return {
    phone,
    agentName: agentDisplayName(agentRaw),
    agentRaw,
    durationSeconds,
    talkSeconds: durationSeconds,
    extension,
  };
}

export function fieldsFromPayload(payload: unknown): AnuraCallFields | null {
  if (!payload || typeof payload !== 'object') return null;
  const raw = payload as Record<string, unknown>;
  // Webhooks guardan { ...cdr, _source, _hook }; el CDR puede ir anidado o plano.
  if (raw.cdr && typeof raw.cdr === 'object') return fieldsFromCdr(raw.cdr as AnuraCdr);
  return fieldsFromCdr(payload as AnuraCdr);
}

function pickStr(raw: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = raw[key];
    if (value == null) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return undefined;
}

function pickNum(raw: Record<string, unknown>, ...keys: string[]): number | undefined {
  for (const key of keys) {
    const value = raw[key];
    if (value == null || value === '') continue;
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

/** Inicio de la llamada: la importación lo trae en milisegundos; el webhook, como texto en hora de Lima («2026-12-18 13:02:52»). */
function pickDialTime(raw: Record<string, unknown>): number | undefined {
  const keys = ['dialTime', 'dial_time', 'startedAt', 'start', 'timestamp'];
  const ms = pickNum(raw, ...keys);
  if (ms != null) return ms;
  const text = pickStr(raw, ...keys);
  if (!text || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(text)) return undefined;
  const at = Date.parse(`${text.replace(' ', 'T')}-05:00`);
  return Number.isNaN(at) ? undefined : at;
}

/** Normaliza el JSON del webhook Anura al shape CDR (plantilla flexible). */
export function normalizeWebhookPayload(raw: Record<string, unknown>): AnuraCdr {
  const nested = raw.cdr && typeof raw.cdr === 'object'
    ? raw.cdr as Record<string, unknown>
    : raw;
  const accountRaw = nested.account;
  const accountObj = accountRaw && typeof accountRaw === 'object'
    ? accountRaw as Record<string, unknown>
    : null;
  const accountName = pickStr(nested, 'accountName', 'account_name', 'agentName', 'agent')
    || (accountObj ? pickStr(accountObj, 'name') : undefined);
  const accountId = accountObj ? pickNum(accountObj, 'id') : pickNum(nested, 'accountId', 'account_id');
  let id = pickNum(nested, 'id', 'cdrId', 'cdr_id', 'callId', 'call_id');
  const calling = pickStr(nested, 'calling', 'origin', 'from', 'caller');
  const called = pickStr(nested, 'called', 'destination', 'to', 'callee');
  const dialTime = pickDialTime(nested);
  if (id == null) {
    // Sin id de CDR: huella estable para no duplicar el mismo END.
    const stamp = [dialTime ?? Date.now(), calling ?? '', called ?? ''].join('|');
    id = Math.abs([...stamp].reduce((acc, ch) => ((acc * 31) + ch.charCodeAt(0)) | 0, 0));
  }
  return {
    id,
    direction: pickStr(nested, 'direction', 'dir'),
    status: pickStr(nested, 'status', 'disposition', 'state'),
    calling,
    called,
    callingName: pickStr(nested, 'callingName', 'calling_name'),
    calledName: pickStr(nested, 'calledName', 'called_name'),
    dialTime,
    duration: pickNum(nested, 'duration'),
    billSeconds: pickNum(nested, 'billSeconds', 'bill_seconds', 'talkTime', 'talk_seconds'),
    wasRecorded: nested.wasRecorded === true || nested.wasRecorded === 'true',
    lastAction: pickStr(nested, 'lastAction', 'last_action') ?? null,
    routePriceTypeName: pickStr(nested, 'routePriceTypeName', 'route') ?? null,
    price: pickNum(nested, 'price'),
    account: accountName || accountId != null
      ? { id: accountId, name: accountName ?? null }
      : null,
  };
}

function personLabel(person: { name?: string | null; lastName?: string | null } | null | undefined): string | null {
  if (!person) return null;
  const label = [person.name, person.lastName].filter(Boolean).join(' ').trim();
  return label || null;
}

function resultPhrase(result: string): string {
  if (result === 'reached') return 'contestó';
  if (result === 'no_answer') return 'no contestó';
  if (result === 'attempted') return 'no se completó';
  if (result === 'left_voicemail') return 'dejó buzón';
  if (result === 'bounced') return 'rebotó';
  return 'otro resultado';
}

/** Ej.: "Juanita llamó a Pepito (+5193…) · contestó · 44 s" */
export function humanAnuraSummary(input: {
  direction: string;
  result: string;
  contactName: string | null;
  phone: string | null;
  agentName: string | null;
  durationSeconds: number | null;
}): string {
  const who = input.contactName || 'un contacto';
  const phone = input.phone ? ` (${input.phone})` : '';
  const agent = input.agentName || 'un asesor';
  const dur = input.durationSeconds != null ? ` · ${input.durationSeconds} s` : '';
  const outcome = resultPhrase(input.result);
  if (input.direction === 'inbound') {
    return `${who}${phone} llamó · atendió ${agent} · ${outcome}${dur}`;
  }
  return `${agent} llamó a ${who}${phone} · ${outcome}${dur}`;
}

@Injectable()
export class AnuraIngestService {
  private readonly logger = new Logger(AnuraIngestService.name);
  private running = false;

  constructor(
    private readonly anura: AnuraClientService,
    private readonly prisma: PrismaService,
    private readonly wa: WhatsappCrmClientService,
    @Optional() private readonly intake?: EducacionIntakeService,
  ) {}

  /**
   * Correo del asesor de Educación que atendió la llamada: el de su cuenta en Anura. Si Anura no lo da, se empareja el nombre
   * («Karol-108») con los asesores de WA.
   */
  private async agentEmail(cdr: AnuraCdr): Promise<string | null> {
    if (!this.wa.configured) return null;
    try {
      const [advisors, accounts] = await Promise.all([this.wa.educationAdvisorDirectory(), this.anura.accounts()]);
      const { id, name } = cdr.account ?? {};
      const email = accounts.find(account => id != null ? account.id === id : account.name === name)?.email;
      if (email) return advisors.find(advisor => advisor.email?.trim().toLowerCase() === email)?.email ?? null;
      const hit = matchCrmAdvisor(agentHintsFromCdr(cdr), advisors.map(advisor => ({ id: advisor.id, label: advisor.label })));
      return advisors.find(advisor => advisor.id === hit?.id)?.email ?? null;
    } catch {
      return null;
    }
  }

  status() {
    const token = this.anura.tokenHealth?.() ?? { expiresAt: null, daysLeft: null, warning: null };
    return {
      enabled: this.anura.enabled,
      webhookConfigured: Boolean(process.env.ANURA_WEBHOOK_SECRET?.trim()),
      running: this.running,
      apiBase: process.env.ANURA_API_BASE ?? 'https://api.anura.com.pe',
      tokenExpiresAt: token.expiresAt,
      tokenDaysLeft: token.daysLeft,
      tokenWarning: token.warning,
    };
  }

  /**
   * Webhook Anura → actividad. No usa refresh/API poll: Anura empuja el JSON.
   * Persistimos END (o body sin hook). START/TALK se aceptan pero no escriben fila.
   */
  async ingestWebhook(raw: Record<string, unknown>) {
    const hook = String(raw.hook ?? raw.event ?? raw.trigger ?? 'END').trim().toUpperCase();
    if (hook === 'START' || hook === 'TALK') {
      return { accepted: true as const, stored: false as const, reason: 'ignored_non_end' as const, hook };
    }
    const cdr = normalizeWebhookPayload(raw);
    const externalRef = String(cdr.id ?? '').trim();
    if (!externalRef) {
      return { accepted: true as const, stored: false as const, reason: 'missing_id' as const, hook };
    }
    const result = await this.persistCdr(cdr, {
      ...raw,
      _source: 'webhook',
      _hook: hook,
    });
    return { accepted: true as const, hook, ...result };
  }

  /**
   * Backfill histórico por API (poll). Luego el webhook completa en tiempo real.
   * `limit` = tope de CDRs a recorrer (default 2000 cubre un día típico).
   * Guarda también sin match de ciclo (waCycleId null) para armar la tabla completa.
   */
  async importHours(hours = 24, limit = 2000) {
    if (!this.anura.enabled) {
      throw new BadRequestException('Anura no configurado (ANURA_REFRESH_TOKEN o client credentials)');
    }
    if (this.running) return { started: false, reason: 'already_running' as const };
    this.running = true;
    try {
      const end = new Date();
      const start = new Date(end.getTime() - Math.max(1, hours) * 3600_000);
      const cdrs = await this.anura.listCdrs({ start, end });
      const sorted = [...cdrs].sort((a, b) => (b.dialTime ?? 0) - (a.dialTime ?? 0));
      const cap = Math.min(Math.max(1, limit), 5000);
      let created = 0;
      let skipped = 0;
      let unmatched = 0;
      let noPhone = 0;
      const items: Array<{ externalRef: string; waCycleId: number | null; result: string }> = [];

      // Toma los `cap` más recientes y los aplica en orden cronológico para que una respuesta posterior apague toques previos.
      for (const cdr of sorted.slice(0, cap).reverse()) {
        const outcome = await this.persistCdr(cdr, { ...cdr, _source: 'import' }, { requireMatch: false });
        if (outcome.stored) {
          created += 1;
          if (!outcome.waCycleId) unmatched += 1;
          items.push({
            externalRef: outcome.externalRef!,
            waCycleId: outcome.waCycleId ?? null,
            result: outcome.result!,
          });
        } else if (outcome.reason === 'duplicate' || outcome.reason === 'missing_id') {
          skipped += 1;
        } else if (outcome.reason === 'no_phone') {
          noPhone += 1;
        } else {
          unmatched += 1;
        }
      }

      this.logger.log(
        `Anura import ${hours}h: created=${created} skipped=${skipped} unmatched=${unmatched} noPhone=${noPhone} cdrs=${cdrs.length} cap=${cap}`,
      );
      return {
        started: true as const,
        hours,
        cdrs: cdrs.length,
        processed: Math.min(cdrs.length, cap),
        created,
        skipped,
        unmatched,
        noPhone,
        items: items.slice(0, 40),
      };
    } finally {
      this.running = false;
    }
  }

  private async persistCdr(
    cdr: AnuraCdr,
    payload: object,
    opts: { requireMatch?: boolean } = {},
  ): Promise<{
    stored: boolean;
    reason?: 'missing_id' | 'duplicate' | 'no_phone' | 'unmatched';
    id?: string;
    externalRef?: string;
    waCycleId?: number | null;
    result?: string;
  }> {
    const requireMatch = opts.requireMatch === true;
    const externalRef = String(cdr.id ?? '').trim();
    if (!externalRef) return { stored: false, reason: 'missing_id' };

    const existing = await this.prisma.educacionCrmActivity.findFirst({
      where: { externalSystem: 'anura', externalRef },
      select: { id: true },
    });
    if (existing) return { stored: false, reason: 'duplicate', id: existing.id, externalRef };

    const phone = partyPhone(cdr);
    if (!phone) return { stored: false, reason: 'no_phone', externalRef };

    let match = await this.matchWaCycle(phone);
    if (!match?.opportunityId) {
      const opportunityId = await this.newCallerArrival(cdr, phone, externalRef);
      if (opportunityId) match = { waCycleId: match?.waCycleId ?? null, waContactId: match?.waContactId ?? null, opportunityId };
    }
    if (!match && requireMatch) return { stored: false, reason: 'unmatched', externalRef };

    const result = mapResult(cdr);
    const actorEmail = match?.opportunityId ? await this.agentEmail(cdr) : null;
    // La api y el worker leen las mismas llamadas: actividad y toque se guardan juntos y una sola vez.
    const created = await this.prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(20261218::integer, hashtext(${externalRef}))`;
      if (await tx.educacionCrmActivity.findFirst({ where: { externalSystem: 'anura', externalRef }, select: { id: true } })) return null;
      const activity = await tx.educacionCrmActivity.create({ data: {
        waCycleId: match?.waCycleId ?? null,
        waContactId: match?.waContactId ?? null,
        opportunityId: match?.opportunityId ?? null,
        channel: 'call',
        direction: String(cdr.direction ?? '').toUpperCase() === 'IN' ? 'inbound' : 'outbound',
        occurredAt: new Date(cdr.dialTime ?? Date.now()),
        result,
        notes: anuraCdrNote(cdr),
        payload: payload as object,
        externalRef,
        externalSystem: 'anura',
      } });
      // Llamada nuestra = toque (contestada o no) y Por contactar → Contactado. Si el cliente llama o contesta,
      // también es su respuesta: se reinician los toques.
      if (match?.opportunityId) {
        const opportunityId = match.opportunityId;
        const inbound = activity.direction === 'inbound';
        if (!inbound || result === 'reached') {
          await recordTouch(tx, {
            opportunityId, channel: 'llamada', platform: 'anura', at: activity.occurredAt,
            actorEmail, externalRef,
            notes: result === 'reached' ? 'Llamada contestada' : result === 'left_voicemail' ? 'Buzón de voz' : 'Llamada sin contestar',
          });
        }
        if (inbound || result === 'reached') await recordReply(tx, opportunityId, activity.occurredAt);
      }
      return activity;
    });
    if (!created) return { stored: false, reason: 'duplicate', externalRef };
    return {
      stored: true,
      id: created.id,
      externalRef,
      waCycleId: match?.waCycleId ?? null,
      result,
    };
  }

  /**
   * Llamada entrante de alguien sin ciclo abierto en ONE → llegada «Directo · Llamada». Solo si la atendió un asesor de
   * Educación: el número central del museo recibe llamadas de todas las áreas. El ciclo queda con ese asesor.
   */
  private async newCallerArrival(cdr: AnuraCdr, phone: string, externalRef: string): Promise<string | null> {
    if (!this.intake || String(cdr.direction ?? '').toUpperCase() !== 'IN' || mapResult(cdr) !== 'reached') return null;
    const advisorEmail = await this.agentEmail(cdr);
    if (!advisorEmail) return null;
    const result = await this.intake.ingestCapture({
      sourceChannel: 'anura', externalId: externalRef, phone, advisorEmail,
      sourceLabel: String(cdr.called ?? '').trim() || 'Llamada',
      payload: { cdr_id: externalRef, called: cdr.called ?? null, calling: cdr.calling ?? null, occurred_at: new Date(cdr.dialTime ?? Date.now()).toISOString() },
    });
    return result.opportunity?.id ?? null;
  }

  /** Llamadas donde coincide el ciclo, la persona, o el número o asesor de la propia llamada (en las notas). */
  private async searchWhere(q?: string): Promise<Prisma.EducacionCrmActivityWhereInput> {
    const words = searchWords(q);
    if (!words.length) return {};
    const cycles = await this.prisma.educacionOpportunity.findMany({
      where: cycleSearch(words),
      select: { waCycleId: true, waContactId: true, person: { select: { phone: true, waContactId: true } } },
      orderBy: { updatedAt: 'desc' },
      // shortcut: con más de 2000 ciclos coincidentes, las llamadas sin ciclo en ONE de los más antiguos no salen; afinar la búsqueda.
      take: 2000,
    });
    const ids = (values: Array<number | null>) => [...new Set(values.filter((id): id is number => id != null))];
    // Llamadas sin ciclo: se reconocen por el número guardado en las notas. Solo con pocas coincidencias.
    const phones = [...new Set(cycles.map(row => phoneKey(row.person.phone)).filter((key): key is string => Boolean(key)))];
    return { OR: [
      { opportunity: cycleSearch(words) },
      { waCycleId: { in: ids(cycles.map(row => row.waCycleId)) } },
      { waContactId: { in: ids(cycles.flatMap(row => [row.waContactId, row.person.waContactId])) } },
      { AND: words.map(word => ({ notes: { contains: word, mode: 'insensitive' as const } })) },
      ...phones.slice(0, 100).map(phone => ({ notes: { contains: phone } })),
    ] };
  }

  async listRecent(opts?: { page?: number; pageSize?: number; limit?: number; q?: string }) {
    const pageSize = Math.min(100, Math.max(1, opts?.pageSize ?? opts?.limit ?? 25));
    const page = Math.max(1, opts?.page ?? 1);
    const where = { externalSystem: 'anura' as const, ...await this.searchWhere(opts?.q) };
    const [total, rows] = await Promise.all([
      this.prisma.educacionCrmActivity.count({ where }),
      this.prisma.educacionCrmActivity.findMany({
        where,
        orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          opportunity: {
            include: {
              person: { select: { name: true, lastName: true, phone: true, waContactId: true } },
            },
          },
        },
      }),
    ]);

    const cycleIds = [...new Set(rows.map((row) => row.waCycleId).filter((id): id is number => id != null))];
    const contactIds = [...new Set(rows.map((row) => row.waContactId).filter((id): id is number => id != null))];
    const parsed = rows.map((row) => fieldsFromPayload(row.payload) ?? parseAnuraNote(row.notes));
    const notePhones = [...new Set(
      parsed.map((part) => part.phone).filter((phone): phone is string => Boolean(phone)),
    )];
    const phoneVariants = [...new Set(notePhones.flatMap((phone) => {
      const d = digits(phone);
      return [phone, d, d.startsWith('51') ? `+${d}` : `+51${d}`, d.startsWith('51') ? d.slice(2) : d];
    }))];

    const [byCycle, byContact, byPhone] = await Promise.all([
      cycleIds.length
        ? this.prisma.educacionOpportunity.findMany({
            where: { waCycleId: { in: cycleIds } },
            include: { person: { select: { name: true, lastName: true, phone: true } } },
            orderBy: { updatedAt: 'desc' },
          })
        : Promise.resolve([]),
      contactIds.length
        ? this.prisma.educacionPerson.findMany({
            where: { waContactId: { in: contactIds } },
            select: { name: true, lastName: true, phone: true, waContactId: true },
          })
        : Promise.resolve([]),
      phoneVariants.length
        ? this.prisma.educacionPerson.findMany({
            where: { phone: { in: phoneVariants } },
            select: { name: true, lastName: true, phone: true },
          })
        : Promise.resolve([]),
    ]);

    const personByCycle = new Map<number, { name: string | null; phone: string | null }>();
    for (const opp of byCycle) {
      if (opp.waCycleId == null || personByCycle.has(opp.waCycleId)) continue;
      personByCycle.set(opp.waCycleId, {
        name: personLabel(opp.person),
        phone: opp.person.phone ? formatPhoneDisplay(opp.person.phone) : null,
      });
    }
    const personByContact = new Map(
      byContact.map((person) => [person.waContactId!, {
        name: personLabel(person),
        phone: person.phone ? formatPhoneDisplay(person.phone) : null,
      }]),
    );
    const personByPhoneDigits = new Map<string, { name: string | null; phone: string | null }>();
    for (const person of byPhone) {
      const key = digits(person.phone).slice(-9);
      if (!key || personByPhoneDigits.has(key)) continue;
      personByPhoneDigits.set(key, {
        name: personLabel(person),
        phone: person.phone ? formatPhoneDisplay(person.phone) : null,
      });
    }

    const missingPhones = notePhones
      .map((phone) => digits(phone).slice(-9))
      .filter((key) => key && !personByPhoneDigits.has(key));
    if (missingPhones.length && this.wa.configured) {
      try {
        const unique = [...new Set(missingPhones)].slice(0, 10);
        await Promise.all(unique.map(async (tail) => {
          const contacts = await this.wa.fetchEducationContacts({ q: tail, page: 1, limit: 10 });
          const hit = contacts.items.find((row) => digits(row.phone).endsWith(tail) || tail.endsWith(digits(row.phone).slice(-9)));
          if (!hit) return;
          const name = [hit.name, hit.last_name].filter(Boolean).join(' ').trim() || null;
          personByPhoneDigits.set(tail, {
            name,
            phone: formatPhoneDisplay(hit.phone),
          });
        }));
      } catch (err) {
        this.logger.warn(`Anura enrich WA falló: ${err instanceof Error ? err.message : err}`);
      }
    }

    let crmAdvisors: CrmAdvisorHit[] = [];
    if (this.wa.configured) {
      try {
        const catalogs = await this.wa.fetchEducationManagementCatalogs();
        crmAdvisors = (catalogs.advisors ?? [])
          .filter((advisor) => {
            const areas = advisor.areas ?? [];
            return areas.includes('educacion')
              || areas.includes('educacion_ca')
              || areas.includes('educacion_ep')
              || areas.length === 0;
          })
          .map((advisor) => ({ id: advisor.id, label: advisor.label }));
      } catch (err) {
        this.logger.warn(`Anura advisors CRM falló: ${err instanceof Error ? err.message : err}`);
      }
    }

    const items = rows.map((row, index) => {
      const fromNote = parsed[index];
      const fromOpp = row.opportunity?.person
        ? {
            name: personLabel(row.opportunity.person),
            phone: row.opportunity.person.phone
              ? formatPhoneDisplay(row.opportunity.person.phone)
              : null,
          }
        : null;
      const fromCycle = row.waCycleId != null ? personByCycle.get(row.waCycleId) : null;
      const fromContact = row.waContactId != null ? personByContact.get(row.waContactId) : null;
      const fromPhone = fromNote.phone
        ? personByPhoneDigits.get(digits(fromNote.phone).slice(-9))
        : null;
      const contactName = fromOpp?.name || fromCycle?.name || fromContact?.name || fromPhone?.name || null;
      const phone = fromOpp?.phone || fromCycle?.phone || fromContact?.phone
        || fromNote.phone || fromPhone?.phone || null;
      const durationSeconds = fromNote.durationSeconds;
      const endpoints = endpointsFromPayload(row.payload);
      const inbound = row.direction === 'inbound';
      const cdrHints = row.payload && typeof row.payload === 'object'
        ? agentHintsFromCdr(normalizeWebhookPayload(row.payload as Record<string, unknown>))
        : [];
      const sideHint = inbound
        ? [endpoints.destinationNumber, fromNote.agentRaw, fromNote.agentName, ...cdrHints]
        : [endpoints.originNumber, fromNote.agentRaw, fromNote.agentName, ...cdrHints];
      const matchedAdvisor = matchCrmAdvisor(sideHint, crmAdvisors)
        ?? matchCrmAdvisor([fromNote.agentRaw, fromNote.agentName, ...cdrHints], crmAdvisors);
      const agentName = matchedAdvisor?.label || fromNote.agentName;
      const agentRaw = fromNote.agentRaw || matchedAdvisor?.label || null;
      const originNumber = endpoints.originNumber
        || (inbound ? phone : (fromNote.extension || null));
      const destinationNumber = endpoints.destinationNumber
        || (inbound ? (fromNote.extension || null) : phone);
      const originLabel = inbound
        ? (contactName || originNumber || 'Origen')
        : (matchedAdvisor?.label || fromNote.agentRaw || agentName || originNumber || 'Asesor');
      const destinationLabel = inbound
        ? (matchedAdvisor?.label || fromNote.agentRaw || agentName || destinationNumber || 'Asesor')
        : (contactName || destinationNumber || 'Destino');
      return {
        id: row.id,
        channel: row.channel,
        direction: row.direction,
        result: row.result,
        occurredAt: row.occurredAt,
        notes: row.notes,
        payload: row.payload,
        waCycleId: row.waCycleId,
        externalRef: row.externalRef,
        externalSystem: row.externalSystem,
        contactName,
        phone,
        agentName,
        agentRaw,
        advisorId: matchedAdvisor?.id ?? null,
        advisorMatched: Boolean(matchedAdvisor),
        extension: fromNote.extension,
        durationSeconds,
        talkSeconds: fromNote.talkSeconds,
        originLabel,
        originNumber,
        destinationLabel,
        destinationNumber,
        disposition: endpoints.disposition,
        summary: humanAnuraSummary({
          direction: row.direction,
          result: row.result,
          contactName,
          phone,
          agentName,
          durationSeconds,
        }),
      };
    });

    return {
      items,
      total,
      page,
      pageSize,
      pages: total > 0 ? Math.ceil(total / pageSize) : 0,
    };
  }

  /**
   * Match Anura → Person/Opportunity ONE (y ciclo WA si hay binding).
   * Unmatched se guarda igual; no abre ciclo solo.
   */
  private async matchWaCycle(phoneDigits: string): Promise<{
    waCycleId: number | null;
    waContactId: number | null;
    opportunityId: string | null;
  } | null> {
    const [personId] = await findPersonIdsByPhone(this.prisma, phoneDigits, 1);
    const personInclude = {
      opportunitiesAsContact: {
        where: { closedAt: null },
        orderBy: [{ createdAt: 'desc' as const }],
        take: 1,
      },
    };
    const person = personId
      ? await this.prisma.educacionPerson.findUnique({ where: { id: personId }, include: personInclude })
      : null;
    const opportunity = person?.opportunitiesAsContact[0] ?? null;
    if (opportunity) {
      return {
        waCycleId: opportunity.waCycleId ?? null,
        waContactId: opportunity.waContactId ?? person?.waContactId ?? null,
        opportunityId: opportunity.id,
      };
    }

    if (!this.wa.configured) return null;

    try {
      const contacts = await this.wa.fetchEducationContacts({
        q: phoneDigits.slice(-9),
        page: 1,
        limit: 20,
      });
      const hit = contacts.items.find((row) => {
        const d = digits(row.phone);
        return d === phoneDigits
          || d.endsWith(phoneDigits.slice(-9))
          || phoneDigits.endsWith(d.slice(-9));
      });
      const cycleId = hit?.lead_id;
      if (!cycleId) return null;
      return {
        waCycleId: cycleId,
        waContactId: hit?.contact_id ?? null,
        opportunityId: null,
      };
    } catch (err) {
      this.logger.warn(`Anura match WA falló: ${err instanceof Error ? err.message : err}`);
      return null;
    }
  }
}
