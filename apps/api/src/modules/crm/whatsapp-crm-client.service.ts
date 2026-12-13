import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EducacionLead, PamRegistration } from '@prisma/client';
import { planToPamSegmentSlug } from '@mali-one/shared';
import { PrismaService } from '../../core/prisma/prisma.service';

const PAM_MEMBERSHIP_CONFIRMATION_TEMPLATE = 'confirmacion_membresia_pam';

/** Error tipado del CRM WhatsApp (p. ej. RQ0017 missing_fields). */
export class WhatsAppCrmClientError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly missing_fields?: string[];
  readonly contact_id?: number;
  readonly cycle_id?: number | null;
  readonly assigned_user_label?: string | null;
  readonly lead_status_label?: string | null;

  constructor(message: string, opts: {
    status: number;
    code?: string;
    missing_fields?: string[];
    contact_id?: number;
    cycle_id?: number | null;
    assigned_user_label?: string | null;
    lead_status_label?: string | null;
  }) {
    super(message);
    this.name = 'WhatsAppCrmClientError';
    this.status = opts.status;
    this.code = opts.code;
    this.missing_fields = opts.missing_fields;
    this.contact_id = opts.contact_id;
    this.cycle_id = opts.cycle_id;
    this.assigned_user_label = opts.assigned_user_label;
    this.lead_status_label = opts.lead_status_label;
  }
}

/** Defs de área que el widget/ledger deben tener en WhatsApp (idempotente). */
const PAM_WIDGET_ATTR_DEFINITIONS: Array<{
  slug: string;
  label: string;
  field_type?: string;
  sort_order?: number;
}> = [
  { slug: 'payment_id', label: 'ID pago (MALI ONE)', sort_order: 1 },
  { slug: 'medio_pago', label: 'Medio de pago', sort_order: 2 },
  { slug: 'plan', label: 'Plan', sort_order: 3 },
  { slug: 'frecuencia', label: 'Frecuencia', sort_order: 4 },
  { slug: 'mp_status', label: 'Estado MP', sort_order: 5 },
  { slug: 'expiry', label: 'Caducidad', field_type: 'date', sort_order: 6 },
  { slug: 'direccion', label: 'Dirección', sort_order: 10 },
  { slug: 'ciudad', label: 'Ciudad', sort_order: 11 },
  { slug: 'distrito', label: 'Distrito', sort_order: 12 },
  { slug: 'genero', label: 'Género', sort_order: 13 },
  {
    slug: 'fecha_nacimiento',
    label: 'Fecha de nacimiento',
    field_type: 'date',
    sort_order: 14,
  },
  { slug: 'como_te_enteraste', label: 'Cómo te enteraste', sort_order: 15 },
  { slug: 'source', label: 'Origen', sort_order: 20 },
];

export type CrmSyncPayload = {
  area?: string;
  name: string;
  last_name?: string;
  phone: string;
  email?: string;
  dni?: string | null;
  opt_in?: boolean;
  opt_in_email?: boolean;
  attributes?: Record<string, string>;
  external_id?: string;
  segment_slugs?: string[];
};

export type CrmAttributeDefinition = {
  id: number;
  segment_slug: string | null;
  slug: string;
  label: string;
  field_type: string;
  sort_order: number;
  required: boolean;
  active: boolean;
};

export type CrmContactRow = {
  contact_id: number;
  area: string;
  name: string;
  last_name: string;
  phone: string | null;
  whatsapp_user_id: string | null;
  wa_username: string | null;
  email: string | null;
  dni: string | null;
  opt_in: boolean;
  opt_in_email: boolean;
  active: boolean;
  segment_slugs: string[];
  attributes: Record<string, string>;
  created_at: string;
  updated_at: string;
  assigned_user_id?: number | null;
  assigned_user_label?: string | null;
  lead_status_id?: number | null;
  lead_status_label?: string | null;
  /** Ciclo educación proyectado (contacts educación). */
  lead_id?: number | null;
};

export type EducationLeadStatusDefinition = {
  id: number;
  /** Canónico: `educacion`. Alias legacy aún posibles en catálogo de estados. */
  area: string;
  slug: string;
  label: string;
  sort_order: number;
  is_default: boolean;
  is_terminal: boolean;
  active: boolean;
  created_at: string;
  updated_at: string;
};

@Injectable()
export class WhatsappCrmClientService {
  private readonly logger = new Logger(WhatsappCrmClientService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  private get baseUrl(): string {
    return String(this.config.get('WHATSAPP_CRM_BASE_URL') ?? '')
      .trim()
      .replace(/\/$/, '');
  }

  private get token(): string {
    return String(this.config.get('WHATSAPP_CRM_SERVICE_TOKEN') ?? '').trim();
  }

  get configured(): boolean {
    return Boolean(this.baseUrl && this.token);
  }

  /** Fire-and-forget sync of a PamRegistration to WhatsApp CRM. */
  syncPamRegistration(reg: PamRegistration): void {
    void this.syncPamRegistrationAsync(reg).catch((err) => {
      this.logger.warn(
        `CRM sync failed for PamRegistration ${reg.id}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    });
  }

  async syncPamRegistrationAsync(reg: PamRegistration): Promise<void> {
    if (!this.configured) {
      this.logger.debug('WhatsApp CRM no configurado; omitiendo sync');
      return;
    }

    const phone = this.toE164Pe(reg.celular);
    if (!phone) {
      this.logger.warn(
        `CRM sync omitido: teléfono inválido en registro ${reg.id}`,
      );
      return;
    }

    await this.ensurePamWidgetAttributeDefinitions();

    // Persona (columnas) + demografía (atributos) + copia operativa de membresía.
    // Ledger ONE (checkout, privacidad, welcome SMTP) NO se replica al CRM.
    const methodSlug =
      String(reg.paymentMethod ?? 'mercado_pago').trim() || 'mercado_pago';
    const method = await this.prisma.pamPaymentMethod.findUnique({
      where: { slug: methodSlug },
    });
    const medioPagoLabel = method?.label ?? methodSlug;

    const attributes: Record<string, string> = {
      source: 'pam_widget',
      payment_id: reg.id,
      medio_pago: medioPagoLabel,
      plan: reg.plan,
      frecuencia: reg.frecuencia,
    };

    this.setAttr(attributes, 'direccion', reg.direccion);
    this.setAttr(attributes, 'ciudad', reg.ciudad);
    this.setAttr(attributes, 'distrito', reg.distrito);
    this.setAttr(attributes, 'genero', reg.genero);
    this.setAttr(attributes, 'fecha_nacimiento', reg.fechaNacimiento);
    this.setAttr(attributes, 'como_te_enteraste', reg.comoTeEnteraste);
    if (reg.mpStatus) attributes.mp_status = reg.mpStatus;
    if (reg.expiryDate) {
      attributes.expiry = reg.expiryDate.toISOString().slice(0, 10);
    }

    const segment = planToPamSegmentSlug(reg.plan);

    await this.syncContact({
      area: 'pam',
      name: reg.nombres,
      last_name: reg.apellidos,
      phone,
      email: reg.correo,
      dni: reg.dni,
      opt_in: true,
      opt_in_email: true,
      attributes,
      external_id: reg.id,
      segment_slugs: segment ? [segment] : undefined,
    });
  }

  /**
   * Plantilla WhatsApp de bienvenida al confirmar pago (approved/authorized).
   * Mali WhatsApp resuelve la línea predeterminada y la plantilla aprobada del área PAM.
   * Idempotente por id de registro salvo `force`.
   */
  async sendPamWelcomeIfNeeded(reg: PamRegistration): Promise<void> {
    await this.sendPamWelcomeTemplate(reg, { force: false, throwOnError: false });
  }

  /** Reenvío manual: ignora idempotencia y propaga errores al caller. */
  async resendPamWelcomeWhatsapp(reg: PamRegistration): Promise<{
    message_id?: string | null;
  }> {
    const result = await this.sendPamWelcomeTemplate(reg, {
      force: true,
      throwOnError: true,
    });
    return { message_id: result?.message_id ?? null };
  }

  fetchPamWelcomeDelivery(messageIds: string[]) {
    return this.request<Array<{ whatsapp_message_id: string; status: string }>>(
      'POST',
      '/api/crm/pam/welcome-delivery',
      { message_ids: messageIds },
    );
  }

  private async sendPamWelcomeTemplate(
    reg: PamRegistration,
    opts: { force: boolean; throwOnError: boolean },
  ): Promise<{ skipped?: boolean; reason?: string; message_id?: string } | null> {
    if (!this.configured) {
      if (opts.throwOnError) {
        throw new BadRequestException(
          'WhatsApp CRM no configurado (WHATSAPP_CRM_BASE_URL / TOKEN)',
        );
      }
      return null;
    }

    const templateName =
      this.config.get<string>('PAM_WA_WELCOME_TEMPLATE')?.trim() ||
      PAM_MEMBERSHIP_CONFIRMATION_TEMPLATE;

    if (
      !reg.mpStatus ||
      !(['approved', 'authorized'] as string[]).includes(reg.mpStatus)
    ) {
      if (opts.throwOnError) {
        throw new BadRequestException(
          'Solo se puede enviar bienvenida WA con pago confirmado (approved/authorized)',
        );
      }
      return null;
    }

    const phone = this.toE164Pe(reg.celular);
    if (!phone) {
      const msg = `Teléfono inválido en registro ${reg.id}`;
      if (opts.throwOnError) {
        throw new BadRequestException(msg);
      }
      this.logger.warn(`Bienvenida WA omitida: ${msg}`);
      return null;
    }

    const bodyParams = [reg.nombres.trim(), reg.plan.trim() || 'PAM'];
    if (templateName === PAM_MEMBERSHIP_CONFIRMATION_TEMPLATE) {
      if (!reg.expiryDate) {
        const message = 'Guarda la fecha de caducidad antes de enviar la bienvenida por WhatsApp';
        if (opts.throwOnError) throw new BadRequestException(message);
        this.logger.warn(`Bienvenida WA omitida para ${reg.id}: ${message}`);
        return null;
      }
      bodyParams.push(
        reg.expiryDate.toLocaleDateString('es-PE', {
          dateStyle: 'long',
          timeZone: 'UTC',
        }),
      );
    }

    let result: { skipped?: boolean; reason?: string; message_id?: string };
    try {
      const payload: Record<string, unknown> = {
        area: 'pam',
        phone,
        template_name: templateName,
        body_params: bodyParams,
      };
      if (!opts.force) {
        payload.idempotency_key = reg.id;
      }

      result = await this.request<typeof result>(
        'POST',
        '/api/crm/send-template',
        payload,
      );

      if (result?.skipped) {
        this.logger.debug(
          `Bienvenida WA ya enviada para ${reg.id} (${result.reason})`,
        );
        return result;
      }

      if (!result?.message_id) throw new Error('WhatsApp no devolvió un ID de mensaje');
    } catch (err) {
      await this.prisma.pamRegistration.update({
        where: { id: reg.id },
        data: { welcomeWhatsappMessageId: null, welcomeWhatsappFailed: true },
      });
      const message =
        err instanceof Error ? err.message : String(err);
      if (opts.throwOnError) {
        if (err instanceof BadRequestException) throw err;
        throw new BadRequestException(
          `Bienvenida WA fallida: ${message}`,
        );
      }
      this.logger.warn(`Bienvenida WA fallida para ${reg.id}: ${message}`);
      return null;
    }
    await this.prisma.pamRegistration.update({
      where: { id: reg.id },
      data: { welcomeWhatsappMessageId: result.message_id, welcomeWhatsappFailed: false },
    });
    this.logger.log(`Bienvenida WA enviada para PamRegistration ${reg.id}`);
    return result;
  }

  /** Asegura defs de attrs PAM en WhatsApp (crea solo si no existen). */
  async ensurePamWidgetAttributeDefinitions(): Promise<void> {
    if (!this.configured) return;
    try {
      await this.request('POST', '/api/crm/attribute-definitions/ensure', {
        area: 'pam',
        definitions: PAM_WIDGET_ATTR_DEFINITIONS,
      });
    } catch (err) {
      this.logger.warn(
        `No se pudieron asegurar defs de atributos PAM: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  /** Fire-and-forget sync de lead Educación → WhatsApp CRM. */
  syncEducacionLead(lead: EducacionLead): void {
    void this.syncEducacionLeadAsync(lead).catch((err) => {
      this.logger.warn(
        `CRM sync failed for EducacionLead ${lead.id}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    });
  }

  async syncEducacionLeadAsync(lead: EducacionLead): Promise<void> {
    if (!this.configured) {
      this.logger.debug('WhatsApp CRM no configurado; omitiendo sync Educación');
      return;
    }

    const phone = this.toE164Pe(lead.celular);
    const email = String(lead.email ?? '').trim() || undefined;
    const dni = String(lead.dni ?? '').trim() || null;
    if (!phone && !email && !dni) {
      throw new Error(
        `Lead ${lead.id} sin phone, email ni dni; no se puede sincronizar`,
      );
    }

    const lastName = String(lead.apellidos ?? '').trim();
    const isLanding = lead.captureSource === 'landing';
    const categoria = this.resolveEducacionCategoria(lead);

    // Área canónica educacion + categoría (no educacion_ep/ca como área).
    await this.request('POST', '/api/crm/origins', {
      area: 'educacion',
      categoria,
      channel: 'widget',
      external_id: String(lead.id),
      source_key: isLanding
        ? 'educacion_landing'
        : 'educacion_lead_widget',
      source_label: isLanding
        ? 'Landing MALI Educación'
        : 'Ficha web MALI Educación',
      name: lead.nombres,
      last_name: lastName,
      phone: phone || undefined,
      email,
      dni,
      opt_in: true,
      opt_in_email: Boolean(lead.optInMarketing && email),
      payload: {
        fuente: lead.fuente,
        source: lead.source,
        programa: this.resolveEducacionPrograma(lead),
        curso: lead.courseTitle ?? lead.courseSlug,
        curso_url: lead.pageUrl,
        page_url: lead.pageUrl,
        capture_source: lead.captureSource,
        referrer: lead.referrer,
        utm_source: lead.utmSource,
        utm_medium: lead.utmMedium,
        utm_campaign: lead.utmCampaign,
        utm_content: lead.utmContent,
        utm_term: lead.utmTerm,
        gclid: lead.gclid,
        fbclid: lead.fbclid,
        educacion_lead_id: lead.id,
      },
    });
  }

  /** Categoría comercial ca|ep (aliases legacy whatsappArea → categoría). */
  private resolveEducacionCategoria(lead: EducacionLead): 'ca' | 'ep' {
    const area = String(lead.whatsappArea ?? '').trim().toLowerCase();
    if (area === 'educacion_ca' || area === 'ca') return 'ca';
    return 'ep';
  }

  /** Segmento web para tipificación (EP / Diseño / CA). */
  private resolveEducacionPrograma(lead: EducacionLead): string {
    const url = String(lead.pageUrl ?? '').toLowerCase();
    if (url.includes('/diseno-y-comunicaciones/')) {
      return 'diseno-y-comunicaciones';
    }
    if (this.resolveEducacionCategoria(lead) === 'ca') {
      return 'cursos-de-arte';
    }
    return 'extension-profesional';
  }

  private setAttr(
    attrs: Record<string, string>,
    key: string,
    value: string | null | undefined,
  ) {
    const v = String(value ?? '').trim();
    if (v) attrs[key] = v;
  }

  async syncContact(payload: CrmSyncPayload): Promise<unknown> {
    return this.request('POST', '/api/crm/sync', payload);
  }

  async patchContact(
    contactId: number,
    body: {
      name?: string;
      last_name?: string;
      email?: string | null;
      dni?: string | null;
      opt_in?: boolean;
      opt_in_email?: boolean;
      segment_slugs?: string[];
      attributes?: Record<string, string>;
    },
    area = 'pam',
  ): Promise<CrmContactRow> {
    const qs = new URLSearchParams({ area });
    return this.request(
      'PATCH',
      `/api/crm/contacts/${contactId}?${qs.toString()}`,
      body,
    );
  }

  async fetchAttributeDefinitions(
    area = 'pam',
  ): Promise<CrmAttributeDefinition[]> {
    const qs = new URLSearchParams({ area });
    return this.request(
      'GET',
      `/api/crm/attribute-definitions?${qs.toString()}`,
    );
  }

  async fetchSegments(
    area = 'pam',
  ): Promise<Array<{ slug: string; label: string; color_key?: string }>> {
    const qs = new URLSearchParams({ area });
    return this.request('GET', `/api/crm/segments?${qs.toString()}`);
  }

  async createAttributeDefinition(body: {
    area?: string;
    scope: 'area' | 'segment';
    segment_slug?: string;
    slug: string;
    label: string;
    field_type?: string;
    sort_order?: number;
    required?: boolean;
  }): Promise<CrmAttributeDefinition> {
    return this.request('POST', '/api/crm/attribute-definitions', {
      area: body.area ?? 'pam',
      ...body,
    });
  }

  async updateAttributeDefinition(
    id: number,
    body: {
      label: string;
      field_type?: string;
      sort_order?: number;
      required?: boolean;
      active?: boolean;
    },
    area = 'pam',
  ): Promise<CrmAttributeDefinition> {
    const qs = new URLSearchParams({ area });
    return this.request(
      'PATCH',
      `/api/crm/attribute-definitions/${id}?${qs.toString()}`,
      body,
    );
  }

  async fetchAudience(params: {
    area?: string;
    segment?: string;
    segments?: string[];
    exclude_segments?: string[];
    attr_key?: string;
    attr_value?: string;
    page?: number;
    limit?: number;
    opt_in_email?: boolean;
  }): Promise<{
    items: Array<{
      contact_id: number;
      email: string;
      name: string;
      last_name: string;
      phone: string;
      attributes: Record<string, string>;
    }>;
    total: number;
    page: number;
    limit: number;
    pages: number;
    area: string;
  }> {
    const segments =
      params.segments?.map((s) => s.trim()).filter(Boolean) ??
      (params.segment ? [params.segment.trim()] : []);
    const exclude =
      params.exclude_segments?.map((s) => s.trim()).filter(Boolean) ?? [];

    const usePost = segments.length > 1 || exclude.length > 0;

    if (usePost) {
      return this.request('POST', '/api/crm/audience', {
        area: params.area ?? 'pam',
        segments: segments.length ? segments : undefined,
        segment: segments.length === 1 ? segments[0] : params.segment,
        exclude_segments: exclude.length ? exclude : undefined,
        attr_key: params.attr_key,
        attr_value: params.attr_value,
        page: params.page,
        limit: params.limit,
        opt_in_email: params.opt_in_email,
      });
    }

    const qs = new URLSearchParams();
    qs.set('area', params.area ?? 'pam');
    if (segments[0]) qs.set('segment', segments[0]);
    if (params.attr_key) qs.set('attr_key', params.attr_key);
    if (params.attr_value !== undefined) qs.set('attr_value', params.attr_value);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.opt_in_email !== undefined) {
      qs.set('opt_in_email', String(params.opt_in_email));
    }

    return this.request('GET', `/api/crm/audience?${qs.toString()}`);
  }

  async fetchContacts(params: {
    area?: string;
    q?: string;
    segment?: string;
    has_email?: boolean;
    opt_in_email?: boolean;
    attr_key?: string;
    attr_value?: string;
    page?: number;
    limit?: number;
  }): Promise<{
    items: CrmContactRow[];
    total: number;
    page: number;
    limit: number;
    pages: number;
    area: string;
  }> {
    const qs = new URLSearchParams();
    qs.set('area', params.area ?? 'pam');
    if (params.q) qs.set('q', params.q);
    if (params.segment) qs.set('segment', params.segment);
    if (params.attr_key) qs.set('attr_key', params.attr_key);
    if (params.attr_value !== undefined) qs.set('attr_value', params.attr_value);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.has_email !== undefined) qs.set('has_email', String(params.has_email));
    if (params.opt_in_email !== undefined) {
      qs.set('opt_in_email', String(params.opt_in_email));
    }

    return this.request('GET', `/api/crm/contacts?${qs.toString()}`);
  }

  async fetchEducationContacts(params: {
    area?: string;
    q?: string;
    segment?: string;
    attr_key?: string;
    attr_value?: string;
    page?: number;
    limit?: number;
  }): Promise<{
    items: CrmContactRow[];
    total: number;
    page: number;
    limit: number;
    pages: number;
  }> {
    const qs = new URLSearchParams({ area: params.area ?? 'all' });
    if (params.q) qs.set('q', params.q);
    if (params.segment) qs.set('segment', params.segment);
    if (params.attr_key) qs.set('attr_key', params.attr_key);
    if (params.attr_value) qs.set('attr_value', params.attr_value);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    return this.request('GET', `/api/crm/education/contacts?${qs}`);
  }

  async fetchEducationLeads(params: {
    area?: string;
    channel?: string;
    q?: string;
    view?: string;
    unassigned?: boolean;
    page?: number;
    limit?: number;
  }): Promise<{
    items: Array<{
      id: number;
      area: string;
      channel: string;
      source_key: string | null;
      source_label: string | null;
      phone: string | null;
      whatsapp_user_id: string | null;
      wa_username: string | null;
      email: string | null;
      contact_id: number | null;
      first_seen_at: string;
      last_seen_at: string;
      contacts: {
        id: number;
        name: string;
        last_name: string;
        phone: string | null;
        whatsapp_user_id: string | null;
        wa_username: string | null;
        email: string | null;
        lead_status: { label: string } | null;
      } | null;
      classification: string;
      assignment_rule: string;
      conflict_reason: string | null;
      previous_assigned_user_id: number | null;
      previous_advisor_label: string | null;
      previous_status_label: string | null;
      previous_interaction_at: string | null;
      reviewed_at: string | null;
      cycle_id: number | null;
      is_current_cycle: boolean;
      assigned_user_id: number | null;
      assigned_user_label: string | null;
      requires_review: boolean;
      lead_status_id: number | null;
    }>;
    counts: { recent: number; new_number: number; duplicate: number;
      reassignable: number; conflict: number;
      in_progress: number; unassigned: number; eligible: number };
    total: number;
    page: number;
    limit: number;
    pages: number;
  }> {
    const qs = new URLSearchParams({ area: params.area ?? 'all' });
    if (params.channel) qs.set('channel', params.channel);
    if (params.q) qs.set('q', params.q);
    if (params.view) qs.set('view', params.view);
    if (params.unassigned) qs.set('unassigned', 'true');
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    return this.request('GET', `/api/crm/education/leads?${qs}`);
  }

  async fetchEducationCycles(params: {
    area?: string;
    channel?: string;
    q?: string;
    view?: string;
    page?: number;
    limit?: number;
  }) {
    const qs = new URLSearchParams({ area: params.area ?? 'all' });
    if (params.channel) qs.set('channel', params.channel);
    if (params.q) qs.set('q', params.q);
    if (params.view) qs.set('view', params.view);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    return this.request('GET', `/api/crm/education/cycles?${qs}`);
  }

  setEducationCycleAssignee(id: number, advisorEmail: string) {
    return this.request<{ changed: boolean; reason?: string }>(
      'PATCH', `/api/crm/education/cycles/${id}/assignee`, { advisor_email: advisorEmail },
    );
  }

  /** Último mensaje escrito por un asesor en los chats de cada ciclo (máx. 500 ciclos). */
  fetchEducationCycleLastReplies(ids: number[]) {
    return this.request<Array<{ cycle_id: number; email: string; at: string }>>(
      'POST', '/api/crm/education/cycles/last-replies', { ids },
    );
  }

  fetchEducationCycleHistory(id: number) {
    return this.request<{
      stages: Array<{ id: string; date: string; previous: string; next: string; actor: string; note: string | null }>;
      chats: Array<{ id: number; date: string; count: number }>;
    }>('GET', `/api/crm/education/cycles/${id}/history`);
  }

  setEducationCycleStage(id: number, stageSlug: string, actorEmail?: string | null) {
    return this.request<{ data: { changed: boolean; reason?: string } }>(
      'PATCH', `/api/crm/education/cycles/${id}/stage`,
      { stage_slug: stageSlug, ...(actorEmail ? { actor_email: actorEmail } : {}) },
    );
  }

  fetchEducationQueueSnapshot(after: number) {
    return this.request<{ items: WaEducationQueueCycle[]; next: number | null }>(
      'GET', `/api/crm/education/queue-snapshot?after=${after}`,
    );
  }

  fetchEducationSla(params: { area?: string; from?: string; to?: string }) {
    const qs = new URLSearchParams({ area: params.area ?? 'all' });
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    return this.request<{
      summary: {
        answered_count: number;
        met_count: number;
        sla_met_pct: number;
        avg_first_response_minutes: number;
        unanswered_open_count: number;
        sla_minutes: number;
      };
      by_advisor: Array<{
        assigned_user_id: number | null;
        advisor_label: string;
        answered_count: number;
        met_count: number;
        sla_met_pct: number;
        avg_first_response_minutes: number;
      }>;
      area_label: string;
      filters: { from: string; to: string; category: string[] | null };
      note: string;
    }>('GET', `/api/crm/education/sla?${qs}`);
  }

  private advisorCache?: { at: number; rows: Array<{ id: number; label: string; email?: string; areas: string[] }> };

  /** Asesores de WA (etiqueta «Primer nombre Primer apellido» y correo), guardados 10 min. */
  async educationAdvisorDirectory() {
    if (!this.advisorCache || Date.now() - this.advisorCache.at > 10 * 60_000) {
      this.advisorCache = { at: Date.now(), rows: (await this.fetchEducationManagementCatalogs()).advisors ?? [] };
    }
    return this.advisorCache.rows;
  }

  fetchEducationManagementCatalogs() {
    return this.request<{
      advisors: Array<{ id: number; label: string; email?: string; areas: string[] }>;
      statuses: Array<{ id: number; area: string; slug: string; label: string; is_default: boolean }>;
    }>('GET', '/api/crm/education/management-catalogs');
  }

  fetchEducationStatuses() {
    return this.request<EducationLeadStatusDefinition[]>(
      'GET', '/api/crm/education/statuses');
  }

  createEducationStatus(body: {
    area: string; slug: string; label: string; sort_order?: number;
    is_default?: boolean; is_terminal?: boolean;
  }) {
    return this.request<EducationLeadStatusDefinition>(
      'POST', '/api/crm/education/statuses', body);
  }

  updateEducationStatus(id: number, body: {
    area: string; label?: string; sort_order?: number;
    is_default?: boolean; is_terminal?: boolean; active?: boolean;
  }) {
    return this.request<EducationLeadStatusDefinition>(
      'PATCH', `/api/crm/education/statuses/${id}`, body);
  }

  patchEducationManagement(contactId: number, area: string, changes: {
    assigned_user_id?: number | null; lead_status_id?: number | null; lead_id?: number;
    actor_email?: string;
    promise_at?: string | null;
    lost_reason?: string | null;
  }) {
    return this.request('PATCH',
      `/api/crm/education/contacts/${contactId}/management?${new URLSearchParams({ area })}`,
      changes);
  }

  createManualEducationLead(body: {
    source_key: string;
    categoria: string;
    name: string;
    last_name?: string;
    phone?: string;
    email?: string;
    dni?: string;
    curso?: string;
    actor_email?: string;
  }) {
    return this.request<{
      contact_id: number;
      origin_id: number;
      cycle_id: number | null;
      created: true;
    }>('POST', '/api/crm/education/leads/manual', body);
  }

  distributeEducation(params: { area: string; channel?: string; q?: string; actor_email?: string }) {
    return this.request<{ assigned: number; by_area: Array<{ area: string; assigned: number }> }>(
      'POST', '/api/crm/education/distribute', params);
  }

  reviewEducationEntry(id: number, area: string, action: string, actor_email?: string) {
    return this.request('PATCH',
      `/api/crm/education/entries/${id}/review?${new URLSearchParams({ area })}`,
      { action, actor_email });
  }

  /** Timeouts by operation class — lists fail fast; heavy mutations get more room. */
  private timeoutMsFor(method: 'GET' | 'POST' | 'PATCH', path: string): number {
    if (path === '/api/crm/pam/welcome-delivery') return 2_500;
    const getMs = Number(this.config.get('WHATSAPP_CRM_GET_TIMEOUT_MS') ?? 12_000);
    const mutationMs = Number(
      this.config.get('WHATSAPP_CRM_MUTATION_TIMEOUT_MS') ?? 15_000,
    );
    const heavyMs = Number(this.config.get('WHATSAPP_CRM_HEAVY_TIMEOUT_MS') ?? 30_000);
    if (method === 'GET') return Number.isFinite(getMs) && getMs > 0 ? getMs : 12_000;
    if (path.includes('/distribute') || path.includes('/ingest')) {
      return Number.isFinite(heavyMs) && heavyMs > 0 ? heavyMs : 30_000;
    }
    return Number.isFinite(mutationMs) && mutationMs > 0 ? mutationMs : 15_000;
  }

  private async request<T = unknown>(
    method: 'GET' | 'POST' | 'PATCH',
    path: string,
    body?: unknown,
  ): Promise<T> {
    if (!this.configured) {
      throw new Error('WhatsApp CRM no configurado');
    }

    const timeoutMs = this.timeoutMsFor(method, path);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'X-Crm-Service-Token': this.token,
        },
        body:
          method === 'POST' || method === 'PATCH'
            ? JSON.stringify(body ?? {})
            : undefined,
        signal: controller.signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        this.logger.warn(
          `CRM timeout method=${method} path=${path} timeoutMs=${timeoutMs}`,
        );
        throw new Error(
          `CRM WhatsApp no respondió a tiempo (${timeoutMs} ms) en ${method} ${path}`,
        );
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }

    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      data?: T;
      message?: string | {
        code?: string;
        message?: string;
        missing_fields?: string[];
        contact_id?: number;
        cycle_id?: number | null;
        assigned_user_label?: string | null;
        lead_status_label?: string | null;
      };
      code?: string;
      missing_fields?: string[];
      contact_id?: number;
      cycle_id?: number | null;
      assigned_user_label?: string | null;
      lead_status_label?: string | null;
    };

    if (!res.ok || json.ok === false) {
      const nested = typeof json.message === 'object' && json.message
        ? json.message
        : null;
      const code = nested?.code ?? json.code;
      const missing = nested?.missing_fields ?? json.missing_fields;
      const message = nested?.message
        ?? (typeof json.message === 'string' ? json.message : null)
        ?? `CRM HTTP ${res.status} en ${method} ${path}`;
      throw new WhatsAppCrmClientError(message, {
        status: res.status,
        code,
        missing_fields: Array.isArray(missing) ? missing : undefined,
        contact_id: nested?.contact_id ?? json.contact_id,
        cycle_id: nested?.cycle_id ?? json.cycle_id,
        assigned_user_label: nested?.assigned_user_label ?? json.assigned_user_label,
        lead_status_label: nested?.lead_status_label ?? json.lead_status_label,
      });
    }

    return (json.data ?? json) as T;
  }

  /** Normalize Peruvian mobile to E.164 without +. */
  toE164Pe(raw: string): string | null {
    const digits = String(raw ?? '').replace(/\D/g, '');
    if (!digits) return null;
    if (/^51[1-9]\d{7,11}$/.test(digits)) return digits;
    if (/^9\d{8}$/.test(digits)) return `51${digits}`;
    if (/^[1-9]\d{7,14}$/.test(digits)) return digits;
    return null;
  }
}

export interface WaEducationQueueCycle {
  contact_id?: number;
  conversation_id?: number | null;
  id: number;
  category: string;
  advisor_email: string | null;
  advisor_name: string | null;
  name: string | null;
  last_name: string | null;
  phone?: string | null;
  wa_username?: string | null;
  /** Versiones anteriores de mali-whatsapp no los envían. */
  whatsapp_user_id?: string | null;
  dni?: string | null;
  email?: string | null;
  stage_slug: string;
  source_label: string | null;
  channel: string | null;
  interest_course: string | null;
  started_at: string;
  updated_at: string;
  closed_at: string | null;
  close_reason: string | null;
  promise_at: string | null;
  requires_review: boolean;
  /** Versiones anteriores de mali-whatsapp no los envían. */
  last_interaction_at?: string | null;
  unread?: boolean;
  /** Asignación vigente del asesor. */
  assigned_at?: string | null;
}
