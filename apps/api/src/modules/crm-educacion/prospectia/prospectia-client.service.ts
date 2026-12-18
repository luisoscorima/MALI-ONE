import { Injectable, Logger } from '@nestjs/common';
import { Subject } from 'rxjs';

/**
 * Cliente HTTP de Prospectia = Chatwoot (https://www.chatwoot.com/).
 * Host: prospectia.attachmedia.com — mismos endpoints `/api/v1/accounts/:id/...`.
 * Docs API: https://www.chatwoot.com/developers/api/
 */
export type ProspectiaMatch = 'exists' | 'missing' | 'unverified';
export type ProspectiaSubject = {
  key: string;
  phone?: string | null;
  username?: string | null;
  whatsapp_user_id?: string | null;
};

export type ProspectiaContact = {
  id: number;
  name?: string | null;
  email?: string | null;
  phone_number?: string | null;
  whatsapp_user_id?: string | null;
  identifier?: string | null;
  last_activity_at?: number | null;
  created_at?: number | null;
  /** Labels a nivel contacto (Chatwoot); el estado comercial suele estar en la conversación. */
  labels?: string[] | null;
  /** Chatwoot guarda el BSUID de WhatsApp en contact_inboxes[].source_id, no en el contacto. */
  contact_inboxes?: Array<{ source_id?: string | null; inbox?: { channel_type?: string | null } | null }> | null;
  /** Score agregado Chatwoot/Prospectia (puede coexistir con custom_attributes.lead_scoring). */
  last_lead_scoring?: number | null;
  additional_attributes?: Record<string, unknown> | null;
  custom_attributes?: Record<string, unknown> | null;
};

export type ProspectiaConversation = {
  id?: number;
  status?: string;
  inbox_id?: number;
  labels?: string[] | null;
  custom_attributes?: Record<string, unknown> | null;
  additional_attributes?: Record<string, unknown> | null;
  last_activity_at?: number;
  created_at?: number;
  meta?: {
    sender?: { id?: number } | null;
    assignee?: { id?: number; email?: string | null; name?: string | null } | null;
    team?: { id?: number; name?: string | null } | null;
  };
};

export const PROSPECTIA_STAGE_ATTRIBUTE = 'mali_one_stage';

/**
 * Pruebas con el Prospectia real: limita la sincronización de etapas a estas conversaciones
 * y apaga la importación automática. Vacío = sin límite (producción).
 */
export function prospectiaOnlyConversationIds(): number[] | null {
  const ids = String(process.env.PROSPECTIA_SYNC_ONLY_CONVERSATION_IDS ?? '')
    .split(',').map(item => Number(item.trim())).filter(id => Number.isSafeInteger(id) && id > 0);
  return ids.length ? ids : null;
}

type Conversation = ProspectiaConversation;

type SearchOutcome =
  | { kind: 'unverified' }
  | { kind: 'missing' }
  | { kind: 'exists'; id: number; complete: boolean };

function normalizePhone(raw: string): string | null {
  const digits = String(raw ?? '').replace(/\D/g, '');
  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
}

function normalizeIdentity(raw: string): string | null {
  const value = String(raw ?? '').trim().replace(/^@+/, '').toLowerCase();
  return /^[a-z0-9._]{3,128}$/.test(value) ? value : null;
}

function splitName(raw: string | null | undefined): { name: string | null; lastName: string | null } {
  const full = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!full) return { name: null, lastName: null };
  const parts = full.split(' ');
  if (parts.length === 1) return { name: parts[0], lastName: null };
  return { name: parts[0], lastName: parts.slice(1).join(' ') };
}

@Injectable()
export class ProspectiaClientService {
  private readonly logger = new Logger(ProspectiaClientService.name);

  get enabled(): boolean {
    return Boolean(process.env.PROSPECTIA_API_ACCESS_TOKEN?.trim());
  }

  normalizePhone(raw: string): string | null {
    return normalizePhone(raw);
  }

  splitName(raw: string | null | undefined) {
    return splitName(raw);
  }

  async checkSubjects(
    subjects: ProspectiaSubject[],
  ): Promise<{ enabled: boolean; matches: Record<string, ProspectiaMatch> }> {
    const matches: Record<string, ProspectiaMatch> = {};
    const unique = [...new Map(subjects.map((s) => [s.key, s])).values()];
    for (let i = 0; i < unique.length; i += 5) {
      const batch = unique.slice(i, i + 5);
      const values = await Promise.all(batch.map((s) => this.matchSubject(s)));
      batch.forEach((s, index) => {
        matches[s.key] = values[index];
      });
    }
    return { enabled: this.enabled, matches };
  }

  async lookup(
    subject: ProspectiaSubject,
  ): Promise<{ match: ProspectiaMatch; advisorEmail: string | null; contact: ProspectiaContact | null }> {
    if (!this.enabled) return { match: 'unverified', advisorEmail: null, contact: null };
    const found = await this.resolve(subject);
    if (found.kind !== 'exists') return { match: found.kind, advisorEmail: null, contact: null };
    const contact = await this.getContact(found.id);
    if (!found.complete) {
      return { match: 'exists', advisorEmail: null, contact };
    }
    return {
      match: 'exists',
      advisorEmail: await this.advisorEmailFor(found.id),
      contact,
    };
  }

  /** Listado paginado estilo Chatwoot/Prospectia. */
  /** sort: '-last_activity_at' lista primero los contactos con actividad más reciente. */
  async listContactsPage(page = 1, sort?: '-last_activity_at'): Promise<{
    contacts: ProspectiaContact[];
    page: number;
    hasMore: boolean;
    count: number;
  }> {
    const token = process.env.PROSPECTIA_API_ACCESS_TOKEN?.trim();
    const accountId = process.env.PROSPECTIA_ACCOUNT_ID?.trim() || '21';
    if (!token || !/^\d+$/.test(accountId)) {
      return { contacts: [], page, hasMore: false, count: 0 };
    }
    const url = new URL(
      `https://prospectia.attachmedia.com/api/v1/accounts/${accountId}/contacts`,
    );
    url.searchParams.set('page', String(Math.max(1, page)));
    url.searchParams.set('include_contact_inboxes', 'true');
    if (sort) url.searchParams.set('sort', sort);
    try {
      const result = await this.get<{
        payload?: ProspectiaContact[] | { contacts?: ProspectiaContact[] };
        meta?: { count?: number; current_page?: number };
      }>(url, token);
      const payload = result.payload;
      const contacts = Array.isArray(payload)
        ? payload
        : Array.isArray(payload?.contacts)
          ? payload.contacts
          : [];
      const count = Number(result.meta?.count ?? contacts.length);
      const hasMore = contacts.length > 0 && page * contacts.length < count;
      return { contacts, page, hasMore, count };
    } catch (err) {
      this.logger.warn(
        `Prospectia listContacts page=${page} falló: ${err instanceof Error ? err.message : err}`,
      );
      throw err;
    }
  }

  async getContact(contactId: number): Promise<ProspectiaContact | null> {
    const token = process.env.PROSPECTIA_API_ACCESS_TOKEN?.trim();
    const accountId = process.env.PROSPECTIA_ACCOUNT_ID?.trim() || '21';
    if (!token || !/^\d+$/.test(accountId)) return null;
    try {
      const result = await this.get<{
        payload?: ProspectiaContact | { contact?: ProspectiaContact };
      }>(
        new URL(
          `https://prospectia.attachmedia.com/api/v1/accounts/${accountId}/contacts/${contactId}`,
        ),
        token,
      );
      const payload = result.payload;
      if (!payload) return null;
      if ('id' in payload && typeof payload.id === 'number') return payload;
      if ('contact' in payload && payload.contact) return payload.contact;
      return null;
    } catch {
      return null;
    }
  }

  async listConversations(contactId: number): Promise<ProspectiaConversation[]> {
    const token = process.env.PROSPECTIA_API_ACCESS_TOKEN?.trim();
    const accountId = process.env.PROSPECTIA_ACCOUNT_ID?.trim() || '21';
    if (!token || !/^\d+$/.test(accountId)) return [];
    try {
      const conversations = await this.get<{ payload?: ProspectiaConversation[] }>(
        new URL(
          `https://prospectia.attachmedia.com/api/v1/accounts/${accountId}/contacts/${contactId}/conversations`,
        ),
        token,
      );
      return Array.isArray(conversations.payload) ? conversations.payload : [];
    } catch {
      return [];
    }
  }

  /** Conversación abierta/pendiente más reciente; si no hay, la última por actividad. */
  async primaryConversation(contactId: number): Promise<ProspectiaConversation | null> {
    const list = await this.listConversations(contactId);
    if (!list.length) return null;
    const sorted = [...list].sort(
      (a, b) =>
        (b.last_activity_at ?? b.created_at ?? 0) -
        (a.last_activity_at ?? a.created_at ?? 0),
    );
    return (
      sorted.find((item) => item.status === 'open' || item.status === 'pending') ??
      sorted[0] ??
      null
    );
  }

  private stageApi() {
    const token = process.env.PROSPECTIA_API_ACCESS_TOKEN?.trim();
    const accountId = process.env.PROSPECTIA_ACCOUNT_ID?.trim() || '21';
    if (!token || !/^\d+$/.test(accountId)) throw new Error('Prospectia sin configuración de API');
    return { token, base: `https://prospectia.attachmedia.com/api/v1/accounts/${accountId}` };
  }

  getConversation(conversationId: number) {
    const { base, token } = this.stageApi();
    return this.get<ProspectiaConversation>(new URL(`${base}/conversations/${conversationId}`), token);
  }

  private unread?: { at: number; ids: Set<number> };
  private unreadLoading?: Promise<void>;
  /** La lectura de fondo trajo otros no leídos: las pantallas abiertas deben recargar. */
  readonly unreadChanged = new Subject<void>();

  /**
   * Conversaciones abiertas o pendientes con mensajes sin leer en Prospectia.
   * Responde con la última lectura sin esperar a Prospectia (tarda segundos); pasados 90 s la renueva de fondo.
   */
  unreadConversationIds(): Set<number> {
    if (this.enabled && Date.now() - (this.unread?.at ?? 0) >= 90_000) {
      this.unreadLoading ??= this.loadUnread().finally(() => { this.unreadLoading = undefined; });
    }
    return this.unread?.ids ?? new Set();
  }

  private async loadUnread() {
    try {
      const { base, token } = this.stageApi();
      const ids = new Set<number>();
      for (const status of ['open', 'pending']) {
        // Cerca de 200 conversaciones abiertas hoy: 25 por página.
        for (let page = 1; page <= 40; page++) {
          const result = await this.get<{ data?: { payload?: Array<{ id: number; unread_count?: number }> } }>(
            new URL(`${base}/conversations?status=${status}&assignee_type=all&page=${page}`), token,
          );
          const list = result.data?.payload ?? [];
          for (const item of list) if ((item.unread_count ?? 0) > 0) ids.add(item.id);
          if (list.length < 25) break;
        }
      }
      const previous = this.unread?.ids ?? new Set<number>();
      this.unread = { at: Date.now(), ids };
      if (ids.size !== previous.size || [...ids].some(id => !previous.has(id))) this.unreadChanged.next();
    } catch (cause) {
      this.logger.warn(`No leídos de Prospectia no disponibles: ${cause instanceof Error ? cause.message : String(cause)}`);
      this.unread = { at: Date.now(), ids: this.unread?.ids ?? new Set() };
    }
  }

  async hasCommercialStageAttribute() {
    const { base, token } = this.stageApi();
    const definitions = await this.get<Array<{ attribute_key: string; attribute_model: unknown; attribute_display_type: unknown }>>(
      new URL(`${base}/custom_attribute_definitions?attribute_model=0`), token,
    );
    return Array.isArray(definitions) && definitions.some(definition =>
      definition.attribute_key === PROSPECTIA_STAGE_ATTRIBUTE
      && [0, '0', 'conversation_attribute'].includes(definition.attribute_model as string | number)
      // Lista «Estados CRM»: sus valores son los nombres visibles del catálogo.
      && [6, '6', 'list', 0, '0', 'text'].includes(definition.attribute_display_type as string | number),
    );
  }

  async setCommercialStage(conversationId: number, contactId: number, stage: string): Promise<void> {
    const { base, token } = this.stageApi();
    const url = `${base}/conversations/${conversationId}`;
    const conversation = await this.get<ProspectiaConversation>(new URL(url), token);
    if (conversation.id !== conversationId || conversation.meta?.sender?.id !== contactId) {
      throw new Error('Prospectia: la conversación no corresponde al contacto vinculado');
    }
    const attributes = conversation.custom_attributes ?? {};
    if (attributes[PROSPECTIA_STAGE_ATTRIBUTE] === stage) return;

    // Chatwoot antiguo reemplaza todos los atributos, incluso si recibe merge.
    const response = await fetch(`${url}/custom_attributes`, {
      method: 'POST',
      headers: { api_access_token: token, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ merge: true, custom_attributes: { ...attributes, [PROSPECTIA_STAGE_ATTRIBUTE]: stage } }),
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
    });
    if (!response.ok) throw new Error(`Prospectia HTTP ${response.status}`);
    const result = await response.json() as { custom_attributes?: Record<string, unknown> };
    if (result.custom_attributes?.[PROSPECTIA_STAGE_ATTRIBUTE] !== stage) {
      const verified = await this.get<ProspectiaConversation>(new URL(url), token);
      if (verified.custom_attributes?.[PROSPECTIA_STAGE_ATTRIBUTE] !== stage) {
        throw new Error('Prospectia no confirmó la etapa comercial');
      }
    }
  }

  private agentCache?: { at: number; idByEmail: Map<string, number>; emailById: Map<number, string> };

  /** Asesores de Prospectia; se emparejan con ONE y WA por correo. */
  private async agents() {
    if (this.agentCache && Date.now() - this.agentCache.at < 10 * 60_000) return this.agentCache;
    const { base, token } = this.stageApi();
    const list = await this.get<Array<{ id: number; email?: string | null }>>(new URL(`${base}/agents`), token);
    const pairs = list.flatMap(agent => agent.email ? [[agent.email.trim().toLowerCase(), agent.id] as const] : []);
    this.agentCache = {
      at: Date.now(), idByEmail: new Map(pairs), emailById: new Map(pairs.map(([email, id]) => [id, email])),
    };
    return this.agentCache;
  }

  /** Correos de los asesores con cuenta en Prospectia. Sin API configurada o caída: null (no se filtra). */
  async agentEmails(): Promise<Set<string> | null> {
    try {
      return new Set((await this.agents()).idByEmail.keys());
    } catch {
      return null;
    }
  }

  /** Asigna la conversación al asesor que decide ONE. Igual valor = sin cambio (corta el eco del webhook). */
  async assignConversation(conversationId: number, email: string): Promise<'asignado' | 'sin_cambio' | 'asesor_no_existe_en_prospectia'> {
    const agentId = (await this.agents()).idByEmail.get(email.trim().toLowerCase());
    if (!agentId) return 'asesor_no_existe_en_prospectia';
    const conversation = await this.getConversation(conversationId);
    if (conversation.meta?.assignee?.id === agentId) return 'sin_cambio';
    const { base, token } = this.stageApi();
    const response = await fetch(`${base}/conversations/${conversationId}/assignments`, {
      method: 'POST',
      headers: { api_access_token: token, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ assignee_id: agentId }),
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
    });
    if (!response.ok) throw new Error(`Prospectia HTTP ${response.status}`);
    return 'asignado';
  }

  /** Último mensaje enviado por un asesor (no notas privadas ni bots) en la conversación. */
  async lastAgentMessage(conversationId: number): Promise<{ email: string; at: Date } | null> {
    const { base, token } = this.stageApi();
    const { emailById } = await this.agents();
    const page = await this.get<{ payload?: Array<{
      message_type?: number; private?: boolean; created_at?: number; sender?: { id?: number; type?: string } | null;
    }> }>(new URL(`${base}/conversations/${conversationId}/messages`), token);
    // shortcut: la API trae los ~20 mensajes más recientes; si el asesor no escribió en ellos, no cuenta.
    const last = (page.payload ?? []).filter(message => message.message_type === 1 && !message.private
      && message.sender?.type === 'user' && message.sender.id && emailById.has(message.sender.id) && message.created_at)
      .sort((a, b) => b.created_at! - a.created_at!)[0];
    return last ? { email: emailById.get(last.sender!.id!)!, at: new Date(last.created_at! * 1000) } : null;
  }

  /**
   * Mensaje leído en la API (el webhook solo avisa). Cliente, o asesor humano (sin notas privadas ni bots);
   * null si no cuenta o ya no está entre los ~20 recientes.
   */
  async conversationMessage(conversationId: number, messageId: number): Promise<
    { from: 'client'; at: Date } | { from: 'agent'; at: Date; email: string } | null> {
    const { base, token } = this.stageApi();
    const { emailById } = await this.agents();
    const page = await this.get<{ payload?: Array<{
      id?: number; message_type?: number; private?: boolean; created_at?: number; sender?: { id?: number; type?: string } | null;
    }> }>(new URL(`${base}/conversations/${conversationId}/messages`), token);
    const message = page.payload?.find(item => item.id === messageId);
    if (!message || message.private || !message.created_at) return null;
    const at = new Date(message.created_at * 1000);
    if (message.message_type === 0) return { from: 'client', at };
    const agentId = message.sender?.type === 'user' ? message.sender.id : undefined;
    return message.message_type === 1 && agentId && emailById.has(agentId)
      ? { from: 'agent', at, email: emailById.get(agentId)! } : null;
  }

  /** Primer mensaje del cliente (desde `since`), para reconocer el enlace de ONE con el que escribió. */
  async firstClientMessage(conversationId: number, since?: Date | null): Promise<string | null> {
    const { base, token } = this.stageApi();
    const page = await this.get<{ payload?: Array<{
      message_type?: number; private?: boolean; created_at?: number; content?: string | null;
    }> }>(new URL(`${base}/conversations/${conversationId}/messages`), token);
    // shortcut: la API trae los ~20 mensajes más recientes; basta en una conversación recién llegada.
    const from = since ? since.getTime() / 1000 : 0;
    const first = (page.payload ?? []).filter(message => message.message_type === 0 && !message.private
      && message.content?.trim() && (message.created_at ?? 0) >= from)
      .sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0))[0];
    return first?.content?.trim() ?? null;
  }

  async advisorEmailFor(contactId: number): Promise<string | null> {
    const conversation = await this.primaryConversation(contactId);
    const email = conversation?.meta?.assignee?.email?.trim().toLowerCase();
    return email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
  }

  private async resolve(subject: ProspectiaSubject): Promise<SearchOutcome> {
    const phone = subject.phone ? normalizePhone(subject.phone) : null;
    const identities = [
      ...new Set(
        [subject.username, subject.whatsapp_user_id]
          .map((value) => (value ? normalizeIdentity(value) : null))
          .filter((value): value is string => Boolean(value)),
      ),
    ];
    if (!phone && !identities.length) return { kind: 'unverified' };
    let failed = false;
    if (phone) {
      const found = await this.findContact(phone, (item) =>
        Boolean(
          item.id &&
            item.phone_number &&
            normalizePhone(item.phone_number) === phone,
        ),
      );
      if (found.kind === 'exists') return found;
      if (found.kind === 'unverified') failed = true;
    }
    for (const identity of identities) {
      const found = await this.findUsername(identity);
      if (found.kind === 'exists') return found;
      if (found.kind === 'unverified') failed = true;
    }
    return failed ? { kind: 'unverified' } : { kind: 'missing' };
  }

  private async matchSubject(subject: ProspectiaSubject): Promise<ProspectiaMatch> {
    const found = await this.resolve(subject);
    return found.kind === 'exists' ? 'exists' : found.kind;
  }

  private async findUsername(username: string): Promise<SearchOutcome> {
    const searched = await this.findContact(username, (item) =>
      Boolean(item.id && normalizeIdentity(item.whatsapp_user_id ?? '') === username),
    );
    if (searched.kind !== 'missing') return searched;
    try {
      return await this.filterUsername(username);
    } catch {
      return searched;
    }
  }

  private async filterUsername(username: string): Promise<SearchOutcome> {
    const token = process.env.PROSPECTIA_API_ACCESS_TOKEN?.trim();
    const accountId = process.env.PROSPECTIA_ACCOUNT_ID?.trim() || '21';
    if (!token || !/^\d+$/.test(accountId)) return { kind: 'unverified' };
    const response = await fetch(
      `https://prospectia.attachmedia.com/api/v1/accounts/${accountId}/contacts/filter`,
      {
        method: 'POST',
        headers: {
          api_access_token: token,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          payload: [
            {
              attribute_key: 'whatsapp_user_id',
              filter_operator: 'equal_to',
              values: [username],
            },
          ],
        }),
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!response.ok) throw new Error(`Prospectia HTTP ${response.status}`);
    const result = (await response.json()) as {
      meta?: { count?: number };
      payload?: ProspectiaContact[];
    };
    if (!Array.isArray(result.payload)) return { kind: 'unverified' };
    const matches = result.payload.filter(
      (item) => item.id && normalizeIdentity(item.whatsapp_user_id ?? '') === username,
    );
    const count = Number(result.meta?.count ?? result.payload.length);
    const complete = !(count > result.payload.length);
    if (matches.length === 1) return { kind: 'exists', id: matches[0].id!, complete };
    if (matches.length === 0 && complete) return { kind: 'missing' };
    return { kind: 'unverified' };
  }

  private async findContact(
    query: string,
    accepts: (item: ProspectiaContact) => boolean,
  ): Promise<SearchOutcome> {
    const token = process.env.PROSPECTIA_API_ACCESS_TOKEN?.trim();
    const accountId = process.env.PROSPECTIA_ACCOUNT_ID?.trim() || '21';
    if (!token || !query || !/^\d+$/.test(accountId)) return { kind: 'unverified' };
    const search = new URL(
      `https://prospectia.attachmedia.com/api/v1/accounts/${accountId}/contacts/search`,
    );
    search.searchParams.set('q', query);
    try {
      const result = await this.get<{
        meta?: { count?: number };
        payload?: ProspectiaContact[];
      }>(search, token);
      if (!Array.isArray(result.payload)) return { kind: 'unverified' };
      const matches = result.payload.filter(accepts);
      const count = Number(result.meta?.count ?? result.payload.length);
      const complete = !(count > result.payload.length);
      if (matches.length === 1) return { kind: 'exists', id: matches[0].id!, complete };
      if (matches.length === 0 && complete) return { kind: 'missing' };
      return { kind: 'unverified' };
    } catch {
      return { kind: 'unverified' };
    }
  }

  private async get<T>(url: URL, token: string): Promise<T> {
    const response = await fetch(url, {
      method: 'GET',
      headers: { api_access_token: token, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
    });
    if (!response.ok) throw new Error(`Prospectia HTTP ${response.status}`);
    return response.json() as Promise<T>;
  }
}
