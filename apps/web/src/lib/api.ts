import type {
  DocumentType,
  Gender,
  ReceiptType,
  AppModule,
  AppUserDto,
  AuthUser,
  BrandSpinnerConfigDto,
} from '@mali-one/shared';

/** Área canónica de ficha Educación (WhatsApp). */
export type EducationArea = 'educacion';
/** Filtro de listados CRM: categoría, no tenant. */
export type EducationCategoryScope = 'all' | 'general' | 'ca' | 'ep';
/**
 * Alias histórico aún usado por Catálogo Educación / captura (follow-up).
 * No usar en CRM Educación.
 */
export type EducationAreaAlias = 'educacion' | 'educacion_ca' | 'educacion_ep';
export type EducationLeadStatusDefinition = {
  id: number;
  area: EducationAreaAlias | string;
  slug: string;
  label: string;
  sort_order: number;
  is_default: boolean;
  is_terminal: boolean;
  active: boolean;
  created_at: string;
  updated_at: string;
};
export type ProspectiaMatch = 'exists' | 'missing' | 'unverified';
export type EducationContact = {
  contact_id: number;
  area: EducationArea | string;
  name: string;
  last_name: string;
  phone: string | null;
  whatsapp_user_id: string | null;
  wa_username: string | null;
  email: string | null;
  dni: string | null;
  opt_in: boolean;
  opt_in_email: boolean;
  segment_slugs: string[];
  attributes: Record<string, string>;
  categorias?: string[];
  lead_id?: number | null;
  categoria?: string | null;
  assigned_user_id?: number | null;
  assigned_user_label?: string | null;
  requires_review?: boolean;
  lead_status_id?: number | null;
  lead_status_label?: string | null;
};
export type EducationLead = {
  id: number;
  area: EducationArea | string;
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
  classification: 'new' | 'duplicate' | 'conflict' | 'dismissed';
  assignment_rule: 'new_number' | 'same_advisor' | 'reassignable' | 'conflict';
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
};
export type EducationLeadCounts = {
  recent: number; new_number: number; duplicate: number; reassignable: number; conflict: number;
  in_progress: number; unassigned: number; eligible: number;
};
export type EducationCycleView =
  | 'open' | 'closed' | 'review' | 'unassigned' | 'stale' | 'solo_contacto';
export type EducationPaymentLink = {
  saleId: string;
  waCycleId: number | null;
  opportunityId?: string | null;
  status: 'reportado' | 'parcial' | 'pagado' | 'revertido';
  code: string | null;
};

export type EducationCycle = {
  id: number;
  area: EducationArea | string;
  contact_id: number;
  person_id: number;
  categoria: string | null;
  categoria_label: string | null;
  curso_interes: string;
  channel: string | null;
  source_label: string | null;
  assignment_rule: EducationLead['assignment_rule'] | null;
  classification: EducationLead['classification'] | null;
  latest_capture_at: string | null;
  started_at: string;
  last_interaction_at: string;
  closed_at: string | null;
  promise_at?: string | null;
  lost_reason?: string | null;
  assigned_user_id: number | null;
  assigned_user_label: string | null;
  lead_status_id: number | null;
  lead_status: { id: number; label: string; slug: string } | null;
  lead_score: number | null;
  requires_review: boolean;
  conversation_id: number | null;
  /** Identificador pago↔ciclo (EducacionSale). */
  payment_link?: EducationPaymentLink | null;
  contacts: {
    id: number;
    person_id: number;
    name: string;
    last_name: string;
    phone: string | null;
    email: string | null;
    whatsapp_user_id: string | null;
    wa_username: string | null;
  };
};
export type EducationCycleCounts = {
  open: number;
  closed: number;
  review: number;
  unassigned: number;
  stale?: number;
  solo_contacto?: number;
};
export type EducationSlaReport = {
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
  filters: { from: string; to: string; category: string[] | null };
  note: string;
};
export type EducationManagementCatalog = {
  advisors: Array<{ id: number; label: string; areas: string[] }>;
  statuses: Array<{ id: number; area: string; slug: string; label: string; is_default: boolean }>;
};
export type EducationCatalog = {
  attributes: Array<{
    id: number; area: EducationArea | string; segment_slug: string | null;
    slug: string; label: string; sort_order: number; active: boolean;
  }>;
  segments: Array<{
    area: EducationArea | string; slug: string; label: string; color_key?: string;
  }>;
};

const API_BASE = '';

async function downloadTreasuryXlsx(path: string, fallbackName: string) {
  const res = await fetch(`${API_BASE}${path}`, { credentials: 'include' });
  if (!res.ok) {
    const error = await res.json().catch(() => ({ message: res.statusText }));
    const message = error.message;
    const text = Array.isArray(message)
      ? message.join(', ')
      : typeof message === 'string'
        ? message
        : res.statusText;
    throw new Error(text || 'No se pudo exportar');
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const match = disposition.match(/filename="([^"]+)"/);
  const filename = match?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export class ApiRequestError extends Error {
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
    this.name = 'ApiRequestError';
    this.status = opts.status;
    this.code = opts.code;
    this.missing_fields = opts.missing_fields;
    this.contact_id = opts.contact_id;
    this.cycle_id = opts.cycle_id;
    this.assigned_user_label = opts.assigned_user_label;
    this.lead_status_label = opts.lead_status_label;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    ...options,
    headers: {
      ...(options.body instanceof FormData
        ? {}
        : { 'Content-Type': 'application/json' }),
      ...options.headers,
    },
  });

  if (!res.ok) {
    if (res.status === 504 || res.status === 502 || res.status === 524) {
      throw new Error(
        'La solicitud tardó demasiado. Inténtalo de nuevo en unos segundos.',
      );
    }
    const error = await res.json().catch(() => ({ message: res.statusText })) as {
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
    const nested = typeof error.message === 'object' && error.message ? error.message : null;
    const code = nested?.code ?? error.code;
    const missing = nested?.missing_fields ?? error.missing_fields;
    const message = nested?.message
      ?? (Array.isArray(error.message) ? error.message.join(', ') : null)
      ?? (typeof error.message === 'string' ? error.message : null)
      ?? res.statusText;
    throw new ApiRequestError(message || `Error de solicitud (${res.status})`, {
      status: res.status,
      code,
      missing_fields: Array.isArray(missing) ? missing : undefined,
      contact_id: nested?.contact_id ?? error.contact_id,
      cycle_id: nested?.cycle_id ?? error.cycle_id,
      assigned_user_label: nested?.assigned_user_label ?? error.assigned_user_label,
      lead_status_label: nested?.lead_status_label ?? error.lead_status_label,
    });
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const contentType = res.headers.get('content-type');
  if (contentType?.includes('application/json')) {
    return res.json();
  }

  return res as unknown as T;
}

type EducacionOfertaDto = {
  id: string;
  nombre: string;
  codigo: string | null;
  crmDisponible: boolean;
  precio: number | null;
  descuento: string | null;
  horario: string | null;
  activo: boolean;
  sortOrder: number;
  areaId: string | null;
  area: { id: string; nombre: string; parentNombre: string | null } | null;
  cursos?: { id: string; nombre: string }[];
};

export type EducacionSigeOferta = {
  id: string; sigeId: number; periodo: string; edad: string | null; horario: string; docente: string | null;
  fechaInicio: string; fechaFin: string; matriculados: number; libres: number;
  cursoId: string | null; curso: string; sedeId: string | null; sede: string | null; codigo: string | null;
};
export type EducacionSigeOfertas = { syncedAt: string | null; enabled: boolean; items: EducacionSigeOferta[] };

type EducacionOfertaInput = {
  nombre: string;
  precio?: number | null;
  descuento?: string | null;
  horario?: string | null;
  activo?: boolean;
  sortOrder?: number;
  areaId?: string | null;
  cursoIds?: string[];
};

type EducacionAreaDto = {
  id: string;
  slug: string;
  nombre: string;
  parentId: string | null;
  whatsappArea: string | null;
  activo: boolean;
  sortOrder: number;
  lineas: number;
  cursos: number;
};

type EducacionAreaInput = {
  nombre: string;
  parentId?: string | null;
  whatsappArea?: string | null;
  activo?: boolean;
  sortOrder?: number;
};

type EducacionCatalogSedeDto = {
  id: string;
  slug: string;
  nombre: string;
  direccion: string | null;
  whatsapp: string | null;
  correo: string | null;
  brochureUrl: string | null;
  icon: string;
  horarioHtml: string | null;
  lat: number | null;
  lng: number | null;
  districtId: string | null;
  distrito: { id: string; nombre: string } | null;
  showOnSelector: boolean;
  showOnMap: boolean;
  activo: boolean;
  sortOrder: number;
};

type EducacionSedeInput = {
  nombre: string;
  direccion?: string | null;
  whatsapp?: string | null;
  correo?: string | null;
  brochureUrl?: string | null;
  icon?: string | null;
  horarioHtml?: string | null;
  lat?: number | null;
  lng?: number | null;
  districtId?: string | null;
  showOnSelector?: boolean;
  showOnMap?: boolean;
  activo?: boolean;
  sortOrder?: number;
};

type EducacionDistritoDto = {
  id: string;
  nombre: string;
  slug: string;
  brochureUrl: string | null;
  sortOrder: number;
  sedes: number;
};

/** Un lado (ONE o mali-whatsapp) de un posible vínculo del mismo lead. */
export type WaLinkSide = {
  name: string | null; phone: string | null; email: string | null; username: string | null;
  category: string; stage: string; advisor_email: string | null;
};

/** Medio de pago cuando la operación no está en Treasury. Todos exigen N° de operación. */
export type CrmEducationPaymentMethod =
  | 'efectivo' | 'tarjeta' | 'enlace_niubiz' | 'transferencia_ibk' | 'transferencia_bcp_ah'
  | 'transferencia_bcp_cte' | 'dscto_planilla' | 'beca' | 'yape' | 'plin'
  | 'plataforma_pago_efectivo' | 'mercado_pago';
export const CRM_EDUCATION_PAYMENT_METHODS: Array<[CrmEducationPaymentMethod, string]> = [
  ['efectivo', 'Efectivo'], ['tarjeta', 'Tarjeta'], ['enlace_niubiz', 'Enlace Niubiz'],
  ['transferencia_ibk', 'Transferencia IBK'], ['transferencia_bcp_ah', 'Transferencia BCP AH'],
  ['transferencia_bcp_cte', 'Transferencia BCP CTE'], ['dscto_planilla', 'Dscto Planilla'],
  ['beca', 'Beca'], ['yape', 'Yape'], ['plin', 'Plin'],
  ['plataforma_pago_efectivo', 'Plataforma Pago Efectivo'], ['mercado_pago', 'Mercado Pago'],
];

export type CrmEducationReportedPayment = {
  sale_id: string; report_id?: string; opportunity_id: string; reported_txn_code: string | null; without_treasury: boolean;
};

type PendingPerson = {
  id: string; name: string | null; last_name: string | null; phone: string | null; email: string | null; document_id: string | null;
};

/** Ficha de persona con los datos que Caja necesita para boletear. */
export type CrmEducationSalePerson = PendingPerson & {
  birth_date: string | null; district: string | null; department: string | null;
  document_type?: DocumentType | null; gender?: Gender | null; address?: string | null;
};

/** Familia: miembros y todos sus ciclos, para seguir a cada participante. */
export type CrmEducationFamilyMember = {
  id: string; name: string | null; last_name: string | null; phone: string | null; email?: string | null;
  document_id: string | null; family_id?: string | null;
};
/** Dos fichas que parecen la misma persona. */
export type CrmEducationDuplicate = {
  id: string;
  /** teléfono, correo o documento; vacío si se eligieron a mano. */
  shared: string[];
  last_activity: string | null;
  persons: Array<{
    id: string; name: string; created_at: string; phones: string[]; email: string | null; document_id: string | null;
    conversations: CrmEducationFamily['members'][number]['conversations'];
    cycles: Array<{
      id: string; wa_cycle_id: number | null; created_at: string; category: string; stage_slug: string; advisor_email: string | null;
      closed: boolean; interest: string | null; payment: boolean; eligible: string[];
    }>;
  }>;
};
export type CrmEducationFamily = {
  family_id: string | null;
  duplicates?: Array<{ id: string; name: string; open_cycles: Array<{ id: string; category: string; advisor_email: string | null; stage_slug: string }> }>;
  members: Array<CrmEducationFamilyMember & {
    /** Primer contacto que llegó: la familia se nombra por él. */
    titular: boolean;
    family_role: string | null;
    /** Escribió por algún ciclo (papá, mamá); si no, es solo participante (hijo). */
    is_contact: boolean;
    /** Otros números de la misma persona. */
    other_phones: string[];
    other_emails?: string[];
    conversations: Array<{ kind: 'whatsapp' | 'prospectia'; url: string; date: string }>;
  }>;
  cycles: Array<{
    id: string; created_at: string; category: string; interest_course: string | null; interest_sede: string | null;
    stage_slug: string; closed_at: string | null; advisor_email: string | null;
    contact: { id: string; name: string | null }; participant: { id: string; name: string | null };
    payment_pending: boolean; sold: string | null; amount_agreed: number | null;
    payments: Array<{
      amount: number; receipt_number: string | null; paid_at: string;
      /** pending = en Caja, observed = Caja observó, confirmed = validado. */
      status?: string; receipt_type?: string | null; courses?: string[];
    }>;
  }>;
};

/** Lo vendido: programa (Extensión Profesional) o curso del catálogo. */
export type CrmEducationSoldItem = {
  catalog_ref: string | null; label: string; version: string | null; modality: string | null;
  schedule: string | null; sede: string | null;
};

export type CrmEducationSaleOptions = {
  cursos: Array<{ id: string; nombre: string; horario: string | null }>;
  programas: Array<{ id: string; nombre: string }>;
  sedes: Array<{ id: string; nombre: string; slug: string }>;
  /** Extensión Profesional: programas y cursos; `crm` = el asesor puede ofrecerlo. */
  ep?: Array<{
    ref: string; nombre: string; crm: boolean;
    /** ACL Cursos Libres · DCC Diseño y Comunicaciones · ACP programa. */
    linea: string | null;
    /** Dónde se busca: su línea y, si es de un programa, también el programa. */
    grupos: string[];
  }>;
};

/** Un reporte de pago de Caja (varios por ciclo). */
/** Pago o venta que no cuadra: no tiene reporte que validar. */
export type CrmEducationPaymentIssue = {
  reason: string; sale_id: string | null; opportunity_id: string | null; code: string | null; advisor: string | null;
  person: string | null; document_id: string | null; amount: number | null; date: string;
  /** true: el asesor lo confirma o descarta (Caja lo ve en Observados). false: fallo de datos para sistemas. */
  with_advisor: boolean;
  /** Datos del contacto, el alumno y el curso, para el buscador. */
  search?: string;
};

export type CrmEducationPendingPayment = {
  receipt_number?: string | null;
  /** Validación de Caja de este reporte (para anularla). */
  application_id?: string | null;
  report_id: string; report_status?: 'pending' | 'confirmed' | 'observed' | string;
  receipt_type?: ReceiptType | null; invoice_ruc?: string | null; invoice_name?: string | null;
  /** Fecha de boleteo (validación de Caja). */
  billed_at?: string | null;
  caja_note?: string | null; oferta_codigo?: string | null;
  opportunity_id: string; sale_id: string | null; reported_at: string | null; stage_slug: string; closed: boolean;
  category: string; interest_course: string | null; interest_sede: string | null; advisor_email: string | null;
  person: PendingPerson; beneficiary: PendingPerson | null;
  missing_fields: string[];
  item: CrmEducationSoldItem | null;
  /** Carrito: los demás cursos del mismo pago. */
  extra_items?: CrmEducationSoldItem[];
  currency: string; amount_agreed: number; amount_applied: number; balance: number;
  /** Importe de este reporte (no el total de la venta). */
  report_amount: number;
  family_share?: { amount: number; total: number } | null;
  reported_txn_code: string | null; reported_method: CrmEducationPaymentMethod | null; without_treasury_note: string | null;
  has_proof?: boolean;
  proof_url?: string | null;
  observed_note?: string | null;
  candidates: Array<{
    provider: 'niubiz' | 'paycash' | 'mercadopago'; provider_payment_id: string; transaction_code: string;
    amount: number; currency: string; status: string;
    settlement_kind: 'positive' | 'authorized' | 'in_progress' | 'negative' | 'unknown';
    available: number; customer_name: string | null; transacted_at: string | null;
  }>;
};

/** full: las tres vistas · advisor: su bandeja · cashier: Caja · none: sin rol. */
export type CrmEducationAccess = 'full' | 'advisor' | 'cashier' | 'none';
export type CrmEducationMember = {
  email: string; name: string; role: string | null; team: 'ca' | 'ep' | 'ambos' | null;
  area: string; extra_areas: string[]; categories: string[]; include_lines: string[]; exclude_lines: string[];
  editable: boolean;
  shifts: Array<{ weekday: number; start: string; end: string; lunch_start: string | null; lunch_end: string | null; remote: boolean }>;
};

export const api = {
  bcpSync: (sourceId: string, start = false) => request<{
    server?: boolean; running: boolean; done: number; added: number; expires?: number; error?: string;
  }>(start ? '/api/treasury/bcp/sync' : '/api/treasury/bcp/status?sourceId=' + encodeURIComponent(sourceId), start ? { method: 'POST', body: JSON.stringify({ sourceId }) } : {}),
  bcpRows: (sourceId: string, cursor = '') => request<{
    next?: string | null;
    accounts: Record<string, { suffix: string; currency: string; count: number; at: string }>;
    rows: { id: string; account: string; currency: string; date: string; valueDate: string;
      operation: string; description: string; amount: string; agency: string }[];
  }>('/api/treasury/bcp/rows?' + new URLSearchParams({ sourceId, cursor })),
  getMalichimpStats: (signal?: AbortSignal) =>
    request<import('@mali-one/shared').MalichimpStatsDto>('/api/malichimp/stats', { signal }),

  getEmailDeliveryQuota: (signal?: AbortSignal) =>
    request<import('@mali-one/shared').EmailDeliveryQuotaDto>('/api/email-delivery/quota', { signal }),

  listEmailSenders: (scope?: import('@mali-one/shared').EmailSenderScope) => {
    const query = scope ? `?scope=${encodeURIComponent(scope)}` : '';
    return request<import('@mali-one/shared').EmailSenderDto[]>(
      `/api/email-delivery/senders${query}`,
    );
  },

  createEmailSender: (
    email: string,
    scope: import('@mali-one/shared').EmailSenderScope = 'shared',
  ) =>
    request<import('@mali-one/shared').EmailSenderDto>('/api/email-delivery/senders', {
      method: 'POST',
      body: JSON.stringify({ email, scope }),
    }),

  updateEmailSender: (id: string, email: string) =>
    request<import('@mali-one/shared').EmailSenderDto>(
      `/api/email-delivery/senders/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify({ email }) },
    ),

  deleteEmailSender: (id: string) =>
    request<{ ok: true }>(`/api/email-delivery/senders/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  listNewsletterCampaignRegistry: () =>
    request<
      Array<{
        id: string;
        name: string;
        status: string;
        audienceArea: string;
        fromEmail: string | null;
        subjectSnapshot: string;
        totalRecipients: number;
        sentCount: number;
        openCount: number;
        clickCount: number;
        errorCount: number;
        scheduledAt: string | null;
        createdAt: string;
        updatedAt: string;
        newsletter: {
          id: string;
          title: string;
          scope: string;
          slug: string;
        };
        createdBy: { name: string; email: string } | null;
      }>
    >('/api/newsletters/campaigns'),

  listMalichimpSenders: (signal?: AbortSignal) =>
    request<import('@mali-one/shared').EmailSenderDto[]>('/api/malichimp/senders', { signal }),

  createMalichimpSender: (email: string) =>
    request<import('@mali-one/shared').EmailSenderDto>('/api/malichimp/senders', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  updateMalichimpSender: (id: string, email: string) =>
    request<import('@mali-one/shared').EmailSenderDto>(
      `/api/malichimp/senders/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify({ email }) },
    ),

  deleteMalichimpSender: (id: string) =>
    request<{ ok: true }>(`/api/malichimp/senders/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  listMalichimpTags: (signal?: AbortSignal) =>
    request<import('@mali-one/shared').MalichimpTagDto[]>('/api/malichimp/tags', { signal }),

  listMalichimpGroups: (signal?: AbortSignal) =>
    request<import('@mali-one/shared').MalichimpGroupDto[]>('/api/malichimp/groups', { signal }),

  listMalichimpContacts: (filters: {
    q?: string;
    status?: import('@mali-one/shared').MalichimpContactStatus;
    groupOptionId?: string;
    tagId?: string;
    page?: number;
    pageSize?: number;
  } = {}, signal?: AbortSignal) => {
    const params = new URLSearchParams();
    if (filters.q) params.set('q', filters.q);
    if (filters.status) params.set('status', filters.status);
    if (filters.groupOptionId) params.set('groupOptionId', filters.groupOptionId);
    if (filters.tagId) params.set('tagId', filters.tagId);
    if (filters.page) params.set('page', String(filters.page));
    if (filters.pageSize) params.set('pageSize', String(filters.pageSize));
    return request<{
      items: import('@mali-one/shared').MalichimpContactDto[];
      total: number;
      page: number;
      pageSize: number;
      pages: number;
    }>(`/api/malichimp/contacts?${params}`, { signal });
  },

  previewMalichimpImport: (file: File) => {
    const body = new FormData();
    body.append('file', file);
    return request<import('@mali-one/shared').MalichimpImportPreviewDto>(
      '/api/malichimp/imports/preview',
      { method: 'POST', body },
    );
  },

  applyMalichimpImport: (previewId: string) =>
    request<import('@mali-one/shared').MalichimpImportJobDto>(
      `/api/malichimp/imports/${encodeURIComponent(previewId)}/apply`,
      { method: 'POST', body: '{}' },
    ),

  getMalichimpImportJob: (jobId: string) =>
    request<import('@mali-one/shared').MalichimpImportJobDto>(
      `/api/malichimp/imports/jobs/${encodeURIComponent(jobId)}`,
    ),

  previewMalichimpXlsxImport: (
    file: File,
    groupOptionIds: string[],
    consentConfirmed: boolean,
  ) => {
    const body = new FormData();
    body.append('file', file);
    body.append('groupOptionIds', JSON.stringify(groupOptionIds));
    body.append('consentConfirmed', consentConfirmed ? 'true' : 'false');
    return request<import('@mali-one/shared').MalichimpXlsxImportPreviewDto>(
      '/api/malichimp/imports/xlsx/preview',
      { method: 'POST', body },
    );
  },

  applyMalichimpXlsxImport: (previewId: string) =>
    request<import('@mali-one/shared').MalichimpXlsxImportResultDto>(
      `/api/malichimp/imports/xlsx/${encodeURIComponent(previewId)}/apply`,
      { method: 'POST', body: '{}' },
    ),

  listMalichimpNewsletters: (signal?: AbortSignal) =>
    request<import('@mali-one/shared').NewsletterDto[]>(
      '/api/malichimp/newsletters/catalog',
      { signal },
    ),

  listMalichimpContent: () =>
    request<
      Array<{
        id: string;
        title: string;
        subject: string;
        brand: import('@mali-one/shared').NewsletterBrand | null;
        updatedAt: string;
        contentRevision: string;
        usedInCampaigns: number;
        editable: boolean;
      }>
    >('/api/malichimp/content'),

  getMalichimpContent: (id: string) =>
    request<
      import('@mali-one/shared').NewsletterDto & {
        contentRevisionToken: string;
        editable: boolean;
        workingForCampaign?: { id: string; name: string; status: string } | null;
      }
    >(`/api/malichimp/content/${encodeURIComponent(id)}`),

  createMalichimpContent: (body: {
    title: string;
    subject: string;
    htmlBody: string;
    designJson?: string | null;
    brand?: import('@mali-one/shared').NewsletterBrand | null;
  }) =>
    request<import('@mali-one/shared').NewsletterDto>(
      '/api/malichimp/content',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  updateMalichimpContent: (
    id: string,
    body: {
      title?: string;
      subject?: string;
      htmlBody?: string;
      designJson?: string | null;
      brand?: import('@mali-one/shared').NewsletterBrand | null;
      contentRevision: string;
    },
  ) =>
    request<
      import('@mali-one/shared').NewsletterDto & {
        contentRevisionToken: string;
        editable: boolean;
      }
    >(`/api/malichimp/content/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  duplicateMalichimpContent: (id: string) =>
    request<import('@mali-one/shared').NewsletterDto>(
      `/api/malichimp/content/${encodeURIComponent(id)}/duplicate`,
      { method: 'POST', body: '{}' },
    ),

  deleteMalichimpContent: (id: string) =>
    request<{ ok: boolean }>(
      `/api/malichimp/content/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),

  listMalichimpCampaigns: (signal?: AbortSignal) =>
    request<import('@mali-one/shared').MalichimpCampaignDto[]>(
      '/api/malichimp/campaigns',
      { signal },
    ),

  getMalichimpCampaignSetup: (signal?: AbortSignal) =>
    request<{
      groups: import('@mali-one/shared').MalichimpGroupDto[];
      tags: import('@mali-one/shared').MalichimpTagDto[];
      senders: import('@mali-one/shared').EmailSenderDto[];
      delivery: import('@mali-one/shared').MalichimpStatsDto['delivery'];
    }>('/api/malichimp/campaigns/setup', { signal }),

  getMalichimpCampaign: (id: string) =>
    request<import('@mali-one/shared').MalichimpCampaignDetailDto>(
      `/api/malichimp/campaigns/${encodeURIComponent(id)}`,
    ),

  getMalichimpCampaignStats: (
    id: string,
    days = 30,
    scope: import('@mali-one/shared').MalichimpSendScope = 'production',
  ) => {
    const query = new URLSearchParams({
      days: String(days),
      scope,
    });
    return request<import('@mali-one/shared').MalichimpCampaignStatsDto>(
      `/api/malichimp/campaigns/${encodeURIComponent(id)}/stats?${query}`,
    );
  },

  listMalichimpCampaignSends: (
    id: string,
    params: {
      event?: import('@mali-one/shared').MalichimpCampaignSendEvent;
      scope?: import('@mali-one/shared').MalichimpSendScope;
      q?: string;
      page?: number;
      pageSize?: number;
    } = {},
  ) => {
    const query = new URLSearchParams();
    if (params.event) query.set('event', params.event);
    if (params.scope) query.set('scope', params.scope);
    if (params.q) query.set('q', params.q);
    if (params.page) query.set('page', String(params.page));
    if (params.pageSize) query.set('pageSize', String(params.pageSize));
    const suffix = query.toString() ? `?${query}` : '';
    return request<import('@mali-one/shared').MalichimpCampaignSendsPageDto>(
      `/api/malichimp/campaigns/${encodeURIComponent(id)}/sends${suffix}`,
    );
  },

  listMalichimpTestRecipients: (q?: string) => {
    const query = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
    return request<import('@mali-one/shared').MalichimpTestRecipientDto[]>(
      `/api/malichimp/test-recipients${query}`,
    );
  },

  sendMalichimpTestCampaign: (
    body: import('@mali-one/shared').SendMalichimpTestDto,
  ) =>
    request<import('@mali-one/shared').SendMalichimpTestResultDto>(
      '/api/malichimp/campaigns/test-send',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  exportMalichimpCampaigns: async (campaignIds?: string[]) => {
    const res = await fetch(`${API_BASE}/api/malichimp/campaigns/export`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ campaignIds: campaignIds?.length ? campaignIds : undefined }),
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ message: res.statusText }));
      const message = error.message;
      const text = Array.isArray(message)
        ? message.join(', ')
        : typeof message === 'string'
          ? message
          : res.statusText;
      throw new Error(text || 'No se pudo exportar');
    }
    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') ?? '';
    const match = disposition.match(/filename="([^"]+)"/);
    const filename = match?.[1] ?? 'malichimp-campanas.xlsx';
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  },

  updateMalichimpContact: (
    id: string,
    body: import('@mali-one/shared').UpdateMalichimpContactDto,
  ) =>
    request<import('@mali-one/shared').MalichimpContactDto>(
      `/api/malichimp/contacts/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  duplicateMalichimpCampaign: (id: string) =>
    request<import('@mali-one/shared').MalichimpCampaignDetailDto>(
      `/api/malichimp/campaigns/${encodeURIComponent(id)}/duplicate`,
      { method: 'POST', body: '{}' },
    ),

  deleteMalichimpCampaign: (id: string) =>
    request<{ ok: boolean }>(
      `/api/malichimp/campaigns/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),

  previewMalichimpAudience: (
    body: import('@mali-one/shared').MalichimpAudiencePreviewRequestDto,
  ) => request<import('@mali-one/shared').MalichimpAudiencePreviewDto>(
    '/api/malichimp/campaigns/preview',
    { method: 'POST', body: JSON.stringify(body) },
  ),

  reviewMalichimpAudience: (body: import('@mali-one/shared').MalichimpAudienceFilterDto) =>
    request<import('@mali-one/shared').MalichimpAudienceReviewDto>(
      '/api/malichimp/campaigns/review',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  saveMalichimpDraft: (body: import('@mali-one/shared').SaveMalichimpDraftDto, id?: string | null) =>
    request<import('@mali-one/shared').MalichimpCampaignDetailDto>(
      id ? `/api/malichimp/campaigns/${encodeURIComponent(id)}/draft` : '/api/malichimp/campaigns/drafts',
      { method: id ? 'PATCH' : 'POST', body: JSON.stringify(body) },
    ),

  cancelMalichimpCampaign: (id: string) =>
    request<{ ok: true }>(`/api/malichimp/campaigns/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),

  resolveMalichimpEmails: (
    emails: string[],
  ) => request<import('@mali-one/shared').MalichimpResolveEmailsDto>(
    '/api/malichimp/campaigns/resolve-emails',
    { method: 'POST', body: JSON.stringify({ emails }) },
  ),

  createMalichimpCampaign: (
    body: import('@mali-one/shared').CreateMalichimpCampaignDto,
  ) => request<{ id: string; status: string; totalRecipients: number; scheduledAt: string | null }>(
    '/api/malichimp/campaigns',
    { method: 'POST', body: JSON.stringify(body) },
  ),

  sendMalichimpDraftCampaign: (
    id: string,
    body: import('@mali-one/shared').CreateMalichimpCampaignDto,
  ) => request<{ id: string; status: string; totalRecipients: number; scheduledAt: string | null }>(
    `/api/malichimp/campaigns/${encodeURIComponent(id)}/send`,
    { method: 'POST', body: JSON.stringify(body) },
  ),
    niubizStatus: () => request<import('@mali-one/shared').NiubizSyncStatusDto>('/api/treasury/niubiz/status'),
    syncNiubiz: (range: { from?: string; to?: string }) => request<{ runId: string }>('/api/treasury/niubiz/sync', { method: 'POST', body: JSON.stringify(range) }),
  niubizPayCashStatus: () => request<import('@mali-one/shared').NiubizPayCashSyncStatusDto>('/api/treasury/niubiz/paycash/status'),
  syncNiubizPayCash: () => request<{ runId: string }>('/api/treasury/niubiz/paycash/sync', { method: 'POST', body: '{}' }),
  niubizPayCashPayments: (params: URLSearchParams) => request<import('@mali-one/shared').NiubizPayCashPaymentsDto>(`/api/treasury/niubiz/paycash/payments?${params}`),
  exportNiubizPayCashPayments: (params: URLSearchParams) =>
    downloadTreasuryXlsx(`/api/treasury/niubiz/paycash/payments/export?${params}`, 'niubiz-pagoefectivo.xlsx'),
  treasuryPayments: (params: URLSearchParams) => request<import('@mali-one/shared').TreasuryPaymentsDto>(`/api/treasury/payments?${params}`),
  exportTreasuryPayments: (params: URLSearchParams) =>
    downloadTreasuryXlsx(`/api/treasury/payments/export?${params}`, 'niubiz-ventas.xlsx'),
  mercadoPagoStatus: (sourceId: string) => request<import('@mali-one/shared').MercadoPagoSyncStatusDto>(`/api/treasury/mercadopago/${encodeURIComponent(sourceId)}/status`),
  syncMercadoPago: (sourceId: string, range: { from?: string; to?: string }) => request<{ runId: string }>(`/api/treasury/mercadopago/${encodeURIComponent(sourceId)}/sync`, { method: 'POST', body: JSON.stringify(range) }),
  mercadoPagoPayments: (sourceId: string, params: URLSearchParams) => request<import('@mali-one/shared').MercadoPagoPaymentsDto>(`/api/treasury/mercadopago/${encodeURIComponent(sourceId)}/payments?${params}`),
  exportMercadoPagoPayments: (sourceId: string, params: URLSearchParams) =>
    downloadTreasuryXlsx(
      `/api/treasury/mercadopago/${encodeURIComponent(sourceId)}/payments/export?${params}`,
      'mercadopago.xlsx',
    ),
  treasuryOverview: () => request<import('@mali-one/shared').TreasuryOverviewDto>('/api/treasury'),
  saveTreasurySource: (body: import('@mali-one/shared').TreasurySourceInput, id?: string) =>
    request<{ id: string }>(`/api/treasury/sources${id ? `/${encodeURIComponent(id)}` : ''}`, {
      method: id ? 'PUT' : 'POST', body: JSON.stringify(body),
    }),
  saveTreasuryTarget: (sourceId: string, body: import('@mali-one/shared').TreasuryTargetInput, id?: string) =>
    request<{ id: string }>(`/api/treasury/sources/${encodeURIComponent(sourceId)}/targets${id ? `/${encodeURIComponent(id)}` : ''}`, {
      method: id ? 'PUT' : 'POST', body: JSON.stringify(body),
    }),
  checkCrmEducationProspectia: (subjects: Array<{ key: string; phone?: string | null; username?: string | null; whatsapp_user_id?: string | null }>) =>
    request<{ enabled: boolean; matches: Record<string, ProspectiaMatch> }>(
      '/api/crm-educacion/prospectia/check',
      { method: 'POST', body: JSON.stringify({ subjects }) },
    ),
  startCrmEducationProspectiaIngest: (body?: { mode?: 'incremental' | 'backfill'; maxPages?: number }) =>
    request<{ started: boolean; reason?: string }>(
      '/api/crm-educacion/prospectia/ingest',
      { method: 'POST', body: JSON.stringify(body ?? {}) },
    ),
  getCrmEducationProspectiaIngest: () =>
    request<{
      enabled: boolean;
      running: boolean;
      lastPolledAt: string | null;
      lastPage: number;
      lastRunStatus: string;
      lastRunAt: string | null;
      lastError: string | null;
      processedTotal: number;
      lastRunCreated: number;
      lastRunUpdated: number;
      lastRunSkipped: number;
    }>('/api/crm-educacion/prospectia/ingest'),
  importCrmEducationProspectia: (body: {
    phone?: string;
    username?: string;
    whatsapp_user_id?: string;
    category?: 'ca' | 'ep' | 'general';
    name?: string;
    last_name?: string;
    email?: string;
  }) =>
    request<{
      ok: boolean;
      match: string;
      opportunity: {
        id: string;
        channel: string;
        external_id: string;
        contacts: { name: string | null; last_name: string | null; phone: string | null; email: string | null };
        assigned_user_label: string | null;
      } | null;
    }>('/api/crm-educacion/prospectia/import', {
      method: 'POST', body: JSON.stringify(body),
    }),
  listCrmEducationOpportunities: (params: {
    categoria?: EducationCategoryScope; channel?: string; q?: string;
    view?: 'recent' | 'solo_contacto' | 'open' | 'closed' | 'unassigned' | 'all';
    page?: number; limit?: number;
  }) => {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== '') qs.set(key, String(value));
    }
    return request<{
      items: Array<{
        id: string;
        channel: string;
        external_id: string;
        source_label: string | null;
        from_meta?: boolean;
        prospectia_inbox?: string | null;
        has_prospectia_chat?: boolean;
        linked_wa?: boolean;
        category: string;
        stage_slug: string;
        first_seen_at: string;
        classification: string;
        assigned_user_label: string | null;
        prospectia_status: string | null;
        interest_course: string | null;
        lead_score: number | null;
        came_with_inbound: boolean;
        wa_cycle_id: number | null;
        contacts: {
          name: string | null; last_name: string | null;
          phone: string | null; email: string | null;
        };
      }>;
      total: number; page: number; limit: number; pages: number;
    }>(`/api/crm-educacion/opportunities?${qs}`);
  },
  listCrmEducationContacts: (params: {
    categoria?: EducationCategoryScope; q?: string; segment?: string;
    attr_key?: string; attr_value?: string; page?: number; limit?: number;
  }, signal?: AbortSignal) => {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== '') qs.set(key, String(value));
    }
    return request<{ items: EducationContact[]; total: number; page: number; limit: number; pages: number }>(
      `/api/crm-educacion/contacts?${qs}`,
      { signal },
    );
  },
  patchCrmEducationContact: (
    id: number,
    body: { area: EducationArea; name?: string; last_name?: string;
      email?: string | null; dni?: string | null; opt_in_email?: boolean;
      segment_slugs?: string[];
      attributes?: Record<string, string> },
  ) => request<EducationContact>(`/api/crm-educacion/contacts/${id}`, {
    method: 'PATCH', body: JSON.stringify(body),
  }),
  getCrmEducationCatalogs: (signal?: AbortSignal) =>
    request<EducationCatalog>('/api/crm-educacion/catalogs', { signal }),
  listCrmEducationLeads: (params: {
    categoria?: EducationCategoryScope; channel?: string; q?: string;
    view?: 'recent' | 'new_number' | 'duplicate' | 'reassignable' | 'conflict' | 'in_progress' | 'all';
    unassigned?: boolean;
    page?: number; limit?: number;
  }, signal?: AbortSignal) => {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== '') qs.set(key, String(value));
    }
    return request<{ items: EducationLead[]; counts: EducationLeadCounts;
      total: number; page: number; limit: number; pages: number }>(
      `/api/crm-educacion/leads?${qs}`,
      { signal },
    );
  },
  listCrmEducationCycles: (params: {
    categoria?: EducationCategoryScope; channel?: string; q?: string;
    view?: EducationCycleView; page?: number; limit?: number;
  }, signal?: AbortSignal) => {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== '') qs.set(key, String(value));
    }
    return request<{ items: EducationCycle[]; counts: EducationCycleCounts;
      total: number; page: number; limit: number; pages: number }>(
      `/api/crm-educacion/cycles?${qs}`,
      { signal },
    );
  },
  getCrmEducationSla: (params: {
    categoria?: EducationCategoryScope; from?: string; to?: string;
  }, signal?: AbortSignal) => {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== '') qs.set(key, String(value));
    }
    return request<EducationSlaReport>(`/api/crm-educacion/sla?${qs}`, { signal });
  },
  getCrmEducationManagementCatalogs: (signal?: AbortSignal) =>
    request<EducationManagementCatalog>('/api/crm-educacion/management-catalogs', {
      signal,
    }),
  patchCrmEducationManagement: (id: number, body: {
    area: EducationArea; assigned_user_id?: number | null; lead_status_id?: number | null;
    lead_id?: number;
    promise_at?: string | null;
    lost_reason?: string | null;
  }) => request(`/api/crm-educacion/contacts/${id}/management`, {
    method: 'PATCH', body: JSON.stringify(body),
  }),
  lookupCrmEducationPayment: (code: string, provider?: string) => {
    const qs = new URLSearchParams({ code });
    if (provider && provider !== 'all') qs.set('provider', provider);
    return request<{ hits: Array<{
      provider: string; providerPaymentId: string; transactionCode: string;
      amount: number; currency: string; status: string;
      settlementKind?: 'positive' | 'authorized' | 'in_progress' | 'negative' | 'unknown';
      customerName: string | null; customerEmail: string | null; transactedAt: string | null;
    }> }>(`/api/crm-educacion/payments/lookup?${qs}`);
  },
  /** Pago reportado sobre un ciclo de mali-whatsapp: queda en Pago reportado hasta que Caja valide. */
  associateCrmEducationPayment: (body: {
    waCycleId: number; waContactId?: number; transactionCode?: string;
    amountAgreed: number; withoutTreasuryMethod?: CrmEducationPaymentMethod; note?: string; itemLabel?: string;
  }) => request<CrmEducationReportedPayment>('/api/crm-educacion/payments/associate', {
    method: 'POST', body: JSON.stringify(body),
  }),
  listCrmEducationPaymentDataIssues: () => request<CrmEducationPaymentIssue[]>('/api/crm-educacion/payments/data-issues'),
  resolveCrmEducationUnclearPayment: (id: string, body: { paid: boolean; note?: string }) =>
    request<{ opportunity_id: string; reopened: boolean }>(`/api/crm-educacion/opportunities/${encodeURIComponent(id)}/unclear-payment`, {
      method: 'POST', body: JSON.stringify(body),
    }),
  listCrmEducationPendingPayments: (status: 'pending' | 'confirmed' | 'observed' | 'all', filters: {
    page: number; limit: number; q: string; from: string; to: string;
  }) => request<{ items: CrmEducationPendingPayment[]; issues: CrmEducationPaymentIssue[]; counts: Record<typeof status, number>; page: number; total: number }>(
    `/api/crm-educacion/payments/pending?${new URLSearchParams({ status, ...filters, page: String(filters.page), limit: String(filters.limit) })}`,
  ),
  confirmCrmEducationPayment: (body: {
    sale_id: string; report_id?: string;
    provider: CrmEducationPendingPayment['candidates'][number]['provider'] | 'sin_operacion';
    provider_payment_id?: string; amount_applied: number;
    receipt_number: string; paid_at?: string;
    item: { catalog_ref: string; version?: string; modality?: string; schedule?: string; sede?: string };
    extra_items?: Array<{ catalog_ref: string; version?: string | null; modality?: string | null; schedule?: string | null; sede?: string | null }>;
  }) => request<{ closed_as_venta_exitosa: boolean; payment_status: string }>('/api/crm-educacion/payments/confirm-caja', {
    method: 'POST', body: JSON.stringify(body),
  }),
  getCrmEducationSaleOptions: () => request<CrmEducationSaleOptions>('/api/crm-educacion/sale-options'),
  getCrmEducationSaleOffers: (sedeId: string) =>
    request<EducacionSigeOfertas>(`/api/crm-educacion/sale-offers?${new URLSearchParams({ sede_id: sedeId })}`),
  patchCrmEducationPerson: (id: string, body: {
    phone?: string;
    name?: string; last_name?: string; email?: string; document_id?: string;
    birth_date?: string | null; district?: string | null; department?: string | null;
    document_type?: DocumentType; gender?: Gender; address?: string | null;
  }) => request<CrmEducationSalePerson>(`/api/crm-educacion/persons/${encodeURIComponent(id)}`, {
    method: 'PATCH', body: JSON.stringify(body),
  }),
  getCrmEducationFamily: (personId: string) =>
    request<CrmEducationFamily>(`/api/crm-educacion/persons/${encodeURIComponent(personId)}/family`),
  searchCrmEducationPersons: (q: string) =>
    request<CrmEducationFamilyMember[]>(`/api/crm-educacion/persons/search?${new URLSearchParams({ q })}`),
  saveFamilyRole: (contact: string, member: string, role: string) =>
    request('/api/crm-educacion/persons/' + encodeURIComponent(contact) + '/family/' + encodeURIComponent(member) + '/role',
      { method: 'PUT', body: JSON.stringify({ role }) }),
  additionalFamilyCycle: (contact: string, body: {
    category: string; member_id?: string; beneficiary?: { name: string; last_name: string; document_id: string };
    interest_course?: string; interest_sede?: string;
  }) => request<{ opportunity: { id: string } }>('/api/crm-educacion/persons/' + encodeURIComponent(contact) + '/additional-cycle',
    { method: 'POST', body: JSON.stringify(body) }),
  reportFamilyPayment: (contact: string, body: {
    code: string; total: number;
    shares: Array<{
      cycleId: string; participantId: string; amount: number; price_total?: number;
      item?: { catalog_ref: string; schedule?: string; sede?: string; modality?: string; version?: string };
      lines?: Array<{ offer_id: string }>;
    }>;
    without_treasury_method?: CrmEducationPaymentMethod; proof_image?: string;
    receipt_type?: ReceiptType; invoice_ruc?: string; invoice_name?: string; caja_note?: string;
  }) => request('/api/crm-educacion/persons/' + encodeURIComponent(contact) + '/family/payment',
    { method: 'POST', body: JSON.stringify(body) }),
  listCrmEducationDuplicates: (pair?: { person_id: string; other_id: string }) =>
    request<CrmEducationDuplicate[]>(`/api/crm-educacion/duplicates${pair ? `?${new URLSearchParams(pair)}` : ''}`),
  mergeCrmEducationPersons: (keepId: string, body: {
    person_id: string; close_cycle_ids: string[]; advisors: Array<{ category: string; email: string }>;
  }) => request<{ person_id: string }>(`/api/crm-educacion/persons/${encodeURIComponent(keepId)}/merge`, {
    method: 'POST', body: JSON.stringify(body),
  }),
  distinctCrmEducationPersons: (personId: string, otherPersonId: string) =>
    request<{ ok: true }>(`/api/crm-educacion/persons/${encodeURIComponent(personId)}/distinct`, {
      method: 'POST', body: JSON.stringify({ person_id: otherPersonId }),
    }),
  joinCrmEducationFamily: (personId: string, otherPersonId: string) =>
    request<{ family_id: string }>(`/api/crm-educacion/persons/${encodeURIComponent(personId)}/family/join`, {
      method: 'POST', body: JSON.stringify({ person_id: otherPersonId }),
    }),
  leaveCrmEducationFamily: (personId: string) =>
    request<{ ok: true }>(`/api/crm-educacion/persons/${encodeURIComponent(personId)}/family/leave`, { method: 'POST', body: '{}' }),
  setCrmEducationParticipant: (opportunityId: string, body: {
    same_as_contact?: boolean; person_id?: string; person?: {
      name: string; last_name?: string; document_id?: string; document_type?: DocumentType; gender?: Gender;
      /** Usar la ficha que ya tiene ese documento (tras el aviso document_exists). */
      use_existing?: boolean;
    };
  }) => request<{ participant_id: string }>(`/api/crm-educacion/opportunities/${encodeURIComponent(opportunityId)}/participant`, {
    method: 'PUT', body: JSON.stringify(body),
  }),
  reverseCrmEducationPayment: (applicationId: string, reason: string) =>
    request(`/api/crm-educacion/payments/applications/${encodeURIComponent(applicationId)}/reverse`, {
      method: 'POST', body: JSON.stringify({ reason }),
    }),
  observeCrmEducationPayment: (body: { opportunity_id: string; report_id?: string; note: string }) =>
    request<{ observed: boolean }>('/api/crm-educacion/payments/observe', {
      method: 'POST', body: JSON.stringify(body),
    }),
  getCrmEducationCommercialStages: () =>
    request<{
      source: string; mirror_while_wa_writes: boolean;
      stages: Array<{ slug: string; label: string; terminal: boolean; description: string; opens_sale_flow?: boolean }>;
      next_action_note: string;
      note?: string;
    }>('/api/crm-educacion/commercial-stages'),
  patchCrmEducationOpportunity: (id: string, body: {
    stage_slug?: string; note?: string; advisor_email?: string | null;
    interest_course?: string | null; interest_sede?: string | null; close?: boolean; observation?: string;
    /** Fecha opcional de la observación: ese día el ciclo aparece en Pendientes. */
    observation_at?: string;
    /** Coordinación cierra la alerta de posible duplicado. */
    reviewed?: boolean;
  }) => request(`/api/crm-educacion/opportunities/${encodeURIComponent(id)}`, {
    method: 'PATCH', body: JSON.stringify(body),
  }),
  listCrmEducationQueue: (params?: {
    categoria?: string; page?: number; limit?: number;
    view?: 'unassigned' | 'all_open' | 'all_cycles' | 'closed' | 'overdue' | 'to_reassign' | 'my_pending' | 'my_cycles' | 'portfolio';
    contactId?: string; waContactId?: number;
    bucket?: 'pending' | 'active' | 'closed';
    stage?: string; course?: string; sede?: string;
    sort?: 'last_contact' | 'created'; order?: 'asc' | 'desc';
    /** Rango de último contacto (ISO). */
    from?: string; to?: string;
    advisor?: string; query?: string;
    task?: 'registered' | 'review' | 'overdue';
    cycleState?: 'open' | 'closed';
    system?: 'one' | 'wa';
    origin?: 'whatsapp' | 'prospectia' | 'web' | 'meta' | 'tiktok' | 'anura' | 'manual';
    interaction?: 'whatsapp' | 'prospectia' | 'anura' | 'manual' | 'none';
    source?: string; medium?: string; campaign?: string;
    /** Un ciclo por id (enlace «Abrir ficha en ONE»). */
    ciclo?: string;
    /** Solo el total (tarjetas KPI); sin filas. */
    totalsOnly?: boolean;
    /** Una fila y un total por cliente, no por ciclo. */
    byClient?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params?.byClient) qs.set('by_client', '1');
    if (params?.categoria) qs.set('categoria', params.categoria);
    if (params?.ciclo) qs.set('ciclo', params.ciclo);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.view) qs.set('view', params.view);
    if (params?.advisor) qs.set('advisor', params.advisor);
    if (params?.query) qs.set('q', params.query);
    if (params?.contactId) qs.set('contact_id', params.contactId);
    if (params?.waContactId) qs.set('wa_contact_id', String(params.waContactId));
    if (params?.task) qs.set('task', params.task);
    if (params?.cycleState) qs.set('cycle_state', params.cycleState);
    if (params?.system) qs.set('system', params.system);
    if (params?.origin) qs.set('origin', params.origin);
    if (params?.interaction) qs.set('interaction', params.interaction);
    if (params?.totalsOnly) qs.set('totals_only', '1');
    for (const key of ['bucket', 'stage', 'course', 'sede', 'sort', 'order', 'from', 'to', 'source', 'medium', 'campaign'] as const) {
      if (params?.[key]) qs.set(key, params[key]!);
    }
    return request<{
      items: Array<{
        id: string; wa_contact_id?: number | null; can_open: boolean; stage_slug: string; category: string; channel: string;
        origin: 'one' | 'wa'; wa_cycle_id: number | null;
        source_label: string | null; interest_course: string | null;
        interest_sede: string | null; advisor_email?: string | null;
        next_action_type: string | null; next_action_at: string | null; next_action_owner_email?: string | null;
        closed_at: string | null; close_reason: string | null; requires_review_for_action: boolean;
        payment_incomplete?: boolean; payment_review_pending?: boolean; total_attempts?: number;
        created_at: string;
        /** Último mensaje o gestión de cualquiera de los dos lados. */
        last_contact_at?: string | null;
        /** Desde cuándo lo tiene el asesor actual (cuenta los 3 días de «Para reasignar»). */
        assigned_at?: string | null;
        /** El chat de mali-whatsapp tiene mensajes sin leer. */
        unread?: boolean;
        requires_review?: boolean;
        /** El asesor debe confirmar si el cliente pagó (pestaña Pendientes). */
        payment_unclear?: boolean;
        captacion?: CrmCaptacion | null;
        person: {
          id: string; name: string | null; last_name: string | null;
          phone: string | null; email: string | null;
        };
        contact_beneficiaries?: Array<{ id: string; name: string | null; last_name: string | null }>;
        /** Ciclos del cliente (abiertos y cerrados). */
        contact_cycles?: number;
        contact_open_cycles?: number;
        beneficiary: { id: string; name: string | null; last_name: string | null } | null;
      }>;
      total: number; page: number; limit: number; can_assign: boolean;
      whatsapp_status: 'ok' | 'stale' | 'unavailable' | 'excluded';
    }>(`/api/crm-educacion/queue?${qs}`);
  },
  getCrmEducationQueueFilterOptions: () =>
    request<{ courses: string[]; sedes: string[]; campaigns?: string[] }>('/api/crm-educacion/queue/filter-options'),
  getCrmCaptacionReport: (params: { from: string; to: string; category?: string }) => request<CrmCaptacionReport>(
    `/api/crm-educacion/captacion/report?${new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1])))}`),
  getCrmCaptacionCatalog: () => request<{
    sources: Array<{ slug: string; label: string; active: boolean }>;
    mediums: Array<{ slug: string; label: string }>;
    systems: Array<{ slug: string; label: string }>;
  }>('/api/crm-educacion/captacion/catalog'),
  lookupCrmEducationLead: (phone: string) => request<{
    person: { id: string; name: string | null; last_name: string | null; phone: string | null } | null;
    cycles: Array<{ id: string; can_touch: boolean; course: string | null; sede: string | null; category: string; stage_slug: string; advisor_email: string | null }>;
  }>(`/api/crm-educacion/leads/lookup?${new URLSearchParams({ phone })}`),
  addCrmEducationLead: (body: {
    phone: string; name?: string; last_name?: string; email?: string; category: 'ca' | 'ep' | 'general';
    course?: string; sede?: string; channel: 'llamada' | 'manual' | 'whatsapp_corporativo' | 'presencial' | 'correo';
    source?: string;
  }) => request<{ action: 'touch' | 'new_cycle' | 'new_lead'; opportunity_id: string; advisor_email?: string | null }>('/api/crm-educacion/leads/add', {
    method: 'POST', body: JSON.stringify(body),
  }),
  importCrmEducationLeads: (rows: Array<Record<string, string | undefined>>) =>
    request<{ created: number; skipped_existing: number; invalid: Array<{ row: number; reason: string }> }>(
      '/api/crm-educacion/leads/import', { method: 'POST', body: JSON.stringify({ rows }) },
    ),
  listCrmEducationAdvisors: () =>
    request<Array<{ email: string; name: string; cycles: number; programs: string[]; all_programs: boolean; can_receive?: boolean }>>('/api/crm-educacion/queue/advisors'),
  getCrmEducationCycleDetail: (id: string) =>
    request<{
      conversation_url?: string | null;
      whatsapp_url?: string | null; prospectia_url?: string | null; prospectia_last_at?: string | null;
      whatsapp_history_unavailable?: boolean;
      whatsapp_chats?: Array<{ id: number; date: string; count: number; url: string | null; line_phone?: string | null; line_program?: string | null }>;
      other_programs?: Array<{ id: string; category: string; interest_course: string | null; stage_slug: string; advisor_email: string | null }>;
      captacion?: CrmCaptacion | null;
      arrivals?: Array<{ id: string; date: string; source: string | null; medium: string | null; campaign: string | null; detail: string | null; system: string | null; external_id: string }>;
      conversations?: Array<{ id: string; channel: string; system: string; external_id: string; date: string }>;
      stage_history?: Array<{ id: string; date: string; previous: string; next: string; actor: string; actor_name?: string | null; system?: string; note: string | null }>;
      id: string;
      wa_cycle_id: number | null;
      category: string;
      stage_slug: string; closed_at: string | null; close_reason: string | null;
      channel?: string;
      observation?: { text: string; actor: string | null; date: string; remind_at?: string | null } | null;
      advisor_email: string | null; next_action_owner_email: string | null;
      next_action_type: string | null; next_action_at: string | null;
      person: CrmEducationSalePerson;
      beneficiary: CrmEducationSalePerson | null;
      payment_incomplete?: boolean;
      /** Pago o venta sin reporte: el asesor dice si el cliente pagó. */
      payment_unclear?: { amount: number | null; code: string | null } | null;
      missing_fields?: string[];
      interest_course: string | null; interest_sede: string | null;
      /** Última interacción (nuestro lado o del lead); si no hay, created_at. */
      last_interaction_at?: string | null;
      /** Quién movió la última interacción: team → Asesor, lead → Lead, caja → Caja. */
      inactivity_side?: 'team' | 'lead' | 'caja' | string | null;
      /** Días desde last_interaction_at (o created_at). */
      inactive_days?: number | null;
      /** Umbral de cierre por Inactividad: 30 CA/otros, 60 EP. */
      inactivity_threshold_days?: number;
      /** Racha de toques sin respuesta (máx. touch_limit → Sin respuesta). */
      touch_count?: number;
      touch_limit?: number;
      total_call_attempts?: number;
      total_message_attempts?: number;
      sale: {
        payment_status: string; balance: number; status?: string; amount_agreed?: number;
        amount_applied?: number; reported_txn_code?: string | null;
        observed_reports?: Array<{ id: string; amount: number; code: string | null; method: CrmEducationPaymentMethod | null;
          note: string | null; item: { catalogRef: string; schedule: string | null; sede: string | null; modality: string | null; version: string | null } | null;
          items?: Array<{ catalogRef: string; schedule: string | null; sede: string | null }> }>;
        pending_reports?: Array<{
          id: string; amount: number; reported_txn_code: string | null;
          reported_method: string | null; reported_at: string;
        }>;
      } | null;
      requires_review?: boolean;
      attempts: Array<{ id: string; kind: string; platform: string; created_at: string }>;
      activities: Array<{ id: string; channel: string; direction?: string | null; result: string; system: string | null; occurred_at: string; notes: string | null }>;
      captures?: Array<{ id: string; created_at: string; source: string; platform?: string }>;
      ownership: Array<{ to_email: string | null; source: string; created_at: string }>;
    }>(`/api/crm-educacion/cycles/${encodeURIComponent(id)}/detail`),
  listCrmEducationOwnerReview: () =>
    request<Array<{
      id: string; cycle: number; name: string; program: string; stage: string;
      one: string; other: string; assigned: string | null; assignedWa: string | null;
      claim: string | null; claimant: string | null; reply: string | null; sender: string | null;
      touch: { at: string; by: string | null; channel: string } | null;
      participants: string[]; payment: boolean; alert: boolean; linked: boolean;
      reason: string; eligible: string[]; automatic: boolean;
      affected: Array<{ id: string; cycle: number | null; owner: string | null; stage: string }>;
      version: string; last_activity: string;
      /** Datos del contacto, el alumno y el curso, para el buscador. */
      search: string;
      conversations: CrmEducationFamily['members'][number]['conversations'];
    }>>('/api/crm-educacion/owner-review'),
  resolveCrmEducationOwnerReview: (id: string, body: {
    advisor_email: string; version: string; reason: string;
  }) => request<{ id: string; cycle: number; advisor_email: string; direction: string; queued: boolean }>(
    `/api/crm-educacion/owner-review/${encodeURIComponent(id)}`,
    { method: 'POST', body: JSON.stringify(body) },
  ),
  listCrmEducationEligibleAdvisors: (id: string) =>
    request<string[]>(`/api/crm-educacion/opportunities/${encodeURIComponent(id)}/eligible-advisors`),
  assignCrmEducationOpportunity: (id: string, body: {
    advisor_email: string; reason?: string;
  }) => request(`/api/crm-educacion/opportunities/${encodeURIComponent(id)}/assign`, {
    method: 'POST', body: JSON.stringify(body),
  }),
  firstContactCrmEducationOpportunity: (id: string, body: {
    outcome: 'no_exchange' | 'conversation';
    channel?: 'call' | 'whatsapp' | 'other' | 'whatsapp_corporativo' | 'presencial' | 'correo';
    notes?: string;
  }) => request(`/api/crm-educacion/opportunities/${encodeURIComponent(id)}/first-contact`, {
    method: 'POST', body: JSON.stringify(body),
  }),
  paymentProof: (id: string) => request<{ image: string }>(`/api/crm-educacion/payments/${id}/proof`),
  reportCrmEducationPayment: (id: string, body: {
    correctedFromId?: string; participantId?: string;
    /** Carrito: varios horarios de SIGE de una misma sede. */
    lines?: Array<{ offer_id: string }>;
    item?: { catalog_ref: string; schedule?: string; sede?: string; modality?: string; version?: string };
    transaction_code?: string;
    /** Importe de este pago. */
    amount_agreed: number;
    /** Precio total acordado, si paga en partes. */
    price_total?: number;
    without_treasury_method?: CrmEducationPaymentMethod;
    note?: string;
    item_label?: string;
    /** Comprobante opcional en base64 (jpeg/png/webp). */
    proof_image?: string;
    offer_id?: string;
    receipt_type?: ReceiptType; invoice_ruc?: string; invoice_name?: string;
    caja_note?: string;
  }) => request<CrmEducationReportedPayment>(`/api/crm-educacion/opportunities/${encodeURIComponent(id)}/report-payment`, {
    method: 'POST', body: JSON.stringify(body),
  }),
  listCrmEducationAdvisorPending: () =>
    request<{
      items: Array<{
        id: string; stage_slug: string; advisor_email: string | null;
        next_action_type: string | null; next_action_at: string | null;
        is_owner: boolean;
        person: { name: string | null; last_name: string | null; phone: string | null };
      }>;
    }>('/api/crm-educacion/advisor/pending'),
  createCrmEducationOpportunity: (body: {
    channel: 'manual' | 'widget' | 'anura';
    category: 'ca' | 'ep' | 'general';
    name?: string; last_name?: string; phone?: string; email?: string;
    interest_course?: string; advisor_email?: string; source_label?: string;
  }) => request('/api/crm-educacion/opportunities', {
    method: 'POST', body: JSON.stringify(body),
  }),
  listCrmEducationActivities: (waCycleId?: number, opportunityId?: string) => {
    const qs = new URLSearchParams();
    if (waCycleId) qs.set('waCycleId', String(waCycleId));
    if (opportunityId) qs.set('opportunityId', opportunityId);
    return request<Array<{
      id: string; channel: string; direction: string; occurredAt: string;
      result: string; notes: string | null; actorEmail: string | null;
    }>>(`/api/crm-educacion/activities?${qs}`);
  },
  createCrmEducationActivity: (body: {
    waCycleId?: number; opportunityId?: string; waContactId?: number;
    channel: string; direction?: string;
    occurredAt: string; result: string; notes?: string;
  }) => request('/api/crm-educacion/activities', {
    method: 'POST', body: JSON.stringify(body),
  }),
  getAnuraContractSpike: () => request<{
    status: string; expected_fields: string[]; mapping: Record<string, string>; note: string;
    runtime?: {
      enabled: boolean; running: boolean; apiBase: string;
      tokenExpiresAt?: string | null; tokenDaysLeft?: number | null; tokenWarning?: string | null;
    };
  }>('/api/crm-educacion/activities/anura-contract'),
  listAnuraActivitiesRecent: (opts?: { page?: number; pageSize?: number; q?: string }) => {
    const page = opts?.page ?? 1;
    const pageSize = opts?.pageSize ?? 25;
    const qs = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
      ...(opts?.q ? { q: opts.q } : {}),
    });
    return request<{
      items: Array<{
        id: string; channel: string; direction: string; result: string; occurredAt: string;
        notes: string | null; payload?: unknown; waCycleId: number | null;
        externalRef: string | null; externalSystem: string | null;
        contactName?: string | null; phone?: string | null; agentName?: string | null;
        agentRaw?: string | null; extension?: string | null;
        durationSeconds?: number | null; talkSeconds?: number | null; summary?: string;
        originLabel?: string | null; originNumber?: string | null;
        destinationLabel?: string | null; destinationNumber?: string | null;
        disposition?: string | null;
        advisorId?: number | null; advisorMatched?: boolean;
      }>;
      total: number;
      page: number;
      pageSize: number;
      pages: number;
    }>(`/api/crm-educacion/activities/anura/recent?${qs}`);
  },
  importAnuraActivities: (body?: { hours?: number; limit?: number }) =>
    request<{
      started: boolean; reason?: string; hours?: number; cdrs?: number;
      created?: number; skipped?: number; unmatched?: number;
      items?: Array<{ externalRef: string; waCycleId: number; result: string }>;
    }>('/api/crm-educacion/activities/anura/import', {
      method: 'POST', body: JSON.stringify(body ?? { hours: 24, limit: 40 }),
    }),
  distributeCrmEducation: (params: { categoria: EducationCategoryScope; channel?: string; q?: string; modo?: 'carga' | 'equitativo' }) =>
    request<{ assigned: number; by_area: Array<{ area: string; assigned: number }>; conflicts: number }>(
      '/api/crm-educacion/distribute', { method: 'POST', body: JSON.stringify(params) }),
  getCrmEducationMe: () =>
    request<{ access: CrmEducationAccess; role: string | null; can_manage_team: boolean }>('/api/crm-educacion/me'),
  listCrmEducationTeam: () =>
    request<{ stale: boolean; members: CrmEducationMember[] }>('/api/crm-educacion/team'),
  updateCrmEducationMember: (email: string, change: { role?: string; team?: 'ca' | 'ep' }) =>
    request<Omit<CrmEducationMember, 'shifts'>>(`/api/crm-educacion/team/${encodeURIComponent(email)}`, {
      method: 'PATCH', body: JSON.stringify(change),
    }),
  getCrmEducationAvailability: () =>
    request<{
      day_keys: string[];
      advisors: Array<{ email: string; days: Record<string, boolean> }>;
    }>('/api/crm-educacion/availability'),
  setCrmEducationAvailability: (entries: Array<{ advisor_email: string; day_key: string; available: boolean }>) =>
    request<{ updated: number }>('/api/crm-educacion/availability', {
      method: 'PUT', body: JSON.stringify({ entries }),
    }),
  reviewCrmEducationLead: (id: number, body: { area: EducationArea;
    action: 'open_new' | 'keep_existing' | 'dismiss' }) =>
    request(`/api/crm-educacion/leads/${id}/review`, {
      method: 'PATCH', body: JSON.stringify(body),
    }),
  createCrmEducationManualLead: (body: {
    source_key: 'manual_call' | 'manual_historical' | 'manual_organic';
    categoria: 'ca' | 'ep';
    name: string;
    last_name?: string;
    phone?: string;
    email?: string;
    dni?: string;
    curso?: string;
  }) => request<{
    contact_id: number;
    origin_id: number;
    cycle_id: number | null;
    created: true;
  }>('/api/crm-educacion/leads/manual', {
    method: 'POST', body: JSON.stringify(body),
  }),
  getMe: () => request<AuthUser>('/api/auth/me'),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  googleLoginUrl: () => '/api/auth/google',
  /** Solo responde en local (LOCAL_DEV_AUTH=1); fuera de local da 404. */
  devLoginUsers: () => request<{ email: string; name: string }[]>('/api/auth/dev-users'),
  updateAccentTheme: (accentTheme: string) =>
    request<AuthUser>('/api/auth/me/accent-theme', {
      method: 'PUT',
      body: JSON.stringify({ accentTheme }),
    }),

  listWorkspaceUsers: (q?: string, pageToken?: string) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (pageToken) params.set('pageToken', pageToken);
    const qs = params.toString();
    return request<{ users: import('@mali-one/shared').GoogleWorkspaceUser[]; nextPageToken: string | null }>(
      `/api/admin/users${qs ? `?${qs}` : ''}`,
    );
  },

  createWorkspaceUser: (body: import('@mali-one/shared').CreateWorkspaceUserDto) =>
    request<import('@mali-one/shared').GoogleWorkspaceUser>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  generateWorkspacePassword: () =>
    request<{ password: string }>('/api/admin/users/generate-password'),

  getGoogleAdminHealth: () =>
    request<{ ok: boolean; error?: string }>('/api/health/google-admin'),

  updateWorkspaceUser: (
    email: string,
    body: import('@mali-one/shared').UpdateWorkspaceUserDto,
  ) =>
    request<import('@mali-one/shared').GoogleWorkspaceUser>(
      `/api/admin/users/${encodeURIComponent(email)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      },
    ),

  resetWorkspacePassword: (
    email: string,
    options: import('@mali-one/shared').ResetWorkspacePasswordDto = {},
  ) =>
    request<import('@mali-one/shared').ResetWorkspacePasswordResult>(
      `/api/admin/users/${encodeURIComponent(email)}/reset-password`,
      {
        method: 'POST',
        body: JSON.stringify(options),
      },
    ),

  signOutWorkspaceUser: (email: string) =>
    request<{ ok: boolean }>(
      `/api/admin/users/${encodeURIComponent(email)}/sign-out`,
      { method: 'POST' },
    ),

  suspendWorkspaceUser: (email: string) =>
    request(`/api/admin/users/${encodeURIComponent(email)}`, {
      method: 'DELETE',
    }),

  listAppUsers: () => request<AppUserDto[]>('/api/admin/app-users'),

  listAdminAuditLogs: (cursor?: string) => {
    const params = new URLSearchParams();
    if (cursor) params.set('cursor', cursor);
    const qs = params.toString();
    return request<{
      logs: import('@mali-one/shared').AdminAuditLogDto[];
      nextCursor: string | null;
    }>(`/api/admin/audit-logs${qs ? `?${qs}` : ''}`);
  },

  updateAppUserModules: (id: string, modules: AppModule[]) =>
    request<AppUserDto>(`/api/admin/app-users/${id}/modules`, {
      method: 'PATCH',
      body: JSON.stringify({ modules }),
    }),

  shortenUrl: (url: string, customSlug?: string, tags?: string[]) =>
    request<import('@mali-one/shared').ShortLinkDto>('/api/links/shorten', {
      method: 'POST',
      body: JSON.stringify({ url, customSlug, tags }),
    }),

  createWhatsappLink: (
    phone: string,
    text?: string,
    customSlug?: string,
    tags?: string[],
    catalog?: {
      catalogCursoId?: string | null;
      catalogProgramaId?: string | null;
      catalogSedeId?: string | null;
      leadSourceSlug?: string | null;
      leadCampaign?: string | null;
    },
  ) =>
    request<import('@mali-one/shared').ShortLinkDto>('/api/links/whatsapp', {
      method: 'POST',
      body: JSON.stringify({ phone, text, customSlug, tags, ...catalog }),
    }),

  whatsappCatalogOptions: () =>
    request<{
      cursos: Array<{ id: string; nombre: string }>;
      programas: Array<{ id: string; nombre: string }>;
      sedes: Array<{ id: string; nombre: string }>;
      fuentes: Array<{ id: string; nombre: string }>;
    }>('/api/links/whatsapp-catalog-options'),

  listEducacionCatalogAreas: () => request<EducacionAreaDto[]>('/api/educacion-catalog/areas'),
  createEducacionCatalogArea: (body: EducacionAreaInput) =>
    request<EducacionAreaDto>('/api/educacion-catalog/areas', { method: 'POST', body: JSON.stringify(body) }),
  updateEducacionCatalogArea: (id: string, body: EducacionAreaInput) =>
    request<EducacionAreaDto>(`/api/educacion-catalog/areas/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteEducacionCatalogArea: (id: string) =>
    request(`/api/educacion-catalog/areas/${id}`, { method: 'DELETE' }),
  listEducacionCatalogCursos: () => request<EducacionOfertaDto[]>('/api/educacion-catalog/cursos'),
  createEducacionCatalogCurso: (body: EducacionOfertaInput) =>
    request<EducacionOfertaDto>('/api/educacion-catalog/cursos', { method: 'POST', body: JSON.stringify(body) }),
  updateEducacionCatalogCurso: (id: string, body: EducacionOfertaInput) =>
    request<EducacionOfertaDto>(`/api/educacion-catalog/cursos/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteEducacionCatalogCurso: (id: string) =>
    request(`/api/educacion-catalog/cursos/${id}`, { method: 'DELETE' }),
  setEducacionCatalogCrm: (kind: 'cursos' | 'programas', id: string, crmDisponible: boolean) =>
    request<{ id: string; crmDisponible: boolean }>(`/api/educacion-catalog/${kind}/${id}/crm`, {
      method: 'PATCH', body: JSON.stringify({ crmDisponible }),
    }),
  listEducacionCatalogOfertasSige: (params: { sedeId?: string; periodo?: string } = {}) =>
    request<EducacionSigeOfertas>(`/api/educacion-catalog/ofertas?${new URLSearchParams(
      Object.entries(params).filter(([, value]) => value) as [string, string][],
    )}`),
  syncEducacionCatalogOfertasSige: () =>
    request<{ total?: number; created?: number; updated?: number; closed?: number; skipped?: boolean; reason?: string }>(
      '/api/educacion-catalog/ofertas/sync', { method: 'POST' }),
  listEducacionCatalogProgramas: () => request<EducacionOfertaDto[]>('/api/educacion-catalog/programas'),
  createEducacionCatalogPrograma: (body: EducacionOfertaInput) =>
    request<EducacionOfertaDto>('/api/educacion-catalog/programas', { method: 'POST', body: JSON.stringify(body) }),
  updateEducacionCatalogPrograma: (id: string, body: EducacionOfertaInput) =>
    request<EducacionOfertaDto>(`/api/educacion-catalog/programas/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteEducacionCatalogPrograma: (id: string) =>
    request(`/api/educacion-catalog/programas/${id}`, { method: 'DELETE' }),
  listEducacionCatalogDistritos: () =>
    request<EducacionDistritoDto[]>('/api/educacion-catalog/distritos'),
  createEducacionCatalogDistrito: (body: { nombre: string; brochureUrl?: string | null; sortOrder?: number }) =>
    request<EducacionDistritoDto>('/api/educacion-catalog/distritos', { method: 'POST', body: JSON.stringify(body) }),
  updateEducacionCatalogDistrito: (id: string, body: { nombre: string; brochureUrl?: string | null; sortOrder?: number }) =>
    request<EducacionDistritoDto>(`/api/educacion-catalog/distritos/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteEducacionCatalogDistrito: (id: string) =>
    request(`/api/educacion-catalog/distritos/${id}`, { method: 'DELETE' }),
  listEducacionCatalogSedes: () => request<EducacionCatalogSedeDto[]>('/api/educacion-catalog/sedes'),
  createEducacionCatalogSede: (body: EducacionSedeInput) =>
    request<EducacionCatalogSedeDto>('/api/educacion-catalog/sedes', { method: 'POST', body: JSON.stringify(body) }),
  updateEducacionCatalogSede: (id: string, body: EducacionSedeInput) =>
    request<EducacionCatalogSedeDto>(`/api/educacion-catalog/sedes/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteEducacionCatalogSede: (id: string) =>
    request(`/api/educacion-catalog/sedes/${id}`, { method: 'DELETE' }),
  listEducacionLeadStatuses: () =>
    request<EducationLeadStatusDefinition[]>('/api/educacion-catalog/estados-lead'),
  createEducacionLeadStatus: (body: {
    area: EducationAreaAlias | string; slug: string; label: string; sort_order?: number;
    is_default?: boolean; is_terminal?: boolean;
  }) => request<EducationLeadStatusDefinition>('/api/educacion-catalog/estados-lead', {
    method: 'POST', body: JSON.stringify(body),
  }),
  updateEducacionLeadStatus: (id: number, body: {
    area: EducationAreaAlias | string; label?: string; sort_order?: number;
    is_default?: boolean; is_terminal?: boolean; active?: boolean;
  }) => request<EducationLeadStatusDefinition>(`/api/educacion-catalog/estados-lead/${id}`, {
    method: 'PATCH', body: JSON.stringify(body),
  }),

  uploadFile: (file: File, customSlug?: string, tags?: string[]) => {
    const form = new FormData();
    form.append('file', file);
    if (customSlug) form.append('customSlug', customSlug);
    if (tags?.length) form.append('tags', tags.join(','));
    return request<import('@mali-one/shared').ShortLinkDto>('/api/links/upload', {
      method: 'POST',
      body: form,
    });
  },

  bulkShorten: (
    items: Array<{ url: string; customSlug?: string; tags?: string[] }>,
  ) =>
    request<import('@mali-one/shared').BulkLinksResultDto>(
      '/api/links/bulk/shorten',
      {
        method: 'POST',
        body: JSON.stringify({ items }),
      },
    ),

  bulkWhatsapp: (
    items: Array<{
      phone: string;
      text?: string;
      customSlug?: string;
      tags?: string[];
    }>,
  ) =>
    request<import('@mali-one/shared').BulkLinksResultDto>(
      '/api/links/bulk/whatsapp',
      {
        method: 'POST',
        body: JSON.stringify({ items }),
      },
    ),

  bulkUpload: (files: File[]) => {
    const form = new FormData();
    for (const file of files) {
      form.append('files', file);
    }
    return request<import('@mali-one/shared').BulkLinksResultDto>(
      '/api/links/bulk/upload',
      {
        method: 'POST',
        body: form,
      },
    );
  },

  listLinks: (options: {
    page?: number;
    pageSize?: number;
    search?: string;
    tag?: string;
    type?: string;
    createdFrom?: string;
    createdTo?: string;
    includeArchived?: boolean;
  } = {}) => {
    const params = new URLSearchParams();
    if (options.page) params.set('page', String(options.page));
    if (options.pageSize) params.set('pageSize', String(options.pageSize));
    if (options.search) params.set('search', options.search);
    if (options.tag) params.set('tag', options.tag);
    if (options.type && options.type !== 'all') params.set('type', options.type);
    if (options.createdFrom) params.set('createdFrom', options.createdFrom);
    if (options.createdTo) params.set('createdTo', options.createdTo);
    if (options.includeArchived) params.set('includeArchived', '1');
    const qs = params.toString();
    return request<import('@mali-one/shared').ShortLinksPageDto>(
      `/api/links${qs ? `?${qs}` : ''}`,
    );
  },

  updateLink: (id: string, body: import('@mali-one/shared').UpdateShortLinkDto) =>
    request<import('@mali-one/shared').ShortLinkDto>(`/api/links/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  setLinkArchived: (id: string, archived: boolean) =>
    request<import('@mali-one/shared').ShortLinkDto>(
      `/api/links/${id}/archive`,
      {
        method: 'PATCH',
        body: JSON.stringify({ archived }),
      },
    ),

  deleteLink: (id: string) =>
    request(`/api/links/${id}`, { method: 'DELETE' }),

  getQrDefaultStyle: () =>
    request<import('@mali-one/shared').QrStyleDto>(
      '/api/links/me/qr-default-style',
    ),

  saveQrDefaultStyle: (style: import('@mali-one/shared').QrStyleDto) =>
    request<import('@mali-one/shared').QrStyleDto>(
      '/api/links/me/qr-default-style',
      { method: 'PUT', body: JSON.stringify(style) },
    ),

  updateLinkQrStyle: (
    id: string,
    style: import('@mali-one/shared').QrStyleDto & {
      clearCustomLogo?: boolean;
    },
    logoFile?: File,
    saveAsDefault = false,
  ) => {
    const params = new URLSearchParams();
    if (saveAsDefault) params.set('saveAsDefault', 'true');
    const qs = params.toString();
    if (logoFile) {
      const form = new FormData();
      form.append('payload', JSON.stringify(style));
      form.append('logo', logoFile);
      return request<import('@mali-one/shared').ShortLinkDto>(
        `/api/links/${id}/qr-style${qs ? `?${qs}` : ''}`,
        { method: 'PATCH', body: form },
      );
    }
    return request<import('@mali-one/shared').ShortLinkDto>(
      `/api/links/${id}/qr-style${qs ? `?${qs}` : ''}`,
      { method: 'PATCH', body: JSON.stringify(style) },
    );
  },

  removeLinkQrLogo: (id: string) =>
    request<import('@mali-one/shared').ShortLinkDto>(
      `/api/links/${id}/qr-logo`,
      { method: 'DELETE' },
    ),

  getLinkStats: (id: string, days = 30) =>
    request<import('@mali-one/shared').LinkStatsDto>(
      `/api/links/${id}/stats?days=${days}`,
    ),

  qrUrl: (id: string, format: 'png' | 'svg' | 'eps' = 'png', width?: number) => {
    const params = new URLSearchParams({ format });
    if (width) params.set('width', String(width));
    return `/api/links/${id}/qr?${params.toString()}`;
  },

  downloadQrBulk: async (
    ids: string[],
    format: 'png' | 'svg' = 'png',
    width?: number,
  ) => {
    const res = await fetch(`${API_BASE}/api/links/qr/bulk`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids, format, width }),
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ message: res.statusText }));
      const message = error.message;
      const text = Array.isArray(message)
        ? message.join(', ')
        : typeof message === 'string'
          ? message
          : res.statusText;
      throw new Error(text || 'Error al descargar QR');
    }
    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') ?? '';
    const match = disposition.match(/filename="([^"]+)"/);
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = match?.[1] ?? `qrs-${format}-${stamp}.zip`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  async fetchQrPreview(
    data: string,
    style: import('@mali-one/shared').QrStyleDto,
    options?: {
      linkId?: string;
      logoFile?: File;
      clearCustomLogo?: boolean;
      signal?: AbortSignal;
      width?: number;
    },
  ): Promise<Blob> {
    const form = new FormData();
    form.append(
      'payload',
      JSON.stringify({
        data,
        style: {
          ...style,
          ...(options?.clearCustomLogo ? { clearCustomLogo: true } : {}),
        },
        linkId: options?.linkId,
      }),
    );
    if (options?.logoFile) {
      form.append('logo', options.logoFile);
    }
    const params = new URLSearchParams();
    if (options?.width) params.set('width', String(options.width));
    const qs = params.toString();
    const res = await fetch(
      `${API_BASE}/api/links/qr-preview${qs ? `?${qs}` : ''}`,
      {
        method: 'POST',
        body: form,
        credentials: 'include',
        signal: options?.signal,
      },
    );
    if (!res.ok) {
      const error = await res.json().catch(() => ({ message: res.statusText }));
      const message = error.message;
      const text = Array.isArray(message)
        ? message.join(', ')
        : typeof message === 'string'
          ? message
          : res.statusText;
      throw new Error(text || 'Error al generar vista previa');
    }
    return res.blob();
  },

  async fetchLinkQrObjectUrl(id: string): Promise<string> {
    const blob = await api.fetchLinkQrBlob(id);
    return URL.createObjectURL(blob);
  },

  async fetchLinkQrBlob(
    id: string,
    options?: { width?: number; signal?: AbortSignal },
  ): Promise<Blob> {
    const params = new URLSearchParams({ format: 'png' });
    if (options?.width) params.set('width', String(options.width));
    const res = await fetch(`${API_BASE}/api/links/${id}/qr?${params}`, {
      credentials: 'include',
      signal: options?.signal,
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ message: res.statusText }));
      throw new Error(
        typeof error.message === 'string' ? error.message : 'No se pudo generar el QR',
      );
    }
    return res.blob();
  },

  listS3Buckets: () =>
    request<import('@mali-one/shared').S3BucketInfo[]>('/api/s3-manager/buckets'),

  listS3Objects: (
    bucket: string,
    prefix?: string,
    continuationToken?: string,
  ) => {
    const params = new URLSearchParams();
    if (prefix) params.set('prefix', prefix);
    if (continuationToken) params.set('continuationToken', continuationToken);
    const qs = params.toString();
    return request<import('@mali-one/shared').S3ListObjectsResult>(
      `/api/s3-manager/buckets/${encodeURIComponent(bucket)}/objects${qs ? `?${qs}` : ''}`,
    );
  },

  getS3DownloadUrl: (bucket: string, key: string) =>
    request<{ url: string; expiresIn: number }>(
      `/api/s3-manager/buckets/${encodeURIComponent(bucket)}/download?key=${encodeURIComponent(key)}`,
    ),

  getS3PublicUrl: (bucket: string, key: string) =>
    request<import('@mali-one/shared').S3PublicUrlResult>(
      `/api/s3-manager/buckets/${encodeURIComponent(bucket)}/public-url?key=${encodeURIComponent(key)}`,
    ),

  deleteS3Object: (bucket: string, key: string) =>
    request<{ ok: boolean }>(
      `/api/s3-manager/buckets/${encodeURIComponent(bucket)}/objects?key=${encodeURIComponent(key)}`,
      { method: 'DELETE' },
    ),

  getEducacionWidgetAdmin: () =>
    request<import('@mali-one/shared').EducacionAdminStateDto>(
      '/api/widgets/educacion/admin',
    ),

  updateEducacionWidgetSettings: (
    body: Partial<import('@mali-one/shared').EducacionWidgetSettingsDto>,
  ) =>
    request('/api/widgets/educacion/settings', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  createEducacionSede: (body: Record<string, unknown>) =>
    request('/api/widgets/educacion/sedes', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateEducacionSede: (id: string, body: Record<string, unknown>) =>
    request(`/api/widgets/educacion/sedes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteEducacionSede: (id: string) =>
    request(`/api/widgets/educacion/sedes/${id}`, { method: 'DELETE' }),

  createEducacionSelectorSede: (body: Record<string, unknown>) =>
    request('/api/widgets/educacion/selector/sedes', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateEducacionSelectorSede: (id: string, body: Record<string, unknown>) =>
    request(`/api/widgets/educacion/selector/sedes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteEducacionSelectorSede: (id: string) =>
    request(`/api/widgets/educacion/selector/sedes/${id}`, { method: 'DELETE' }),

  updateEducacionPopup: (
    body: Partial<import('@mali-one/shared').EducacionPopupSettingsDto>,
  ) =>
    request('/api/widgets/educacion/popup', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  updateMuseoPopup: (
    body: Partial<import('@mali-one/shared').MuseoPopupSettingsDto>,
  ) =>
    request('/api/widgets/museo/popup', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  createEducacionAliado: (body: Record<string, unknown>) =>
    request('/api/widgets/educacion/aliados', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  importEducacionAliados: (items: Record<string, unknown>[], replace = true) =>
    request<{ upserted: number; total: number }>(
      '/api/widgets/educacion/aliados/import',
      {
        method: 'POST',
        body: JSON.stringify({ items, replace }),
      },
    ),

  updateEducacionAliado: (id: string, body: Record<string, unknown>) =>
    request(`/api/widgets/educacion/aliados/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteEducacionAliado: (id: string) =>
    request(`/api/widgets/educacion/aliados/${id}`, { method: 'DELETE' }),

  listBibliotecaCarouselAdmin: () =>
    request<import('@mali-one/shared').BibliotecaCarouselItemDto[]>(
      '/api/widgets/biblioteca/carousel/admin',
    ),

  getBibliotecaCarouselSettings: () =>
    request<import('@mali-one/shared').BibliotecaCarouselSettingsDto>(
      '/api/widgets/biblioteca/carousel/settings',
    ),

  updateBibliotecaCarouselSettings: (body: {
    headerTitle: string;
    headerColor: string;
  }) =>
    request<import('@mali-one/shared').BibliotecaCarouselSettingsDto>(
      '/api/widgets/biblioteca/carousel/settings',
      { method: 'PUT', body: JSON.stringify(body) },
    ),

  createBibliotecaCarouselItem: (body: Record<string, unknown>) =>
    request('/api/widgets/biblioteca/carousel', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateBibliotecaCarouselItem: (id: string, body: Record<string, unknown>) =>
    request(`/api/widgets/biblioteca/carousel/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteBibliotecaCarouselItem: (id: string) =>
    request(`/api/widgets/biblioteca/carousel/${id}`, { method: 'DELETE' }),

  getPamSettings: () =>
    request<{ id: string; benefits: string[]; notes: string[] }>(
      '/api/pam/settings',
    ),

  getPamPlans: () =>
    request<import('@mali-one/shared').PamPlanDto[]>('/api/pam/plans'),

  updatePamSettings: (body: { benefits: string[]; notes: string[] }) =>
    request('/api/pam/settings', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  updatePamPlan: (id: string, body: Record<string, unknown>) =>
    request(`/api/pam/plans/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  listPamRegistrations: () =>
    request<import('@mali-one/shared').PamRegistrationDto[]>(
      '/api/pam/registrations',
    ),

  updatePamRegistration: (
    id: string,
    body: import('@mali-one/shared').UpdatePamRegistrationDto,
  ) =>
    request<import('@mali-one/shared').PamRegistrationDto>(
      `/api/pam/registrations/${id}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  resendPamWelcome: (id: string) =>
    request<import('@mali-one/shared').PamRegistrationDto>(
      `/api/pam/registrations/${id}/resend-welcome`,
      { method: 'POST' },
    ),

  resendPamWelcomeWhatsapp: (id: string) =>
    request<import('@mali-one/shared').PamRegistrationDto>(
      `/api/pam/registrations/${id}/resend-welcome-whatsapp`,
      { method: 'POST' },
    ),

  previewPamExpiryNotices: () =>
    request<{
      diasAntes: number;
      autoEnabled: boolean;
      windowFrom: string;
      windowTo: string;
      total: number;
      candidates: Array<{
        id: string;
        nombres: string;
        apellidos: string;
        correo: string;
        plan: string;
        frecuencia: string;
        mpStatus: string | null;
        expiryDate: string;
      }>;
    }>('/api/pam/expiry-notices/preview'),

  sendPamExpiryNotices: () =>
    request<{
      total: number;
      sent: number;
      errors: number;
      skipped: number;
    }>('/api/pam/expiry-notices/send', { method: 'POST' }),

  getMuseoPopup: () =>
    request<import('@mali-one/shared').MuseoPopupSettingsDto>(
      '/api/widgets/museo/popup',
    ),

  // --- Screen Cast ---

  listScreenCastPlaylists: () =>
    request<
      (import('@mali-one/shared').ScreenCastPlaylistDto & {
        _count?: { monitors: number; items: number };
      })[]
    >('/api/screen-cast/playlists'),

  getScreenCastPlaylist: (id: string) =>
    request<
      import('@mali-one/shared').ScreenCastPlaylistDto & {
        items: import('@mali-one/shared').ScreenCastPlaylistItemDto[];
        _count?: { monitors: number };
      }
    >(`/api/screen-cast/playlists/${id}`),

  createScreenCastPlaylist: (body: {
    name: string;
    activo?: boolean;
    crossfade?: boolean;
    kenBurns?: boolean;
  }) =>
    request<import('@mali-one/shared').ScreenCastPlaylistDto>(
      '/api/screen-cast/playlists',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  updateScreenCastPlaylist: (
    id: string,
    body: {
      name?: string;
      activo?: boolean;
      crossfade?: boolean;
      kenBurns?: boolean;
    },
  ) =>
    request<import('@mali-one/shared').ScreenCastPlaylistDto>(
      `/api/screen-cast/playlists/${id}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  deleteScreenCastPlaylist: (id: string) =>
    request<{ ok: boolean }>(`/api/screen-cast/playlists/${id}`, {
      method: 'DELETE',
    }),

  duplicateScreenCastPlaylist: (id: string) =>
    request<
      import('@mali-one/shared').ScreenCastPlaylistDto & {
        items?: import('@mali-one/shared').ScreenCastPlaylistItemDto[];
        _count?: { monitors: number; items: number };
      }
    >(`/api/screen-cast/playlists/${id}/duplicate`, { method: 'POST' }),

  createScreenCastPlaylistItem: (
    playlistId: string,
    body: {
      mediaUrl: string;
      mediaType: import('@mali-one/shared').ScreenCastMediaType;
      durationMs?: number;
      sortOrder?: number;
      activo?: boolean;
    },
  ) =>
    request<import('@mali-one/shared').ScreenCastPlaylistItemDto>(
      `/api/screen-cast/playlists/${playlistId}/items`,
      { method: 'POST', body: JSON.stringify(body) },
    ),

  reorderScreenCastPlaylistItems: (
    playlistId: string,
    orderedIds: string[],
  ) =>
    request<import('@mali-one/shared').ScreenCastPlaylistItemDto[]>(
      `/api/screen-cast/playlists/${playlistId}/items/reorder`,
      { method: 'POST', body: JSON.stringify({ orderedIds }) },
    ),

  duplicateScreenCastPlaylistItem: (id: string) =>
    request<import('@mali-one/shared').ScreenCastPlaylistItemDto>(
      `/api/screen-cast/items/${id}/duplicate`,
      { method: 'POST' },
    ),

  updateScreenCastPlaylistItem: (
    id: string,
    body: Partial<{
      mediaUrl: string;
      mediaType: import('@mali-one/shared').ScreenCastMediaType;
      durationMs: number;
      sortOrder: number;
      activo: boolean;
    }>,
  ) =>
    request<import('@mali-one/shared').ScreenCastPlaylistItemDto>(
      `/api/screen-cast/items/${id}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  deleteScreenCastPlaylistItem: (id: string) =>
    request<{ ok: boolean }>(`/api/screen-cast/items/${id}`, {
      method: 'DELETE',
    }),

  listScreenCastMonitors: () =>
    request<import('@mali-one/shared').ScreenCastMonitorDto[]>(
      '/api/screen-cast/monitors',
    ),

  getScreenCastMonitor: (id: string) =>
    request<import('@mali-one/shared').ScreenCastMonitorDto>(
      `/api/screen-cast/monitors/${id}`,
    ),

  createScreenCastMonitor: (body: {
    screenKey: string;
    name: string;
    location?: string;
    orientation?: import('@mali-one/shared').ScreenCastOrientation;
    playlistId?: string | null;
    photoUrl?: string | null;
  }) =>
    request<import('@mali-one/shared').ScreenCastMonitorDto>(
      '/api/screen-cast/monitors',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  updateScreenCastMonitor: (
    id: string,
    body: Partial<{
      screenKey: string;
      name: string;
      location: string | null;
      orientation: import('@mali-one/shared').ScreenCastOrientation;
      playlistId: string | null;
      photoUrl: string | null;
    }>,
  ) =>
    request<import('@mali-one/shared').ScreenCastMonitorDto>(
      `/api/screen-cast/monitors/${id}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  deleteScreenCastMonitor: (id: string) =>
    request<{ ok: boolean }>(`/api/screen-cast/monitors/${id}`, {
      method: 'DELETE',
    }),

  listScreenCastScheduleOverrides: (from: string, to: string) => {
    const params = new URLSearchParams({ from, to });
    return request<import('@mali-one/shared').ScreenCastScheduleOverrideDto[]>(
      `/api/screen-cast/schedule-overrides?${params.toString()}`,
    );
  },

  createScreenCastScheduleOverride: (body: {
    monitorId: string;
    playlistId: string;
    startsAt: string;
    endsAt: string;
  }) =>
    request<import('@mali-one/shared').ScreenCastScheduleOverrideDto>(
      '/api/screen-cast/schedule-overrides',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  updateScreenCastScheduleOverride: (
    id: string,
    body: Partial<{
      monitorId: string;
      playlistId: string;
      startsAt: string;
      endsAt: string;
    }>,
  ) =>
    request<import('@mali-one/shared').ScreenCastScheduleOverrideDto>(
      `/api/screen-cast/schedule-overrides/${id}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  deleteScreenCastScheduleOverride: (id: string) =>
    request<{ ok: boolean }>(`/api/screen-cast/schedule-overrides/${id}`, {
      method: 'DELETE',
    }),

  syncAllScreenCastMonitors: () =>
    request<{ ok: boolean; notified: number }>(
      '/api/screen-cast/monitors/sync',
      { method: 'POST' },
    ),

  syncScreenCastMonitor: (id: string) =>
    request<{ ok: boolean; notified: number; screenKey: string }>(
      `/api/screen-cast/monitors/${id}/sync`,
      { method: 'POST' },
    ),

  getScreenCastPublicConfig: (screenKey: string, signal?: AbortSignal) =>
    request<import('@mali-one/shared').ScreenCastPublicConfigDto>(
      `/api/screen-cast/screens/${encodeURIComponent(screenKey)}/config`,
      { signal, cache: 'no-store' },
    ),

  listScreenCastS3Buckets: () =>
    request<import('@mali-one/shared').S3BucketInfo[]>(
      '/api/screen-cast/s3/buckets',
    ),

  getScreenCastS3PickerConfig: () =>
    request<import('@mali-one/shared').S3ScreenCastPickerConfigDto>(
      '/api/screen-cast/s3/config',
    ),

  listScreenCastS3Objects: (
    bucket: string,
    prefix?: string,
    continuationToken?: string,
  ) => {
    const params = new URLSearchParams();
    if (prefix) params.set('prefix', prefix);
    if (continuationToken) params.set('continuationToken', continuationToken);
    const qs = params.toString();
    return request<import('@mali-one/shared').S3ListObjectsResult>(
      `/api/screen-cast/s3/buckets/${encodeURIComponent(bucket)}/objects${qs ? `?${qs}` : ''}`,
    );
  },

  getScreenCastS3PublicUrl: (bucket: string, key: string) =>
    request<import('@mali-one/shared').S3PublicUrlResult>(
      `/api/screen-cast/s3/buckets/${encodeURIComponent(bucket)}/public-url?key=${encodeURIComponent(key)}`,
    ),

  uploadScreenCastMedia: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<import('@mali-one/shared').ScreenCastUploadResultDto>(
      '/api/screen-cast/s3/upload',
      {
        method: 'POST',
        body: form,
      },
    );
  },

  getNewsletterAssetLimits: () => request<{ maxBytes: number }>('/api/newsletters/assets/limits'),

  uploadNewsletterAsset: (file: File, scope?: string) => {
    const form = new FormData();
    form.append('file', file);
    if (scope) form.append('scope', scope);
    // Allow time for the multipart transfer before the API starts its S3 deadline.
    const signal = AbortSignal.timeout(300_000);
    return request<import('@mali-one/shared').NewsletterAssetUploadResultDto>(
      '/api/newsletters/assets/upload',
      {
        method: 'POST',
        body: form,
        signal,
      },
    ).catch((error: unknown) => {
      if (signal.aborted) {
        throw new Error(
          'La subida tardó demasiado. Inténtalo de nuevo en unos segundos.',
        );
      }
      throw error;
    });
  },

  getBsaleOffices: () =>
    request<import('@mali-one/shared').BsaleOfficeDto[]>('/api/bsale/offices'),

  getBsaleKardex: (body: import('@mali-one/shared').BsaleKardexQueryDto) =>
    request<import('@mali-one/shared').BsaleKardexJobDto>(
      '/api/bsale/kardex',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  exportBsaleKardex: async (
    body: import('@mali-one/shared').BsaleKardexExportDto,
  ) => {
    const res = await fetch(`${API_BASE}/api/bsale/kardex/export`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ message: res.statusText }));
      const message = error.message;
      const text = Array.isArray(message)
        ? message.join(', ')
        : typeof message === 'string'
          ? message
          : res.statusText;
      throw new Error(text || 'Error al exportar');
    }
    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') ?? '';
    const match = disposition.match(/filename="([^"]+)"/);
    const filename =
      match?.[1] ??
      `kardex_bsale_${body.from}_${body.to}.${body.format === 'xlsx' ? 'xlsx' : 'csv'}`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  listNewsletters: (params?: { page?: number; pageSize?: number }) => {
    const q = new URLSearchParams();
    if (params?.page) q.set('page', String(params.page));
    if (params?.pageSize) q.set('pageSize', String(params.pageSize));
    const qs = q.toString();
    return request<import('@mali-one/shared').PaginatedNewslettersDto>(
      `/api/newsletters${qs ? `?${qs}` : ''}`,
    );
  },

  getNewsletter: (id: string) =>
    request<import('@mali-one/shared').NewsletterDto>(
      `/api/newsletters/${id}`,
    ),

  createNewsletter: (body: import('@mali-one/shared').CreateNewsletterDto) =>
    request<import('@mali-one/shared').NewsletterDto>('/api/newsletters', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateNewsletter: (
    id: string,
    body: import('@mali-one/shared').UpdateNewsletterDto,
  ) =>
    request<import('@mali-one/shared').NewsletterDto>(
      `/api/newsletters/${id}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  deleteNewsletter: (id: string) =>
    request<{ ok: boolean }>(`/api/newsletters/${id}`, {
      method: 'DELETE',
    }),

  duplicateNewsletter: (id: string) =>
    request<import('@mali-one/shared').NewsletterDto>(
      `/api/newsletters/${encodeURIComponent(id)}/duplicate`,
      { method: 'POST' },
    ),

  getInternalAudience: (activeDays = 30) =>
    request<import('@mali-one/shared').InternalAudienceDto>(
      `/api/internal-communications/audience?activeDays=${activeDays}`,
    ),

  previewInternalAudience: (body: {
    activeDays?: number;
    orgUnitPaths?: string[];
    excludeOrgUnitPaths?: string[];
  }) =>
    request<import('@mali-one/shared').InternalAudienceDto>(
      '/api/internal-communications/audience/preview',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  listInternalNewsletters: () =>
    request<import('@mali-one/shared').NewsletterDto[]>(
      '/api/internal-communications/newsletters',
    ),

  getInternalNewsletter: (id: string) =>
    request<import('@mali-one/shared').NewsletterDto>(
      `/api/internal-communications/newsletters/${encodeURIComponent(id)}`,
    ),

  createInternalNewsletterDraft: (
    body: import('@mali-one/shared').CreateInternalNewsletterDraftDto,
  ) =>
    request<import('@mali-one/shared').NewsletterDto>(
      '/api/internal-communications/newsletters/draft',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  listInternalContent: () =>
    request<
      Array<{
        id: string;
        title: string;
        subject: string;
        brand: import('@mali-one/shared').NewsletterBrand | null;
        status: import('@mali-one/shared').NewsletterStatus;
        updatedAt: string;
        contentRevision: string;
        usedInCampaigns: number;
        editable: boolean;
      }>
    >('/api/internal-communications/content'),

  getInternalContent: (id: string) =>
    request<
      import('@mali-one/shared').NewsletterDto & {
        contentRevisionToken: string;
        editable: boolean;
      }
    >(`/api/internal-communications/content/${encodeURIComponent(id)}`),

  createInternalContent: (body: {
    title: string;
    subject: string;
    htmlBody: string;
    designJson?: string | null;
    brand?: import('@mali-one/shared').NewsletterBrand | null;
  }) =>
    request<import('@mali-one/shared').NewsletterDto>(
      '/api/internal-communications/content',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  updateInternalContent: (
    id: string,
    body: {
      title?: string;
      subject?: string;
      htmlBody?: string;
      designJson?: string | null;
      brand?: import('@mali-one/shared').NewsletterBrand | null;
      contentRevision: string;
    },
  ) =>
    request<
      import('@mali-one/shared').NewsletterDto & {
        contentRevisionToken: string;
        editable: boolean;
      }
    >(`/api/internal-communications/content/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  duplicateInternalContent: (id: string) =>
    request<import('@mali-one/shared').NewsletterDto>(
      `/api/internal-communications/content/${encodeURIComponent(id)}/duplicate`,
      { method: 'POST', body: '{}' },
    ),

  deleteInternalContent: (id: string) =>
    request<{ ok: boolean }>(
      `/api/internal-communications/content/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),

  listInternalCampaigns: () =>
    request<import('@mali-one/shared').InternalCampaignDto[]>(
      '/api/internal-communications/campaigns',
    ),

  getInternalCampaign: (id: string) =>
    request<import('@mali-one/shared').InternalCampaignDetailDto>(
      `/api/internal-communications/campaigns/${encodeURIComponent(id)}`,
    ),

  getInternalCampaignStats: (id: string, days = 30) =>
    request<import('@mali-one/shared').MalichimpCampaignStatsDto>(
      `/api/internal-communications/campaigns/${encodeURIComponent(id)}/stats?days=${encodeURIComponent(String(days))}`,
    ),

  duplicateInternalCampaign: (id: string) =>
    request<import('@mali-one/shared').InternalCampaignDetailDto>(
      `/api/internal-communications/campaigns/${encodeURIComponent(id)}/duplicate`,
      { method: 'POST', body: '{}' },
    ),

  deleteInternalCampaign: (id: string) =>
    request<{ ok: boolean }>(
      `/api/internal-communications/campaigns/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),

  createInternalCampaign: (
    body: import('@mali-one/shared').CreateInternalCampaignDto,
  ) =>
    request<{ id: string; status: string; totalRecipients: number; scheduledAt: string | null }>(
      '/api/internal-communications/campaigns',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  sendInternalDraftCampaign: (
    id: string,
    body: import('@mali-one/shared').CreateInternalCampaignDto,
  ) =>
    request<{ id: string; status: string; totalRecipients: number; scheduledAt: string | null }>(
      `/api/internal-communications/campaigns/${encodeURIComponent(id)}/send`,
      { method: 'POST', body: JSON.stringify(body) },
    ),

  listLandings: () =>
    request<import('@mali-one/shared').LandingPageDto[]>('/api/landings'),

  getLanding: (id: string) =>
    request<import('@mali-one/shared').LandingPageDto>(`/api/landings/${id}`),

  createLanding: (body: import('@mali-one/shared').CreateLandingPageDto) =>
    request<import('@mali-one/shared').LandingPageDto>('/api/landings', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateLanding: (
    id: string,
    body: import('@mali-one/shared').UpdateLandingPageDto,
  ) =>
    request<import('@mali-one/shared').LandingPageDto>(`/api/landings/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  previewLanding: (body: import('@mali-one/shared').LandingPreviewDto) =>
    request<{ html: string }>('/api/landings/preview', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  publishLanding: (id: string) =>
    request<import('@mali-one/shared').LandingPageDto>(
      `/api/landings/${id}/publish`,
      { method: 'POST', body: '{}' },
    ),

  unpublishLanding: (id: string) =>
    request<import('@mali-one/shared').LandingPageDto>(
      `/api/landings/${id}/unpublish`,
      { method: 'POST', body: '{}' },
    ),

  deleteLanding: (id: string) =>
    request<{ ok: boolean }>(`/api/landings/${id}`, { method: 'DELETE' }),

  listCrmPamContacts: (params?: {
    q?: string;
    segment?: string;
    attr_key?: string;
    attr_value?: string;
    has_email?: boolean;
    page?: number;
    limit?: number;
  }, signal?: AbortSignal) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.segment) qs.set('segment', params.segment);
    if (params?.attr_key) qs.set('attr_key', params.attr_key);
    if (params?.attr_value !== undefined) {
      qs.set('attr_value', params.attr_value);
    }
    if (params?.has_email !== undefined) {
      qs.set('has_email', String(params.has_email));
    }
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    const q = qs.toString();
    return request<{
      area: string;
      total: number;
      page: number;
      limit: number;
      pages: number;
      items: Array<{
        contact_id: number;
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
      }>;
    }>(`/api/crm-pam/contacts${q ? `?${q}` : ''}`, { signal });
  },

  patchCrmPamContact: (
    id: number,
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
  ) =>
    request(`/api/crm-pam/contacts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  listCrmPamAttributeDefinitions: (signal?: AbortSignal) =>
    request<
      Array<{
        id: number;
        segment_slug: string | null;
        slug: string;
        label: string;
        field_type: string;
        sort_order: number;
        required: boolean;
        active: boolean;
      }>
    >('/api/crm-pam/attribute-definitions', { signal }),

  listCrmPamSegments: (signal?: AbortSignal) =>
    request<Array<{ slug: string; label: string; color_key?: string }>>(
      '/api/crm-pam/segments',
      { signal },
    ),

  createCrmPamAttributeDefinition: (body: {
    scope: 'area' | 'segment';
    segment_slug?: string;
    slug: string;
    label: string;
    field_type?: string;
    sort_order?: number;
    required?: boolean;
  }) =>
    request('/api/crm-pam/attribute-definitions', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateCrmPamAttributeDefinition: (
    id: number,
    body: {
      label: string;
      field_type?: string;
      sort_order?: number;
      required?: boolean;
      active?: boolean;
    },
  ) =>
    request(`/api/crm-pam/attribute-definitions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  listCrmPamPayments: (
    params?: { page?: number; limit?: number },
    signal?: AbortSignal,
  ) => {
    const qs = new URLSearchParams();
    if (params?.page != null) qs.set('page', String(params.page));
    if (params?.limit != null) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs}` : '';
    return request<import('@mali-one/shared').PaginatedPamPaymentsDto>(
      `/api/crm-pam/payments${suffix}`,
      { signal },
    );
  },

  getCrmPamPayment: (id: string, signal?: AbortSignal) =>
    request<import('@mali-one/shared').PamRegistrationDto>(
      `/api/crm-pam/payments/${encodeURIComponent(id)}`,
      { signal },
    ),

  listCrmPamPaymentMethods: (signal?: AbortSignal) =>
    request<import('@mali-one/shared').PamPaymentMethodDto[]>(
      '/api/crm-pam/payment-methods',
      { signal },
    ),

  createCrmPamPaymentMethod: (
    body: import('@mali-one/shared').CreatePamPaymentMethodDto,
  ) =>
    request<import('@mali-one/shared').PamPaymentMethodDto>(
      '/api/crm-pam/payment-methods',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  updateCrmPamPaymentMethod: (
    id: string,
    body: import('@mali-one/shared').UpdatePamPaymentMethodDto,
  ) =>
    request<import('@mali-one/shared').PamPaymentMethodDto>(
      `/api/crm-pam/payment-methods/${id}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  deleteCrmPamPaymentMethod: (id: string) =>
    request<{ ok: boolean }>(`/api/crm-pam/payment-methods/${id}`, {
      method: 'DELETE',
    }),

  createCrmPamPayment: (
    body: import('@mali-one/shared').CreatePamPaymentDto,
  ) =>
    request<import('@mali-one/shared').PamRegistrationDto>(
      '/api/crm-pam/payments',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  linkCrmPamPayment: (id: string) =>
    request<{ ok: boolean; paymentId: string; phone: string }>(
      `/api/crm-pam/payments/${id}/link-contact`,
      { method: 'POST' },
    ),

  linkCrmPamPaymentsByPhone: () =>
    request<{
      ok: boolean;
      linked: number;
      phones: number;
      errors: Array<{ paymentId: string; error: string }>;
    }>('/api/crm-pam/payments/link-by-phone', { method: 'POST' }),

  getTodoMeta: () =>
    request<import('@mali-one/shared').TodoMetaDto>('/api/todos/meta'),

  getPortfolioMeta: () =>
    request<import('@mali-one/shared').PortfolioMetaDto>('/api/portfolio/meta'),

  getPortfolioDashboard: (ownerId?: string) => {
    const qs = ownerId ? `?ownerId=${encodeURIComponent(ownerId)}` : '';
    return request<import('@mali-one/shared').PortfolioDashboardDto>(
      `/api/portfolio/dashboard${qs}`,
    );
  },

  listProjects: (params?: import('@mali-one/shared').ListProjectsQuery) => {
    const qs = new URLSearchParams();
    if (params?.ownerId) qs.set('ownerId', params.ownerId);
    if (params?.statusId) qs.set('statusId', params.statusId);
    if (params?.area) qs.set('area', params.area);
    if (params?.includeArchived !== undefined) {
      qs.set('includeArchived', String(params.includeArchived));
    }
    if (params?.includeClosed !== undefined) {
      qs.set('includeClosed', String(params.includeClosed));
    }
    const query = qs.toString();
    return request<import('@mali-one/shared').PortfolioProjectDto[]>(
      `/api/portfolio/projects${query ? `?${query}` : ''}`,
    );
  },

  createProject: (body: import('@mali-one/shared').CreatePortfolioProjectDto) =>
    request<import('@mali-one/shared').PortfolioProjectDto>(
      '/api/portfolio/projects',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  updateProject: (
    id: string,
    body: import('@mali-one/shared').UpdatePortfolioProjectDto,
  ) =>
    request<import('@mali-one/shared').PortfolioProjectDto>(
      `/api/portfolio/projects/${id}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  reorderProjects: (body: import('@mali-one/shared').ReorderProjectsDto) =>
    request<{ ok: boolean }>('/api/portfolio/projects/reorder', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteProject: (id: string) =>
    request<{ ok: boolean }>(`/api/portfolio/projects/${id}`, {
      method: 'DELETE',
    }),

  listOperationalServices: (ownerId?: string) => {
    const qs = ownerId ? `?ownerId=${encodeURIComponent(ownerId)}` : '';
    return request<import('@mali-one/shared').OperationalServiceDto[]>(
      `/api/portfolio/services${qs}`,
    );
  },

  createOperationalService: (
    body: import('@mali-one/shared').CreateOperationalServiceDto,
  ) =>
    request<import('@mali-one/shared').OperationalServiceDto>(
      '/api/portfolio/services',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  updateOperationalService: (
    id: string,
    body: import('@mali-one/shared').UpdateOperationalServiceDto,
  ) =>
    request<import('@mali-one/shared').OperationalServiceDto>(
      `/api/portfolio/services/${id}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  deleteOperationalService: (id: string) =>
    request<{ ok: boolean }>(`/api/portfolio/services/${id}`, {
      method: 'DELETE',
    }),

  listTodos: (params?: import('@mali-one/shared').ListTodosQuery) => {
    const qs = new URLSearchParams();
    if (params?.ownerId) qs.set('ownerId', params.ownerId);
    if (params?.statusId) qs.set('statusId', params.statusId);
    if (params?.typeId) qs.set('typeId', params.typeId);
    if (params?.projectId) qs.set('projectId', params.projectId);
    if (params?.area) qs.set('area', params.area);
    if (params?.origin) qs.set('origin', params.origin);
    if (params?.priority) qs.set('priority', params.priority);
    if (params?.includeDone !== undefined) {
      qs.set('includeDone', String(params.includeDone));
    }
    if (params?.includeArchived !== undefined) {
      qs.set('includeArchived', String(params.includeArchived));
    }
    if (params?.dueBefore) qs.set('dueBefore', params.dueBefore);
    if (params?.dueAfter) qs.set('dueAfter', params.dueAfter);
    const query = qs.toString();
    return request<import('@mali-one/shared').TodoItemDto[]>(
      `/api/todos${query ? `?${query}` : ''}`,
    );
  },

  createTodo: (body: import('@mali-one/shared').CreateTodoItemDto) =>
    request<import('@mali-one/shared').TodoItemDto>('/api/todos', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateTodo: (
    id: string,
    body: import('@mali-one/shared').UpdateTodoItemDto,
  ) =>
    request<import('@mali-one/shared').TodoItemDto>(`/api/todos/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  reorderTodos: (body: import('@mali-one/shared').ReorderTodosDto) =>
    request<{ ok: boolean }>('/api/todos/reorder', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  addTodoTime: (id: string, minutes: number) =>
    request<import('@mali-one/shared').TodoItemDto>(`/api/todos/${id}/time`, {
      method: 'POST',
      body: JSON.stringify({ minutes }),
    }),

  deleteTodo: (id: string) =>
    request<{ ok: boolean }>(`/api/todos/${id}`, { method: 'DELETE' }),

  createTodoType: (body: import('@mali-one/shared').CreateTodoTypeDto) =>
    request<import('@mali-one/shared').TodoTypeDto>('/api/todos/meta/types', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateTodoType: (
    id: string,
    body: import('@mali-one/shared').UpdateTodoTypeDto,
  ) =>
    request<import('@mali-one/shared').TodoTypeDto>(
      `/api/todos/meta/types/${id}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  deleteTodoType: (id: string) =>
    request<{ ok: boolean }>(`/api/todos/meta/types/${id}`, {
      method: 'DELETE',
    }),

  createTodoStatus: (body: import('@mali-one/shared').CreateTodoStatusDto) =>
    request<import('@mali-one/shared').TodoStatusDto>(
      '/api/todos/meta/statuses',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  updateTodoStatus: (
    id: string,
    body: import('@mali-one/shared').UpdateTodoStatusDto,
  ) =>
    request<import('@mali-one/shared').TodoStatusDto>(
      `/api/todos/meta/statuses/${id}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  deleteTodoStatus: (id: string) =>
    request<{ ok: boolean }>(`/api/todos/meta/statuses/${id}`, {
      method: 'DELETE',
    }),

  listFiles: (path?: string) => {
    const qs = path ? `?path=${encodeURIComponent(path)}` : '';
    return request<import('@mali-one/shared').FilesListResultDto>(
      `/api/files${qs}`,
    );
  },

  filesConfig: () =>
    request<import('@mali-one/shared').FilesConfigDto>('/api/files/config'),

  listTrashFiles: (path?: string) => {
    const qs = path ? `?path=${encodeURIComponent(path)}` : '';
    return request<import('@mali-one/shared').FilesListResultDto>(
      `/api/files/trash${qs}`,
    );
  },

  mkdirFile: (path: string) =>
    request<{ ok: boolean; path: string }>('/api/files/mkdir', {
      method: 'POST',
      body: JSON.stringify({ path }),
    }),

  renameFile: (from: string, to: string) =>
    request<{ ok: boolean }>('/api/files/rename', {
      method: 'POST',
      body: JSON.stringify({ from, to }),
    }),

  copyFile: (from: string, to: string) =>
    request<{ ok: boolean; path: string }>('/api/files/copy', {
      method: 'POST',
      body: JSON.stringify({ from, to }),
    }),

  restoreFile: (path: string) =>
    request<{ ok: boolean; path: string }>('/api/files/restore', {
      method: 'POST',
      body: JSON.stringify({ path }),
    }),

  deleteFile: (path: string, isFolder: boolean) => {
    const params = new URLSearchParams({
      path,
      isFolder: isFolder ? 'true' : 'false',
    });
    return request<{ ok: boolean }>(`/api/files?${params}`, {
      method: 'DELETE',
    });
  },

  uploadDiskFile: async (dirPath: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    const qs = `?path=${encodeURIComponent(dirPath || '/')}`;
    return request<{ ok: boolean; path: string }>(`/api/files/upload${qs}`, {
      method: 'POST',
      body: form,
    });
  },

  downloadDiskFileUrl: (path: string) =>
    `/api/files/download?path=${encodeURIComponent(path)}`,

  previewDiskFileUrl: (path: string) =>
    `/api/files/preview?path=${encodeURIComponent(path)}`,

  getBrandSpinnerConfig: (signal?: AbortSignal) =>
    request<BrandSpinnerConfigDto>('/api/brand/spinner', { signal }),

  updateBrandSpinnerConfig: (config: BrandSpinnerConfigDto) =>
    request<BrandSpinnerConfigDto>('/api/brand/spinner', {
      method: 'PUT',
      body: JSON.stringify(config),
    }),
};

/** Captación de un ciclo en CRM Educación: primera llegada. */
export type CrmCaptacion = {
  source: string; medium: string | null; campaign: string | null; detail: string | null; system: string | null; at: string | null;
};

export type CrmCaptacionReport = {
  from: string; to: string;
  rows: Array<{ source: string; source_label: string; campaign: string | null; leads: number; sales: number; amount: number }>;
};
