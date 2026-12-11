import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useSearchParams } from 'react-router-dom';
import { Columns3, Download, Ellipsis, Link2, Plus, Save, UsersRound } from 'lucide-react';
import * as XLSX from 'xlsx';
import { PageHeader } from '@/components/page-header';
import { AlertBanner, EmptyState, TableShellSkeleton } from '@/components/feedback';
import { CopyableValue } from '@/components/copyable-value';
import { useToast } from '@/contexts/toast-context';
import {
  api, ApiRequestError, type EducationArea, type EducationCatalog, type EducationCategoryScope,
  type EducationContact, type EducationCycle, type EducationCycleCounts, type EducationCycleView,
  type EducationLead, type EducationManagementCatalog, type EducationPaymentLink,
  type EducationSlaReport,
} from '@/lib/api';
import { ANURA_DISPOSITION_LABELS, label } from '@/lib/crm-educacion-labels';
import {
  Badge, Button, DataTable, Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, DropdownMenu, DropdownMenuCheckboxItem,
  DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger, Input, Label,
  Pagination,
  Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue,
  Tabs, TabsContent,
} from '@/components/ui';
import { TreasuryStatusBadge } from './treasury-status';
import { CrmEducacionBandejaPanel } from './crm-educacion-bandeja-panel';
import { CrmEducacionColaPanel } from './crm-educacion-cola-panel';
import { CrmEducacionWaLinksPanel } from './crm-educacion-wa-links-panel';

const EDUCATION_AREA: EducationArea = 'educacion';
const CRM_TABS = [
  'bandeja', 'cola', 'activities', 'payments', 'contacts', 'tools', 'opportunities', 'campaigns', 'links',
] as const;
type CrmTab = (typeof CRM_TABS)[number];

function parseCrmTab(raw: string | null): CrmTab {
  return CRM_TABS.includes(raw as CrmTab) ? (raw as CrmTab) : 'cola';
}

const CRM_TOOL_LABELS: Record<Exclude<CrmTab, 'cola'>, string> = {
  activities: 'Llamadas', payments: 'Pagos y Caja', tools: 'Importación e historial',
  bandeja: 'Bandeja anterior', contacts: 'Contactos de WhatsApp',
  opportunities: 'SLA y ciclos de WhatsApp', campaigns: 'Campañas', links: 'Vínculos por revisar',
};
const CRM_UTILITIES = ['activities', 'payments', 'links', 'tools'] as const;

const CATEGORY_SCOPE_LABELS: Record<EducationCategoryScope, string> = {
  all: 'Todas',
  general: 'General',
  ca: 'CA',
  ep: 'EP',
};
const CATEGORY_SCOPES = Object.keys(CATEGORY_SCOPE_LABELS) as EducationCategoryScope[];

function categoryLabel(categoria?: string | null, categorias?: string[] | null) {
  const value = String(categoria ?? categorias?.[0] ?? '').trim().toLowerCase();
  if (value === 'ca') return 'CA';
  if (value === 'ep') return 'EP';
  if (value === 'general') return 'General';
  if (!value) return 'General';
  return value.toUpperCase();
}

function worksEducation(areas: string[]) {
  return areas.includes(EDUCATION_AREA)
    || areas.includes('educacion_ca')
    || areas.includes('educacion_ep')
    || areas.length === 0;
}

function paymentLinkLabel(status: EducationPaymentLink['status']) {
  if (status === 'pagado') return 'Pagado';
  if (status === 'parcial') return 'Parcial';
  if (status === 'revertido') return 'Revertido';
  return 'Asociado';
}

function PaymentLinkMark({ link }: { link?: EducationPaymentLink | null }) {
  if (!link) return <span className="text-muted-foreground">—</span>;
  const title = [
    paymentLinkLabel(link.status),
    link.code ? `· ${link.code}` : null,
    `ciclo #${link.waCycleId}`,
  ].filter(Boolean).join(' ');
  return (
    <span
      className="inline-flex items-center gap-1 text-sm"
      title={title}
      aria-label={title}
    >
      <Link2 className="size-4 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden />
      <span className="text-xs text-muted-foreground">{paymentLinkLabel(link.status)}</span>
    </span>
  );
}
const CHANNEL_LABELS: Record<string, string> = {
  meta_lead_form: 'Formulario Meta', meta_ctwa: 'Anuncio a WhatsApp',
  widget: 'Widget web', tiktok: 'TikTok', import: 'Importación',
  manual: 'Manual', organic_wa: 'WhatsApp orgánico',
  mali_one_link: 'Enlace / QR MALI ONE', prospectia: 'Prospectia', other: 'Otro',
};
const SALE_MISSING_LABELS: Record<string, string> = {
  nombre: 'Nombre',
  dni: 'DNI',
  email: 'Email',
  telefono: 'Teléfono o WhatsApp',
  categoria: 'Categoría CA/EP',
};

type SaleReadyPrompt = {
  contactId: number;
  leadId?: number;
  leadStatusId: number;
  missing: string[];
  name: string;
  last_name: string;
  email: string;
  dni: string;
};

type ManualLeadDraft = {
  source_key: 'manual_call' | 'manual_historical' | 'manual_organic';
  categoria: 'ca' | 'ep';
  name: string;
  last_name: string;
  phone: string;
  email: string;
  dni: string;
  curso: string;
};

const EMPTY_MANUAL_LEAD: ManualLeadDraft = {
  source_key: 'manual_call',
  categoria: 'ep',
  name: '',
  last_name: '',
  phone: '',
  email: '',
  dni: '',
  curso: '',
};
const FIXED_COLUMNS = [
  ['name', 'Nombre'], ['categoria', 'Categoría'], ['last_name', 'Apellido'],
  ['phone', 'Teléfono'], ['wa_identity', 'Usuario WhatsApp'], ['email', 'Email'], ['dni', 'DNI'],
  ['segments', 'Segmentos'], ['advisor', 'Asesor'], ['lead_status', 'Estado del lead'],
] as const;
const STORAGE_KEY = 'crm-educacion-contact-cols-v6';
const PREVIOUS_STORAGE_KEY = 'crm-educacion-contact-cols-v5';
const LEGACY_STORAGE_KEY = 'crm-educacion-contact-cols-v4';
const PAGE_SIZE = 50;
const PAGE_SIZE_OPTIONS = [25, 50, 100] as const;

function storedColumns(): Set<string> {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    const value = JSON.parse(saved ?? localStorage.getItem(PREVIOUS_STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY) ?? 'null');
    if (Array.isArray(value)) {
      const visible = new Set(value.filter((v): v is string => typeof v === 'string'));
      if (visible.has('area')) { visible.delete('area'); visible.add('categoria'); }
      visible.delete('prospectia');
      if (!saved) { visible.add('wa_identity'); }
      return visible;
    }
  } catch { /* Prefer defaults when storage is invalid. */ }
  return new Set(FIXED_COLUMNS.map(([id]) => id));
}

function formatDate(value: string) {
  return new Date(value).toLocaleString('es-PE', { timeZone: 'America/Lima' });
}

function waUsername(value: string | null) {
  return value ? `@${value.replace(/^@/, '')}` : null;
}

const LEAD_STATUS_PATH = [
  'por_contactar', 'contactado', 'evaluando', 'interesado', 'promesa_de_compra', 'pago_reportado', 'venta_exitosa',
] as const;
const LEAD_STATUS_EXITS = ['no_interesado', 'sin_respuesta', 'inactividad'] as const;

function LeadStatusSelect({
  value, disabled, statuses, onChange, className,
}: {
  value: string;
  disabled: boolean;
  statuses: EducationManagementCatalog['statuses'];
  onChange: (value: string) => void;
  className?: string;
}) {
  const ofArea = statuses.filter((status) =>
    status.area === EDUCATION_AREA
    || status.area === 'educacion_ca'
    || status.area === 'educacion_ep'
  );
  const bySlug = (slugs: readonly string[]) => slugs
    .map((slug) => ofArea.find((status) => status.slug === slug))
    .filter((status): status is (typeof ofArea)[number] => Boolean(status));
  const path = bySlug(LEAD_STATUS_PATH);
  const exits = bySlug(LEAD_STATUS_EXITS);
  const known = new Set<string>([...LEAD_STATUS_PATH, ...LEAD_STATUS_EXITS]);
  const other = ofArea.filter((status) => !known.has(status.slug));
  const group = (label: string, items: typeof ofArea) => items.length === 0 ? null : (
    <SelectGroup>
      <SelectLabel>{label}</SelectLabel>
      {items.map((status) => (
        <SelectItem key={status.id} value={String(status.id)}>{status.label}</SelectItem>
      ))}
    </SelectGroup>
  );
  return (
    <Select value={value} disabled={disabled} onValueChange={onChange}>
      <SelectTrigger className={className}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="__none__">Sin estado</SelectItem>
        {group('Inscripción', path)}
        {group('Intento o cierre', exits)}
        {group('Otros', other)}
      </SelectContent>
    </Select>
  );
}

type DraftContact = Pick<EducationContact, 'name' | 'last_name' | 'opt_in_email' | 'segment_slugs' | 'attributes'> & {
  email: string; dni: string;
};

export function CrmEducacionPage() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = parseCrmTab(searchParams.get('tab'));
  const setTab = useCallback((value: string) => {
    const next = new URLSearchParams(searchParams);
    const parsed = parseCrmTab(value);
    if (parsed === 'cola') next.delete('tab');
    else next.set('tab', parsed);
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);
  const [categoria, setCategoria] = useState<EducationCategoryScope>('all');
  const [catalog, setCatalog] = useState<EducationCatalog>({ attributes: [], segments: [] });
  const [contacts, setContacts] = useState<EducationContact[]>([]);
  const [contactTotal, setContactTotal] = useState(0);
  const [contactPage, setContactPage] = useState(1);
  const [contactPageSize, setContactPageSize] = useState(PAGE_SIZE);
  const [contactLoading, setContactLoading] = useState(false);
  const [contactError, setContactError] = useState('');
  const contactRequestId = useRef(0);
  const cycleRequestId = useRef(0);
  const reviewEntryRequestId = useRef(0);
  const needsCatalogs = tab === 'contacts' || tab === 'opportunities';
  const needsContacts = tab === 'contacts';
  const [teamWork, setTeamWork] = useState(false);
  const needsTeamWork = tab === 'cola' && teamWork;
  const needsOpportunities = tab === 'opportunities';
  const needsProspectiaStatus = tab === 'opportunities' || tab === 'tools';
  const [contactQ, setContactQ] = useState('');
  const [debouncedContactQ, setDebouncedContactQ] = useState('');
  const [segment, setSegment] = useState('');
  const [attrKey, setAttrKey] = useState('');
  const [attrValue, setAttrValue] = useState('');
  const [debouncedAttrValue, setDebouncedAttrValue] = useState('');
  const [visible, setVisible] = useState(storedColumns);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [draft, setDraft] = useState<DraftContact | null>(null);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [saleReadyPrompt, setSaleReadyPrompt] = useState<SaleReadyPrompt | null>(null);
  const [saleReadySaving, setSaleReadySaving] = useState(false);
  const [manualLeadOpen, setManualLeadOpen] = useState(false);
  const [manualLeadDraft, setManualLeadDraft] = useState<ManualLeadDraft>(EMPTY_MANUAL_LEAD);
  const [manualLeadSaving, setManualLeadSaving] = useState(false);
  const [manualLeadExists, setManualLeadExists] = useState<{
    contact_id: number;
    cycle_id: number | null;
    assigned_user_label: string | null;
    lead_status_label: string | null;
  } | null>(null);
  const [cycles, setCycles] = useState<EducationCycle[]>([]);
  const [cycleTotal, setCycleTotal] = useState(0);
  const [cyclePage, setCyclePage] = useState(1);
  const [cyclePageSize, setCyclePageSize] = useState(PAGE_SIZE);
  const [cycleLoading, setCycleLoading] = useState(false);
  const [cycleError, setCycleError] = useState('');
  const [opportunityQ, setOpportunityQ] = useState('');
  const [debouncedOpportunityQ, setDebouncedOpportunityQ] = useState('');
  const [channel, setChannel] = useState('');
  const [opportunityView, setOpportunityView] = useState<EducationCycleView>('open');
  const [sla, setSla] = useState<EducationSlaReport | null>(null);
  const [slaError, setSlaError] = useState('');
  const slaRequestId = useRef(0);
  const [cycleCounts, setCycleCounts] = useState<EducationCycleCounts>({
    open: 0, closed: 0, review: 0, unassigned: 0, stale: 0, solo_contacto: 0,
  });
  const [reviewEntries, setReviewEntries] = useState<EducationLead[]>([]);
  const [reviewEntryTotal, setReviewEntryTotal] = useState(0);
  const [reviewEntryPage, setReviewEntryPage] = useState(1);
  const [reviewEntryLoading, setReviewEntryLoading] = useState(false);
  const [reviewEntryError, setReviewEntryError] = useState('');
  const [managementCatalog, setManagementCatalog] = useState<EducationManagementCatalog>({ advisors: [], statuses: [] });
  const [managementSaving, setManagementSaving] = useState(false);
  const [distributing, setDistributing] = useState(false);
  const [paymentDialogCycle, setPaymentDialogCycle] = useState<number | null>(null);
  const [paymentCyclePrefill, setPaymentCyclePrefill] = useState('');
  const [ingestingProspectia, setIngestingProspectia] = useState(false);
  const [prospectiaIngestWatch, setProspectiaIngestWatch] = useState(0);
  const [prospectiaIngest, setProspectiaIngest] = useState({
    enabled: false,
    running: false,
    lastRunStatus: 'idle',
    lastRunAt: null as string | null,
    lastRunCreated: 0,
    lastError: null as string | null,
  });
  const [nativeSoloContacto, setNativeSoloContacto] = useState<Array<{
    id: string; channel: string; source_label: string | null; from_meta?: boolean;
    prospectia_inbox?: string | null;
    has_prospectia_chat?: boolean; linked_wa?: boolean;
    first_seen_at: string;
    classification: string; assigned_user_label: string | null;
    prospectia_status?: string | null; interest_course?: string | null;
    contacts: { name: string | null; last_name: string | null; phone: string | null; email: string | null };
  }>>([]);
  const [nativeSoloTotal, setNativeSoloTotal] = useState(0);

  useEffect(() => { localStorage.setItem(STORAGE_KEY, JSON.stringify([...visible])); }, [visible]);
  useEffect(() => {
    if (!needsCatalogs) return;
    const ac = new AbortController();
    void api.getCrmEducationCatalogs(ac.signal).then(setCatalog).catch((error) => {
      if (ac.signal.aborted) return;
      toast.error(error instanceof Error ? error.message : 'No se pudieron cargar los catálogos');
    });
    void api.getCrmEducationManagementCatalogs(ac.signal).then(setManagementCatalog).catch((error) => {
      if (ac.signal.aborted) return;
      toast.error(error instanceof Error ? error.message : 'No se pudieron cargar asesores y estados');
    });
    return () => ac.abort();
  }, [needsCatalogs, toast]);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedContactQ(contactQ.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [contactQ]);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedAttrValue(attrValue.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [attrValue]);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedOpportunityQ(opportunityQ.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [opportunityQ]);

  const contactParams = useMemo(() => ({
    categoria, q: debouncedContactQ, segment, attr_key: attrKey,
    attr_value: debouncedAttrValue, page: contactPage, limit: contactPageSize,
  }), [categoria, debouncedContactQ, segment, attrKey, debouncedAttrValue, contactPage, contactPageSize]);
  const loadContacts = useCallback(async (signal?: AbortSignal) => {
    const requestId = ++contactRequestId.current;
    setContactLoading(true);
    setContactError('');
    try {
      const data = await api.listCrmEducationContacts(contactParams, signal);
      if (signal?.aborted || requestId !== contactRequestId.current) return;
      setContacts(data.items);
      setContactTotal(data.total);
    } catch (error) {
      if (signal?.aborted || requestId !== contactRequestId.current) return;
      setContactError(error instanceof Error ? error.message : 'No se pudieron cargar los contactos');
    } finally {
      if (!signal?.aborted && requestId === contactRequestId.current) {
        setContactLoading(false);
      }
    }
  }, [contactParams]);
  useEffect(() => {
    if (!needsContacts) return;
    const ac = new AbortController();
    void loadContacts(ac.signal);
    return () => ac.abort();
  }, [needsContacts, loadContacts]);
  const cycleParams = useMemo(() => ({
    categoria, channel, q: debouncedOpportunityQ, view: opportunityView,
    page: cyclePage, limit: cyclePageSize,
  }), [categoria, channel, debouncedOpportunityQ, opportunityView, cyclePage, cyclePageSize]);
  const loadCycles = useCallback(async (signal?: AbortSignal) => {
    const requestId = ++cycleRequestId.current;
    setCycleLoading(true);
    setCycleError('');
    try {
      const data = await api.listCrmEducationCycles(cycleParams, signal);
      if (signal?.aborted || requestId !== cycleRequestId.current) return;
      setCycles(data.items);
      setCycleTotal(data.total);
      setCycleCounts(data.counts);
    } catch (error) {
      if (signal?.aborted || requestId !== cycleRequestId.current) return;
      setCycleError(error instanceof Error ? error.message : 'No se pudieron cargar las oportunidades');
    } finally {
      if (!signal?.aborted && requestId === cycleRequestId.current) {
        setCycleLoading(false);
      }
    }
  }, [cycleParams]);
  useEffect(() => {
    if (!needsOpportunities) return;
    const ac = new AbortController();
    void loadCycles(ac.signal);
    return () => ac.abort();
  }, [needsOpportunities, loadCycles]);

  const loadSla = useCallback(async (signal?: AbortSignal) => {
    const requestId = ++slaRequestId.current;
    setSlaError('');
    try {
      const data = await api.getCrmEducationSla({ categoria }, signal);
      if (signal?.aborted || requestId !== slaRequestId.current) return;
      setSla(data);
    } catch (error) {
      if (signal?.aborted || requestId !== slaRequestId.current) return;
      setSla(null);
      setSlaError(error instanceof Error ? error.message : 'No se pudo cargar el SLA');
    }
  }, [categoria]);
  useEffect(() => {
    if (!needsOpportunities && !needsTeamWork) return;
    const ac = new AbortController();
    void loadSla(ac.signal);
    return () => ac.abort();
  }, [needsOpportunities, needsTeamWork, loadSla]);

  const loadReviewEntries = useCallback(async (signal?: AbortSignal) => {
    const requestId = ++reviewEntryRequestId.current;
    setReviewEntryLoading(true);
    setReviewEntryError('');
    try {
      const data = await api.listCrmEducationLeads({
        categoria, channel: needsTeamWork ? '' : channel, q: needsTeamWork ? '' : debouncedOpportunityQ, view: 'conflict',
        page: reviewEntryPage, limit: PAGE_SIZE,
      }, signal);
      if (signal?.aborted || requestId !== reviewEntryRequestId.current) return;
      setReviewEntries(data.items);
      setReviewEntryTotal(data.total);
    } catch (error) {
      if (signal?.aborted || requestId !== reviewEntryRequestId.current) return;
      setReviewEntryError(error instanceof Error ? error.message : 'No se pudieron cargar los conflictos comerciales');
    } finally {
      if (!signal?.aborted && requestId === reviewEntryRequestId.current) {
        setReviewEntryLoading(false);
      }
    }
  }, [categoria, channel, debouncedOpportunityQ, reviewEntryPage, needsTeamWork]);
  useEffect(() => {
    if (!needsOpportunities && !needsTeamWork) return;
    const ac = new AbortController();
    void loadReviewEntries(ac.signal);
    return () => ac.abort();
  }, [needsOpportunities, needsTeamWork, loadReviewEntries]);

  const seedSaleReadyPrompt = useCallback((
    contactId: number,
    leadStatusId: number,
    leadId: number | undefined,
    missing: string[],
  ): SaleReadyPrompt => {
    const fromContact = contacts.find((item) => item.contact_id === contactId);
    const fromCycle = cycles.find((item) => item.contact_id === contactId
      && (leadId == null || item.id === leadId));
    return {
      contactId,
      leadId,
      leadStatusId,
      missing,
      name: fromContact?.name ?? fromCycle?.contacts.name ?? '',
      last_name: fromContact?.last_name ?? fromCycle?.contacts.last_name ?? '',
      email: fromContact?.email ?? fromCycle?.contacts.email ?? '',
      dni: fromContact?.dni ?? '',
    };
  }, [contacts, cycles]);

  const updateManagement = useCallback(async (contactId: number,
    changes: {
      assigned_user_id?: number | null; lead_status_id?: number | null; lead_id?: number;
      promise_at?: string | null; lost_reason?: string | null;
    }) => {
    setManagementSaving(true);
    try {
      await api.patchCrmEducationManagement(contactId, { area: EDUCATION_AREA, ...changes });
      toast.success('Lead actualizado');
      setSaleReadyPrompt(null);
      await Promise.all([loadContacts(), loadCycles(), loadReviewEntries()]);
    } catch (error) {
      if (
        error instanceof ApiRequestError
        && error.code === 'missing_fields'
        && typeof changes.lead_status_id === 'number'
      ) {
        setSaleReadyPrompt(seedSaleReadyPrompt(
          contactId,
          changes.lead_status_id,
          changes.lead_id,
          error.missing_fields ?? [],
        ));
        toast.error(error.message);
        return;
      }
      toast.error(error instanceof Error ? error.message : 'No se pudo actualizar el lead');
    }
    finally { setManagementSaving(false); }
  }, [loadContacts, loadCycles, loadReviewEntries, seedSaleReadyPrompt, toast]);

  const requestStatusChange = useCallback((
    contactId: number,
    leadId: number | undefined,
    statusIdRaw: string,
  ) => {
    if (statusIdRaw === '__none__') {
      void updateManagement(contactId, { lead_status_id: null, lead_id: leadId });
      return;
    }
    const statusId = Number(statusIdRaw);
    const status = managementCatalog.statuses.find((item) => item.id === statusId);
    if (status?.slug === 'promesa_de_compra') {
      const date = window.prompt('Fecha de promesa (YYYY-MM-DD o ISO)');
      if (!date?.trim()) {
        toast.error('Promesa requiere fecha');
        return;
      }
      void updateManagement(contactId, {
        lead_status_id: statusId, lead_id: leadId, promise_at: date.trim(),
      });
      return;
    }
    if (status?.slug === 'perdido') {
      const reason = window.prompt(
        'Motivo de perdido (ej. no_contesto_mas, promesa_vencida, dejo_de_responder, dato_invalido)',
      );
      if (!reason?.trim()) {
        toast.error('Perdido requiere motivo');
        return;
      }
      void updateManagement(contactId, {
        lead_status_id: statusId, lead_id: leadId, lost_reason: reason.trim(),
      });
      return;
    }
    void updateManagement(contactId, { lead_status_id: statusId, lead_id: leadId });
  }, [managementCatalog.statuses, toast, updateManagement]);

  async function importFromProspectia() {
    if (!manualLeadDraft.phone.trim()) {
      toast.error('Teléfono requerido para traer desde Prospectia');
      return;
    }
    setManualLeadSaving(true);
    try {
      const result = await api.importCrmEducationProspectia({
        phone: manualLeadDraft.phone.trim(),
        category: manualLeadDraft.categoria,
        name: manualLeadDraft.name.trim() || undefined,
        last_name: manualLeadDraft.last_name.trim() || undefined,
        email: manualLeadDraft.email.trim() || undefined,
      });
      if (!result.ok || !result.opportunity) {
        toast.error(
          result.match === 'missing'
            ? 'No hay contacto en Prospectia con ese teléfono'
            : 'No se pudo verificar Prospectia (unverified o API caída)',
        );
        return;
      }
      toast.success(`Oportunidad Prospectia en ONE (${result.opportunity.id.slice(0, 8)}…)`);
      setManualLeadOpen(false);
      setManualLeadDraft(EMPTY_MANUAL_LEAD);
      setTab('opportunities');
      setOpportunityView('solo_contacto');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Error al importar de Prospectia');
    } finally {
      setManualLeadSaving(false);
    }
  }

  async function submitManualLead() {
    if (!manualLeadDraft.name.trim()) {
      toast.error('Nombre requerido');
      return;
    }
    if (!manualLeadDraft.phone.trim() && !manualLeadDraft.email.trim() && !manualLeadDraft.dni.trim()) {
      toast.error('Indica teléfono, DNI o email');
      return;
    }
    setManualLeadSaving(true);
    setManualLeadExists(null);
    try {
      const created = await api.createCrmEducationManualLead({
        source_key: manualLeadDraft.source_key,
        categoria: manualLeadDraft.categoria,
        name: manualLeadDraft.name.trim(),
        last_name: manualLeadDraft.last_name.trim() || undefined,
        phone: manualLeadDraft.phone.trim() || undefined,
        email: manualLeadDraft.email.trim() || undefined,
        dni: manualLeadDraft.dni.trim() || undefined,
        curso: manualLeadDraft.curso.trim() || undefined,
      });
      toast.success(`Lead registrado (#${created.contact_id})`);
      setManualLeadOpen(false);
      setManualLeadDraft(EMPTY_MANUAL_LEAD);
      setTab('opportunities');
      await Promise.all([loadContacts(), loadCycles()]);
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'already_exists' && error.contact_id) {
        setManualLeadExists({
          contact_id: error.contact_id,
          cycle_id: error.cycle_id ?? null,
          assigned_user_label: error.assigned_user_label ?? null,
          lead_status_label: error.lead_status_label ?? null,
        });
        toast.error(error.message);
        return;
      }
      toast.error(error instanceof Error ? error.message : 'No se pudo registrar el lead');
    } finally {
      setManualLeadSaving(false);
    }
  }

  async function completeSaleReadyAndRetry() {
    if (!saleReadyPrompt) return;
    setSaleReadySaving(true);
    try {
      await api.patchCrmEducationContact(saleReadyPrompt.contactId, {
        area: EDUCATION_AREA,
        name: saleReadyPrompt.name,
        last_name: saleReadyPrompt.last_name,
        email: saleReadyPrompt.email || null,
        dni: saleReadyPrompt.dni || null,
      });
      await api.patchCrmEducationManagement(saleReadyPrompt.contactId, {
        area: EDUCATION_AREA,
        lead_status_id: saleReadyPrompt.leadStatusId,
        ...(saleReadyPrompt.leadId ? { lead_id: saleReadyPrompt.leadId } : {}),
      });
      toast.success('Venta exitosa registrada');
      setSaleReadyPrompt(null);
      await Promise.all([loadContacts(), loadCycles(), loadReviewEntries()]);
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'missing_fields') {
        setSaleReadyPrompt((current) => current
          ? { ...current, missing: error.missing_fields ?? current.missing }
          : current);
        toast.error(error.message);
        return;
      }
      toast.error(error instanceof Error ? error.message : 'No se pudo completar la venta');
    } finally {
      setSaleReadySaving(false);
    }
  }
  const reviewLead = useCallback(async (lead: EducationLead,
    action: 'open_new' | 'keep_existing' | 'dismiss') => {
    try {
      await api.reviewCrmEducationLead(lead.id, { area: EDUCATION_AREA, action });
      toast.success('Conflicto resuelto');
      await (needsTeamWork ? loadReviewEntries() : Promise.all([loadContacts(), loadCycles(), loadReviewEntries()]));
    } catch (error) { toast.error(error instanceof Error ? error.message : 'No se pudo revisar el conflicto'); }
  }, [needsTeamWork, loadContacts, loadCycles, loadReviewEntries, toast]);

  useEffect(() => {
    if (!needsProspectiaStatus) return;
    let cancel = false;
    let timer = 0;
    async function pollIngest() {
      try {
        const status = await api.getCrmEducationProspectiaIngest();
        if (cancel) return;
        setProspectiaIngest({
          enabled: status.enabled,
          running: status.running,
          lastRunStatus: status.lastRunStatus,
          lastRunAt: status.lastRunAt,
          lastRunCreated: status.lastRunCreated,
          lastError: status.lastError,
        });
        if (status.running) {
          timer = window.setTimeout(() => void pollIngest(), 2500);
          return;
        }
        setIngestingProspectia(false);
      } catch {
        if (!cancel) setIngestingProspectia(false);
      }
    }
    void pollIngest();
    return () => { cancel = true; window.clearTimeout(timer); };
  }, [needsProspectiaStatus, prospectiaIngestWatch]);

  useEffect(() => {
    if (!needsOpportunities || opportunityView !== 'solo_contacto') {
      setNativeSoloContacto([]);
      setNativeSoloTotal(0);
      return;
    }
    let cancelled = false;
    void api.listCrmEducationOpportunities({
      categoria, channel: 'prospectia', view: 'solo_contacto', page: 1, limit: PAGE_SIZE,
    }).then((data) => {
      if (cancelled) return;
      setNativeSoloContacto(data.items);
      setNativeSoloTotal(data.total);
    }).catch(() => {
      if (!cancelled) {
        setNativeSoloContacto([]);
        setNativeSoloTotal(0);
      }
    });
    return () => { cancelled = true; };
  }, [needsOpportunities, opportunityView, categoria, cyclePage]);

  async function ingestProspectia() {
    setIngestingProspectia(true);
    try {
      const result = await api.startCrmEducationProspectiaIngest({ mode: 'incremental' });
      if (!result.started) {
        setIngestingProspectia(false);
        toast.error(result.reason === 'already_running'
          ? 'Ingesta Prospectia ya en curso'
          : 'Falta PROSPECTIA_API_ACCESS_TOKEN');
        return;
      }
      setProspectiaIngestWatch((v) => v + 1);
      toast.success('Ingesta Prospectia iniciada (maestro ONE)');
    } catch (error) {
      setIngestingProspectia(false);
      toast.error(error instanceof Error ? error.message : 'No se pudo iniciar la ingesta');
    }
  }

  async function distributeLeads() {
    setDistributing(true);
    try {
      const result = await api.distributeCrmEducation(needsTeamWork ? { categoria } : { categoria, channel, q: debouncedOpportunityQ });
      toast.success(`${result.assigned} leads asignados`);
      await (needsTeamWork ? Promise.all([loadSla(), loadReviewEntries()]) : Promise.all([loadContacts(), loadCycles(), loadReviewEntries()]));
    } catch (error) { toast.error(error instanceof Error ? error.message : 'No se pudieron asignar los leads'); }
    finally { setDistributing(false); }
  }

  const areaAttributes = useMemo(() => catalog.attributes.filter((d) =>
    d.active && !d.segment_slug && d.area === EDUCATION_AREA &&
    !['dni', 'email', 'correo'].includes(d.slug),
  ).sort((a, b) => a.sort_order - b.sort_order || a.label.localeCompare(b.label)), [catalog]);
  const segments = useMemo(() => catalog.segments.filter((s) => s.area === EDUCATION_AREA), [catalog]);
  const segmentOptions = useMemo(() => [...new Set(segments.map((s) => s.slug))], [segments]);
  const attrOptions = useMemo(() => [...new Set(areaAttributes.map((d) => d.slug))], [areaAttributes]);
  const educationAdvisors = useMemo(
    () => managementCatalog.advisors.filter((advisor) => worksEducation(advisor.areas)),
    [managementCatalog.advisors],
  );

  const contactColumns = useMemo<ColumnDef<EducationContact>[]>(() => {
    const cols: ColumnDef<EducationContact>[] = [];
    if (visible.has('name')) cols.push({ id: 'name', header: 'Nombre', cell: ({ row }) => row.original.name || '—' });
    cols.push({ id: 'categoria', header: 'Categoría', cell: ({ row }) =>
      <Badge variant="secondary">{categoryLabel(row.original.categoria, row.original.categorias)}</Badge> });
    if (visible.has('last_name')) cols.push({ id: 'last_name', header: 'Apellido', cell: ({ row }) => row.original.last_name || '—' });
    if (visible.has('phone')) cols.push({ id: 'phone', header: 'Teléfono', cell: ({ row }) => row.original.phone || '—' });
    if (visible.has('wa_identity')) cols.push({ id: 'wa_identity', header: 'Usuario WhatsApp', cell: ({ row }) =>
      <div className="min-w-36">
        <div>{waUsername(row.original.wa_username) || (row.original.whatsapp_user_id ? 'Número privado' : '—')}</div>
        {row.original.whatsapp_user_id && <div className="font-mono text-xs text-muted-foreground">{row.original.whatsapp_user_id}</div>}
      </div> });
    if (visible.has('email')) cols.push({ id: 'email', header: 'Email', cell: ({ row }) => row.original.email || '—' });
    if (visible.has('dni')) cols.push({ id: 'dni', header: 'DNI', cell: ({ row }) => row.original.dni || row.original.attributes.dni || '—' });
    if (visible.has('segments')) cols.push({
      id: 'segments', header: 'Segmentos', cell: ({ row }) => row.original.segment_slugs.length ?
        <div className="flex flex-wrap gap-1">{row.original.segment_slugs.map((slug) => <Badge key={slug} variant="outline">
          {catalog.segments.find((s) => s.area === EDUCATION_AREA && s.slug === slug)?.label ?? slug}
        </Badge>)}</div> : '—',
    });
    if (visible.has('advisor')) cols.push({ id: 'advisor', header: 'Asesor',
      cell: ({ row }) => row.original.assigned_user_label || 'Sin asignar' });
    if (visible.has('lead_status')) cols.push({ id: 'lead_status', header: 'Estado del lead',
      cell: ({ row }) => row.original.lead_status_label || '—' });
    for (const definition of areaAttributes) {
      const key = `attr:${definition.slug}`;
      if (!visible.has(key) && !visible.has(`attr:${definition.area}:${definition.slug}`)) continue;
      cols.push({
        id: key, header: definition.label,
        cell: ({ row }) => row.original.attributes[definition.slug] || '—',
      });
    }
    return cols;
  }, [visible, areaAttributes, catalog.segments]);

  const cycleColumns = useMemo<ColumnDef<EducationCycle>[]>(() => [
    { id: 'categoria', header: 'Categoría', cell: ({ row }) =>
      categoryLabel(row.original.categoria) },
    {
      id: 'person', header: 'Contacto', cell: ({ row }) => {
        const cycle = row.original;
        const name = [cycle.contacts.name, cycle.contacts.last_name].filter(Boolean).join(' ');
        const username = waUsername(cycle.contacts.wa_username);
        const bsuid = cycle.contacts.whatsapp_user_id;
        return <div><div>{name || '—'}</div>
          <div className="text-xs text-muted-foreground">{[cycle.contacts.phone,
            username, !username && bsuid ? bsuid : null,
            cycle.contacts.email].filter(Boolean).join(' · ') || '—'}</div>
        </div>;
      }
    },
    { id: 'interest', header: 'Curso o interés', cell: ({ row }) =>
      row.original.curso_interes || row.original.categoria_label || row.original.categoria || '—' },
    { id: 'source', header: 'Origen reciente', cell: ({ row }) => <div>
      <div>{row.original.channel ? CHANNEL_LABELS[row.original.channel] ?? row.original.channel : '—'}</div>
      <div className="text-xs text-muted-foreground">{row.original.source_label || '—'}</div>
    </div> },
    { id: 'kind', header: 'Regla', cell: ({ row }) => {
      const rule = row.original.assignment_rule;
      return rule ? <Badge variant={rule === 'conflict' ? 'destructive' : 'outline'}>
        {rule === 'new_number' ? 'Número nuevo'
          : rule === 'same_advisor' ? 'Mismo asesor'
            : rule === 'reassignable' ? 'Puede reasignarse' : 'Conflicto'}
      </Badge> : '—';
    } },
    { id: 'advisor', header: 'Asesor', cell: ({ row }) => {
      const cycle = row.original;
      return <Select value={cycle.assigned_user_id ? String(cycle.assigned_user_id) : '__none__'}
        disabled={Boolean(cycle.closed_at) || managementSaving}
        onValueChange={(value) => void updateManagement(cycle.contact_id,
          { assigned_user_id: Number(value), lead_id: cycle.id })}>
        <SelectTrigger className="min-w-40"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="__none__" disabled>Sin asignar</SelectItem>
          {educationAdvisors.map((advisor) =>
            <SelectItem key={advisor.id} value={String(advisor.id)}>{advisor.label}</SelectItem>)}
        </SelectContent>
      </Select>;
    } },
    { id: 'status', header: 'Estado del lead', cell: ({ row }) => {
      const cycle = row.original;
      return <LeadStatusSelect
        className="min-w-40"
        value={cycle.lead_status_id ? String(cycle.lead_status_id) : '__none__'}
        disabled={Boolean(cycle.closed_at) || managementSaving}
        statuses={managementCatalog.statuses}
        onChange={(value) => requestStatusChange(cycle.contact_id, cycle.id, value)}
      />;
    } },
    { id: 'last', header: 'Última actividad', cell: ({ row }) => formatDate(row.original.last_interaction_at) },
    { id: 'payment', header: 'Pago', cell: ({ row }) =>
      <PaymentLinkMark link={row.original.payment_link} /> },
    { id: 'actions', header: 'Acciones', cell: ({ row }) => {
      const cycle = row.original;
      return <div className="flex flex-wrap gap-1">
        <Button size="sm" variant="outline"
          onClick={() => {
            setPaymentCyclePrefill(String(cycle.id));
            setTab('payments');
          }}>
          Asociar pago
        </Button>
        {cycle.requires_review && cycle.assigned_user_id && !cycle.closed_at
          ? <Button size="sm" variant="outline" disabled={managementSaving}
            onClick={() => void updateManagement(cycle.contact_id,
              { assigned_user_id: cycle.assigned_user_id!, lead_id: cycle.id })}>Confirmar asesor</Button>
          : null}
      </div>;
    } },
  ], [educationAdvisors, managementCatalog.statuses, managementSaving, requestStatusChange, updateManagement]);

  const reviewEntryColumns = useMemo<ColumnDef<EducationLead>[]>(() => [
    { id: 'area', header: 'Área', cell: () => 'Educación' },
    { id: 'person', header: 'Contacto', cell: ({ row }) => {
      const lead = row.original;
      const name = [lead.contacts?.name, lead.contacts?.last_name].filter(Boolean).join(' ');
      return <div><div>{name || '—'}</div><div className="text-xs text-muted-foreground">
        {[lead.contacts?.phone || lead.phone, waUsername(lead.wa_username || lead.contacts?.wa_username || null),
          lead.contacts?.email || lead.email].filter(Boolean).join(' · ') || '—'}
      </div></div>;
    } },
    { id: 'source', header: 'Captación', cell: ({ row }) => <div>
      <div>{CHANNEL_LABELS[row.original.channel] ?? row.original.channel}</div>
      <div className="text-xs text-muted-foreground">{row.original.source_label || row.original.source_key || '—'}</div>
    </div> },
    { id: 'reason', header: 'Motivo', cell: ({ row }) =>
      row.original.conflict_reason === 'estado_convertido' ? 'Estado convertido o venta exitosa'
        : row.original.conflict_reason === 'no_interesado_reciente' ? 'No interesado en los últimos 60 días'
          : row.original.conflict_reason || 'Conflicto comercial' },
    { id: 'previous', header: 'Ciclo anterior', cell: ({ row }) => <div className="min-w-44 text-xs">
      <div>Asesor: {row.original.previous_advisor_label || '—'}</div>
      <div>Estado: {row.original.previous_status_label || '—'}</div>
      <div>Último contacto: {row.original.previous_interaction_at ? formatDate(row.original.previous_interaction_at) : '—'}</div>
    </div> },
    { id: 'date', header: 'Fecha', cell: ({ row }) => formatDate(row.original.last_seen_at) },
    { id: 'actions', header: 'Resolver', cell: ({ row }) => <div className="flex gap-1">
      <Button size="sm" variant="outline" onClick={() => void reviewLead(row.original, 'open_new')}>Nuevo ciclo</Button>
      <Button size="sm" variant="outline" onClick={() => void reviewLead(row.original, 'keep_existing')}>Mantener</Button>
      <Button size="sm" variant="outline" onClick={() => void reviewLead(row.original, 'dismiss')}>Descartar</Button>
    </div> },
  ], [reviewLead]);

  function changeCategoria(value: string) {
    setCategoria(value as EducationCategoryScope);
    setContactPage(1); setCyclePage(1); setReviewEntryPage(1);
    setSegment(''); setAttrKey(''); setAttrValue('');
    setExpandedId(null);
  }
  function toggleColumn(key: string) {
    if (key === 'name' || key === 'categoria') return;
    setVisible((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }
  function openContact(contact: EducationContact) {
    if (expandedId === contact.contact_id) { setExpandedId(null); setDraft(null); return; }
    setExpandedId(contact.contact_id);
    setDraft({
      name: contact.name, last_name: contact.last_name, email: contact.email ?? '',
      dni: contact.dni ?? contact.attributes.dni ?? '', opt_in_email: contact.opt_in_email,
      segment_slugs: [...contact.segment_slugs],
      attributes: { ...contact.attributes }
    });
  }
  async function saveContact(contact: EducationContact) {
    if (!draft) return;
    setSaving(true);
    try {
      await api.patchCrmEducationContact(contact.contact_id, {
        area: EDUCATION_AREA, name: draft.name, last_name: draft.last_name,
        email: draft.email || null, dni: draft.dni || null,
        opt_in_email: draft.opt_in_email,
        segment_slugs: draft.segment_slugs,
        attributes: draft.attributes,
      });
      toast.success('Contacto actualizado');
      setExpandedId(null); setDraft(null);
      await loadContacts();
    } catch (error) { toast.error(error instanceof Error ? error.message : 'No se pudo guardar'); }
    finally { setSaving(false); }
  }
  async function exportContacts() {
    setExporting(true);
    try {
      const rows: EducationContact[] = [];
      let page = 1;
      while (true) {
        const data = await api.listCrmEducationContacts({ ...contactParams, page, limit: 2000 });
        rows.push(...data.items);
        if (page >= data.pages) break;
        page += 1;
      }
      const sheet = XLSX.utils.json_to_sheet(rows.map((c) => ({
        Categoría: categoryLabel(c.categoria, c.categorias), Nombre: c.name, Apellido: c.last_name,
        Teléfono: c.phone ?? '', 'Usuario WhatsApp': waUsername(c.wa_username) ?? '',
        BSUID: c.whatsapp_user_id ?? '', Email: c.email ?? '', DNI: c.dni ?? '',
        Asesor: c.assigned_user_label ?? '',
        'Estado del lead': c.lead_status_label ?? '',
        Segmentos: c.segment_slugs.join(', '), ...c.attributes,
      })));
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, 'Contactos Educación');
      XLSX.writeFile(book, `crm-educacion-${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'No se pudo exportar'); }
    finally { setExporting(false); }
  }

  function renderContactEditor(contact: EducationContact) {
    if (!draft) return null;
    const areaSegments = catalog.segments.filter((item) => item.area === EDUCATION_AREA);
    const segmentSlugs = [...new Set([
      ...areaSegments.map((item) => item.slug),
      ...contact.segment_slugs,
    ])];
    const definitions = catalog.attributes.filter((definition) =>
      definition.area === EDUCATION_AREA && definition.active &&
      !definition.segment_slug &&
      !['dni', 'email', 'correo'].includes(definition.slug),
    );
    return (
      <div className="max-w-3xl space-y-4 p-4" onClick={(event) => event.stopPropagation()}>
        <div className="grid gap-3 sm:grid-cols-2">
          {([
            ['name', 'Nombre'], ['last_name', 'Apellido'],
            ['email', 'Email'], ['dni', 'DNI'],
          ] as const).map(([key, label]) => (
            <div key={key} className="space-y-1">
              <Label>{label}</Label>
              <Input value={draft[key]} onChange={(event) =>
                setDraft({ ...draft, [key]: event.target.value })} />
            </div>
          ))}
          {definitions.map((definition) => (
            <div key={definition.id} className="space-y-1">
              <Label>{definition.label}</Label>
              <Input
                value={draft.attributes[definition.slug] ?? ''}
                onChange={(event) => setDraft({
                  ...draft,
                  attributes: {
                    ...draft.attributes,
                    [definition.slug]: event.target.value,
                  },
                })}
              />
            </div>
          ))}
          <fieldset className="space-y-2 sm:col-span-2">
            <legend className="text-sm font-medium">Segmentos</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {segmentSlugs.map((slug) => {
                const definition = areaSegments.find((item) => item.slug === slug);
                return <label key={slug} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={draft.segment_slugs.includes(slug)}
                    onChange={(event) => setDraft((current) => {
                      if (!current) return current;
                      const next = new Set(current.segment_slugs);
                      if (event.target.checked) next.add(slug);
                      else next.delete(slug);
                      return { ...current, segment_slugs: [...next] };
                    })}
                  />
                  {definition?.label ?? `${slug} (inactivo)`}
                </label>;
              })}
              {segmentSlugs.length === 0 && <span className="text-sm text-muted-foreground">
                No hay segmentos configurados para Educación.
              </span>}
            </div>
          </fieldset>
          <div className="space-y-1">
            <Label>Asesor responsable</Label>
            <Select value={contact.assigned_user_id ? String(contact.assigned_user_id) : '__none__'}
              disabled={managementSaving}
              onValueChange={(value) => void updateManagement(contact.contact_id,
                { assigned_user_id: Number(value), ...(contact.lead_id ? { lead_id: contact.lead_id } : {}) })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__" disabled>Sin asignar</SelectItem>
                {educationAdvisors.map((advisor) =>
                  <SelectItem key={advisor.id} value={String(advisor.id)}>{advisor.label}</SelectItem>)}
              </SelectContent>
            </Select>
            {contact.requires_review && contact.assigned_user_id &&
              <Button size="sm" variant="outline" disabled={managementSaving}
                onClick={() => void updateManagement(contact.contact_id,
                  { assigned_user_id: contact.assigned_user_id!,
                    ...(contact.lead_id ? { lead_id: contact.lead_id } : {}) })}>
                Confirmar asesor
              </Button>}
          </div>
          <div className="space-y-1">
            <Label>Estado del lead</Label>
            <LeadStatusSelect
              value={contact.lead_status_id ? String(contact.lead_status_id) : '__none__'}
              disabled={managementSaving}
              statuses={managementCatalog.statuses}
              onChange={(value) => requestStatusChange(
                contact.contact_id,
                contact.lead_id ?? undefined,
                value,
              )}
            />
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={draft.opt_in_email} onChange={(event) =>
            setDraft({ ...draft, opt_in_email: event.target.checked })} />
          Acepta correos
        </label>
        <Button disabled={saving} onClick={() => void saveContact(contact)}>
          <Save className="mr-1 size-4" />Guardar en WhatsApp
        </Button>
      </div>
    );
  }

  const slaSummary = slaError ? (
          <p className="text-xs text-muted-foreground">SLA: {slaError}</p>
        ) : sla ? (
          <p className="text-sm text-muted-foreground">
            SLA 1.ª respuesta (≤{sla.summary.sla_minutes} min, {sla.filters.from} → {sla.filters.to}):
            {' '}promedio <strong>{sla.summary.avg_first_response_minutes} min</strong>
            {' · '}{sla.summary.sla_met_pct}% dentro de SLA
            {' · '}respondidos {sla.summary.answered_count}
            {' · '}sin respuesta {sla.summary.unanswered_open_count}
            {sla.by_advisor.length > 0 ? (
              <>
                <br />
                <span className="text-xs">
                  Por asesor:{' '}
                  {sla.by_advisor
                    .map((row) =>
                      `${row.advisor_label} ${row.avg_first_response_minutes} min (${row.sla_met_pct}%)`,
                    )
                    .join(' · ')}
                </span>
              </>
            ) : null}
          </p>
        ) : null;
  const reentries = <div className="space-y-3 border-t pt-4">
          <div>
            <h3 className="text-sm font-semibold">Revisión de reingresos</h3>
            <p className="text-xs text-muted-foreground">
              Reingresos que requieren decidir si abren un ciclo nuevo o conservan el anterior.
            </p>
          </div>
          {reviewEntryError && <AlertBanner variant="error">{reviewEntryError}</AlertBanner>}
          {reviewEntryLoading ? <TableShellSkeleton rows={5} cols={6} density="compact" /> : reviewEntries.length === 0 ?
            <EmptyState title="Sin conflictos comerciales" description="No hay captaciones pendientes de decisión." /> :
            <DataTable columns={reviewEntryColumns} data={reviewEntries}
              getRowId={(lead) => String(lead.id)} tableClassName="min-w-full" />}
          <Pagination
            page={reviewEntryPage}
            totalPages={Math.max(1, Math.ceil(reviewEntryTotal / PAGE_SIZE))}
            disabled={reviewEntryLoading}
            onPageChange={setReviewEntryPage}
            summary={`${reviewEntryTotal} en total`}
          />
        </div>;

  return <div className="space-y-6">
    <Dialog open={Boolean(saleReadyPrompt)} onOpenChange={(open) => {
      if (!open && !saleReadySaving) setSaleReadyPrompt(null);
    }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Completar datos para venta exitosa</DialogTitle>
          <DialogDescription>
            El estado no cambió. Completa lo faltante o cancela y sigue en el estado anterior.
          </DialogDescription>
        </DialogHeader>
        {saleReadyPrompt && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Falta:{' '}
              {saleReadyPrompt.missing
                .map((field) => SALE_MISSING_LABELS[field] ?? field)
                .join(', ')}
            </p>
            {saleReadyPrompt.missing.includes('categoria') && (
              <p className="text-sm text-muted-foreground">
                La categoría CA/EP del ciclo debe existir en la oportunidad; no se edita aquí.
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {([
                ['name', 'Nombre'],
                ['last_name', 'Apellido'],
                ['email', 'Email'],
                ['dni', 'DNI'],
              ] as const).map(([key, label]) => (
                <div key={key} className="space-y-1">
                  <Label>{label}</Label>
                  <Input
                    value={saleReadyPrompt[key]}
                    disabled={saleReadySaving}
                    onChange={(event) => setSaleReadyPrompt({
                      ...saleReadyPrompt,
                      [key]: event.target.value,
                    })}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button
            variant="outline"
            disabled={saleReadySaving}
            onClick={() => setSaleReadyPrompt(null)}
          >
            Cancelar
          </Button>
          <Button disabled={saleReadySaving} onClick={() => void completeSaleReadyAndRetry()}>
            Guardar y marcar venta
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={manualLeadOpen} onOpenChange={(open) => {
      if (manualLeadSaving) return;
      setManualLeadOpen(open);
      if (!open) {
        setManualLeadDraft(EMPTY_MANUAL_LEAD);
        setManualLeadExists(null);
      }
    }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Registrar lead</DialogTitle>
          <DialogDescription>
            Históricos, solo llamada u orgánicos sin chat. También puedes traer un lead que solo exista en Prospectia (maestro ONE).
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>Tipo</Label>
            <Select
              value={manualLeadDraft.source_key}
              onValueChange={(value) => setManualLeadDraft({
                ...manualLeadDraft,
                source_key: value as ManualLeadDraft['source_key'],
              })}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="manual_call">Llamada</SelectItem>
                <SelectItem value="manual_historical">Histórico</SelectItem>
                <SelectItem value="manual_organic">Orgánico</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Categoría</Label>
            <Select
              value={manualLeadDraft.categoria}
              onValueChange={(value) => setManualLeadDraft({
                ...manualLeadDraft,
                categoria: value as 'ca' | 'ep',
              })}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ep">EP</SelectItem>
                <SelectItem value="ca">CA</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {([
            ['name', 'Nombre'],
            ['last_name', 'Apellido'],
            ['phone', 'Teléfono'],
            ['email', 'Email'],
            ['dni', 'DNI'],
            ['curso', 'Curso / interés'],
          ] as const).map(([key, label]) => (
            <div key={key} className="space-y-1">
              <Label>{label}</Label>
              <Input
                value={manualLeadDraft[key]}
                disabled={manualLeadSaving}
                onChange={(event) => setManualLeadDraft({
                  ...manualLeadDraft,
                  [key]: event.target.value,
                })}
              />
            </div>
          ))}
        </div>
        {manualLeadExists && (
          <p className="text-sm text-muted-foreground">
            Ya existe el contacto #{manualLeadExists.contact_id}
            {manualLeadExists.lead_status_label ? ` · ${manualLeadExists.lead_status_label}` : ''}
            {manualLeadExists.assigned_user_label ? ` · ${manualLeadExists.assigned_user_label}` : ''}.
            Consulta su ciclo en la bandeja; no se creó un lead nuevo.
          </p>
        )}
        <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-end">
          <Button
            variant="outline"
            disabled={manualLeadSaving}
            onClick={() => setManualLeadOpen(false)}
          >
            Cancelar
          </Button>
          <Button
            variant="outline"
            disabled={manualLeadSaving}
            onClick={() => void importFromProspectia()}
          >
            Traer desde Prospectia
          </Button>
          <Button disabled={manualLeadSaving} onClick={() => void submitManualLead()}>
            Registrar en WA
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={paymentDialogCycle !== null} onOpenChange={open => { if (!open) setPaymentDialogCycle(null); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Asociar pago</DialogTitle>
          <DialogDescription>Selecciona la operación de Treasury para el ciclo #{paymentDialogCycle}.</DialogDescription>
        </DialogHeader>
        {paymentDialogCycle !== null && <AssociatePaymentPanel initialCycleId={String(paymentDialogCycle)} fixedCycle />}
      </DialogContent>
    </Dialog>
    <PageHeader
      title="CRM Educación"
      actions={<>
        {tab !== 'cola' && <Button variant="outline" onClick={() => setTab('cola')}>Volver al CRM</Button>}
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button type="button" variant="outline">
            <Ellipsis className="size-4" aria-hidden="true" /> Herramientas del CRM
          </Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {CRM_UTILITIES.map(id => <DropdownMenuItem key={id} onSelect={() => setTab(id)}>{CRM_TOOL_LABELS[id]}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
      </>}
    />
    {tab !== 'cola' && <h2 className="text-xl font-semibold">{CRM_TOOL_LABELS[tab]}</h2>}
    <div className="flex flex-wrap items-end gap-3">
      <div className="w-56 space-y-1">
        <Label>Categoría</Label>
        <Select value={categoria} onValueChange={changeCategoria}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            {CATEGORY_SCOPES.map((item) => <SelectItem key={item} value={item}>
              {CATEGORY_SCOPE_LABELS[item]}
            </SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <Button variant="outline" onClick={() => {
        setManualLeadExists(null);
        setManualLeadDraft(EMPTY_MANUAL_LEAD);
        setManualLeadOpen(true);
      }}>
        <Plus className="mr-1 size-4" />Registrar lead
      </Button>
    </div>
    <Tabs value={tab} onValueChange={(value) => setTab(value)}>
      <TabsContent value="bandeja" className="space-y-4">
        <CrmEducacionBandejaPanel
          categoria={categoria}
          onAssociatePayment={(waCycleId) => {
            setPaymentCyclePrefill(String(waCycleId));
            setTab('payments');
          }}
        />
      </TabsContent>
      <TabsContent value="cola" className="space-y-4">
        <CrmEducacionColaPanel categoria={categoria} onAssociatePayment={setPaymentDialogCycle} onOpenLinks={() => setTab('links')}
          onTeamWorkChange={setTeamWork} teamWorkContent={<div className="space-y-4">
            <h3 className="font-semibold">Tiempos de primera respuesta en WhatsApp</h3>
            {slaSummary}
            <Button disabled={distributing} onClick={() => void distributeLeads()}>
              {distributing ? 'Asignando…' : 'Asignar automáticamente en WhatsApp'}
            </Button>
            {reentries}
          </div>} />
      </TabsContent>
      <TabsContent value="contacts" className="space-y-4">
        {contactError && <AlertBanner variant="error">{contactError}</AlertBanner>}
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label>Buscar</Label>
            <Input value={contactQ} placeholder="Nombre, @usuario, BSUID, teléfono…" className="w-64"
              onChange={(event) => { setContactQ(event.target.value); setContactPage(1); }} />
          </div>
          <div className="space-y-1">
            <Label>Segmento</Label>
            <Select value={segment || '__all__'} onValueChange={(value) => {
              setSegment(value === '__all__' ? '' : value);
              setContactPage(1);
            }}>
              <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Todos</SelectItem>
                {segmentOptions.map((slug) => <SelectItem key={slug} value={slug}>
                  {segments.find((item) => item.slug === slug)?.label ?? slug}
                </SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Atributo</Label>
            <Select value={attrKey || '__none__'} onValueChange={(value) => {
              setAttrKey(value === '__none__' ? '' : value);
              setContactPage(1);
            }}>
              <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Ninguno</SelectItem>
                {attrOptions.map((slug) => <SelectItem key={slug} value={slug}>
                  {areaAttributes.find((item) => item.slug === slug)?.label ?? slug}
                </SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {attrKey && <div className="space-y-1">
            <Label>Valor</Label>
            <Input value={attrValue} className="w-40" onChange={(event) => {
              setAttrValue(event.target.value);
              setContactPage(1);
            }} />
          </div>}
          <Button variant="secondary" disabled={exporting || !contactTotal}
            onClick={() => void exportContacts()}>
            <Download className="mr-1 size-4" />
            {exporting ? 'Exportando…' : 'Exportar Excel'}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline"><Columns3 className="mr-1 size-4" />Columnas</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="max-h-80 overflow-y-auto">
              <DropdownMenuLabel>Columnas fijas</DropdownMenuLabel>
              {FIXED_COLUMNS.map(([key, label]) => <DropdownMenuCheckboxItem
                key={key}
                checked={key === 'categoria' || visible.has(key)}
                disabled={key === 'categoria' || key === 'name'}
                onCheckedChange={() => toggleColumn(key)}
                onSelect={(event) => event.preventDefault()}
              >{label}</DropdownMenuCheckboxItem>)}
              <DropdownMenuLabel>Atributos WhatsApp</DropdownMenuLabel>
              {areaAttributes.map((definition) => {
                const key = `attr:${definition.slug}`;
                return <DropdownMenuCheckboxItem
                  key={key}
                  checked={visible.has(key) || visible.has(`attr:${definition.area}:${definition.slug}`)}
                  onCheckedChange={() => toggleColumn(key)}
                  onSelect={(event) => event.preventDefault()}
                >{definition.label}</DropdownMenuCheckboxItem>;
              })}
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="text-sm text-muted-foreground">{contactTotal} contactos</span>
        </div>
        {contactLoading ? <TableShellSkeleton rows={8} cols={7} density="compact" /> : contacts.length === 0 ?
          <EmptyState title="Sin contactos" description="No hay contactos para estos filtros." /> :
          <DataTable
            columns={contactColumns}
            data={contacts}
            getRowId={(contact) => String(contact.contact_id)}
            onRowClick={openContact}
            isRowExpanded={(contact) => expandedId === contact.contact_id}
            renderExpandedRow={renderContactEditor}
          />}
        <Pagination
          page={contactPage}
          totalPages={Math.max(1, Math.ceil(contactTotal / contactPageSize))}
          disabled={contactLoading}
          onPageChange={setContactPage}
          summary={`${contactTotal} en total`}
          pageSize={contactPageSize}
          pageSizeOptions={[...PAGE_SIZE_OPTIONS]}
          onPageSizeChange={(size) => {
            setContactPageSize(size);
            setContactPage(1);
          }}
          showWhenSinglePage
        />
      </TabsContent>
      <TabsContent value="opportunities" className="space-y-4">
        {cycleError && <AlertBanner variant="error">{cycleError}</AlertBanner>}
        {slaSummary}
        <div className="flex flex-wrap items-center gap-2">
          {([
            ['open', 'Abiertas', cycleCounts.open],
            ['closed', 'Cerradas', cycleCounts.closed],
            ['review', 'Requieren revisión', cycleCounts.review + reviewEntryTotal],
            ['unassigned', 'Sin asignar', cycleCounts.unassigned],
            ['stale', 'Sin gestión 3d', cycleCounts.stale ?? 0],
            ['solo_contacto', 'Solo contacto', cycleCounts.solo_contacto ?? 0],
          ] as const).map(([key, label, count]) => <Button key={key}
            size="sm" variant={opportunityView === key ? 'default' : 'outline'}
            onClick={() => { setOpportunityView(key); setCyclePage(1); setReviewEntryPage(1); }}>
            {label}<Badge variant={(key === 'review' || key === 'unassigned' || key === 'stale') && count > 0 ? 'destructive' : 'secondary'}
              className="ml-2">{count}</Badge>
          </Button>)}
        </div>
        <p className="text-xs text-muted-foreground">
          Cada fila representa un ciclo comercial. Las captaciones alimentan el origen reciente;
          los conflictos de reingreso se resuelven por separado dentro de Requieren revisión.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label>Buscar</Label>
            <Input value={opportunityQ} placeholder="Contacto, @usuario, teléfono, fuente…" className="w-72"
              onChange={(event) => { setOpportunityQ(event.target.value); setCyclePage(1); setReviewEntryPage(1); }} />
          </div>
          <div className="space-y-1">
            <Label>Canal</Label>
            <Select value={channel || '__all__'} onValueChange={(value) => {
              setChannel(value === '__all__' ? '' : value);
              setCyclePage(1); setReviewEntryPage(1);
            }}>
              <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Todos los canales</SelectItem>
                {Object.entries(CHANNEL_LABELS).map(([value, label]) =>
                  <SelectItem key={value} value={value}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {(opportunityView === 'open' || opportunityView === 'unassigned') && <Button disabled={distributing}
            onClick={() => void distributeLeads()}>
            <UsersRound className="mr-1 size-4" />
            {distributing ? 'Asignando…' : 'Asignar automáticamente'}
          </Button>}
          <Button variant="outline"
            disabled={ingestingProspectia || prospectiaIngest.running || !prospectiaIngest.enabled}
            onClick={() => void ingestProspectia()}>
            {ingestingProspectia || prospectiaIngest.running
              ? 'Ingestando…'
              : 'Ingestar Prospectia'}
          </Button>
          {prospectiaIngest.lastRunAt && !prospectiaIngest.running && (
            <span className="text-sm text-muted-foreground">
              Última ingesta: {formatDate(prospectiaIngest.lastRunAt)}
              {prospectiaIngest.lastRunCreated
                ? ` (+${prospectiaIngest.lastRunCreated})`
                : ''}
            </span>
          )}
          <span className="text-sm text-muted-foreground">
            {cycleTotal} oportunidades
            {opportunityView === 'solo_contacto' && nativeSoloTotal > 0
              ? ` · ${nativeSoloTotal} Prospectia ONE`
              : ''}
          </span>
        </div>
        {opportunityView === 'review' && <div className="space-y-2">
          <h3 className="text-sm font-semibold">Asesor por confirmar</h3>
          {cycleLoading ? <TableShellSkeleton rows={5} cols={7} density="compact" /> : cycles.length === 0 ?
            <EmptyState title="Sin asesores por confirmar" description="No hay ciclos pendientes de confirmación." /> :
            <DataTable columns={cycleColumns} data={cycles}
              getRowId={(cycle) => String(cycle.id)} tableClassName="min-w-full" />}
        </div>}
        {opportunityView !== 'review' && (cycleLoading ? <TableShellSkeleton rows={8} cols={7} density="compact" /> : cycles.length === 0 ?
          <EmptyState title="Sin oportunidades WA" description="No hay ciclos comerciales para estos filtros." /> :
          <DataTable columns={cycleColumns} data={cycles}
            getRowId={(cycle) => String(cycle.id)} tableClassName="min-w-full" />)}
        {opportunityView === 'solo_contacto' && nativeSoloContacto.length > 0 && (
          <div className="space-y-2 border-t pt-4">
            <h3 className="text-sm font-semibold">Prospectia · solo contacto</h3>
            <p className="text-xs text-muted-foreground">
              Sin conversación en Prospectia (Chatwoot). Independiente de mali-whatsapp.
            </p>
            <DataTable
              columns={[
                { id: 'when', header: 'Fecha', cell: ({ row }) => formatDate(row.original.first_seen_at) },
                { id: 'name', header: 'Contacto', cell: ({ row }) =>
                  `${row.original.contacts?.name ?? ''} ${row.original.contacts?.last_name ?? ''}`.trim()
                  || row.original.contacts?.phone || '—' },
                { id: 'interest', header: 'Interés', cell: ({ row }) => row.original.interest_course || '—' },
                { id: 'status', header: 'Estado Prospectia', cell: ({ row }) => row.original.prospectia_status || '—' },
                { id: 'source', header: 'Fuente', cell: ({ row }) => (
                  <span className="inline-flex flex-wrap items-center gap-1">
                    <span>{row.original.source_label || 'Prospectia'}</span>
                    {row.original.prospectia_inbox
                      ? <Badge variant="secondary">{row.original.prospectia_inbox}</Badge>
                      : null}
                    {row.original.from_meta ? <Badge variant="secondary">Meta</Badge> : null}
                    <Badge variant="outline">Solo contacto</Badge>
                    {row.original.linked_wa ? <Badge variant="outline">Mali WA</Badge> : null}
                  </span>
                ) },
                { id: 'advisor', header: 'Asesor', cell: ({ row }) => row.original.assigned_user_label || '—' },
              ]}
              data={nativeSoloContacto}
              getRowId={(row) => row.id}
              tableClassName="min-w-full"
            />
          </div>
        )}
        <Pagination
          page={cyclePage}
          totalPages={Math.max(1, Math.ceil(cycleTotal / cyclePageSize))}
          disabled={cycleLoading}
          onPageChange={setCyclePage}
          summary={`${cycleTotal} en total`}
          pageSize={cyclePageSize}
          pageSizeOptions={[...PAGE_SIZE_OPTIONS]}
          onPageSizeChange={(size) => {
            setCyclePageSize(size);
            setCyclePage(1);
          }}
          showWhenSinglePage
        />
        {opportunityView === 'review' && reentries}
      </TabsContent>
      <TabsContent value="links" className="space-y-4">
        {tab === 'links' && <CrmEducacionWaLinksPanel />}
      </TabsContent>

      <TabsContent value="activities" className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Lateral Llamadas Anura (también en timeline de Bandeja). Copiar solo `+51…`.
          Match a Persona/Opportunity ONE (y ciclo WA si binding); unmatched visible, no abre ciclo solo.
        </p>
        <ActivityPanel />
      </TabsContent>
      <TabsContent value="payments" className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Post-venta Caja: validar CRM↔Treasury y boleteo. Flujo Venta desde ficha (`venta_exitosa`).
          Desde la ficha del ciclo puedes abrir la asociación con el ciclo seleccionado.
        </p>
        <AssociatePaymentPanel initialCycleId={paymentCyclePrefill} />
        <CajaPaymentPanel />
        <BillingPanel />
      </TabsContent>
      <TabsContent value="tools" className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Ingesta y captaciones. Etapas ONE en Bandeja; etapas WA en mali-whatsapp (UX estable / facade).
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={ingestingProspectia || prospectiaIngest.running || !prospectiaIngest.enabled}
            onClick={() => void ingestProspectia()}
          >
            {ingestingProspectia || prospectiaIngest.running ? 'Ingesta Prospectia…' : 'Ingestar Prospectia'}
          </Button>

        </div>
        {prospectiaIngest.lastRunAt && !prospectiaIngest.running && (
          <p className="text-xs text-muted-foreground">
            Última ingesta Prospectia: {formatDate(prospectiaIngest.lastRunAt)}
            {prospectiaIngest.lastRunCreated ? ` (+${prospectiaIngest.lastRunCreated})` : ''}
          </p>
        )}
        <div className="space-y-2 border-t border-border pt-4">
          <h3 className="text-sm font-medium">Historial de captaciones</h3>
          <p className="text-xs text-muted-foreground">
            Orígenes/entradas (lateral de herramientas). Operación comercial: Bandeja.
          </p>
          <HistorialLeadsPanel categoria={categoria} />
        </div>
      </TabsContent>
      <TabsContent value="campaigns">
        <EmptyState title="Campañas próximamente" description="Esta sección estará disponible cuando termine su configuración." />
      </TabsContent>
    </Tabs>
  </div>;
}

type HistorialRow = {
  id: string;
  first_seen_at: string;
  channel: string;
  source_label: string | null;
  from_meta?: boolean;
  prospectia_inbox?: string | null;
  has_prospectia_chat?: boolean;
  linked_wa?: boolean;
  classification: string | null;
  assigned_user_label: string | null;
  contacts: { name: string | null; last_name: string | null; phone?: string | null };
  origin: 'wa' | 'one';
};

function HistorialLeadsPanel({ categoria }: { categoria: EducationCategoryScope }) {
  const toast = useToast();
  const [items, setItems] = useState<HistorialRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void Promise.all([
      api.listCrmEducationLeads({ categoria, view: 'recent', page, limit: PAGE_SIZE }),
      api.listCrmEducationOpportunities({
        categoria, channel: 'prospectia', view: 'all', page: 1, limit: PAGE_SIZE,
      }).catch(() => ({ items: [], total: 0, page: 1, limit: PAGE_SIZE, pages: 1 })),
    ])
      .then(([wa, one]) => {
        if (cancelled) return;
        const waRows: HistorialRow[] = wa.items.map((row) => ({
          id: `wa-${row.id}`,
          first_seen_at: row.first_seen_at,
          channel: row.channel,
          source_label: row.source_label,
          classification: row.classification,
          assigned_user_label: row.assigned_user_label,
          contacts: {
            name: row.contacts?.name ?? null,
            last_name: row.contacts?.last_name ?? null,
            phone: row.contacts?.phone,
          },
          origin: 'wa',
        }));
        const oneRows: HistorialRow[] = page === 1
          ? one.items.map((row) => ({
              id: `one-${row.id}`,
              first_seen_at: row.first_seen_at,
              channel: row.channel,
              source_label: row.source_label,
              from_meta: row.from_meta,
              prospectia_inbox: row.prospectia_inbox ?? null,
              has_prospectia_chat: row.has_prospectia_chat ?? row.came_with_inbound,
              linked_wa: row.linked_wa ?? row.wa_cycle_id != null,
              classification: row.classification,
              assigned_user_label: row.assigned_user_label,
              contacts: row.contacts,
              origin: 'one',
            }))
          : [];
        const merged = [...oneRows, ...waRows].sort(
          (a, b) => new Date(b.first_seen_at).getTime() - new Date(a.first_seen_at).getTime(),
        );
        setItems(merged);
        setTotal(wa.total + (page === 1 ? one.total : 0));
      })
      .catch((error) => {
        if (!cancelled) toast.error(error instanceof Error ? error.message : 'Error al cargar historial');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [categoria, page, toast]);

  if (loading) return <TableShellSkeleton rows={8} cols={6} density="compact" />;
  if (!items.length) {
    return <EmptyState title="Sin captaciones" description="No hay entradas recientes." />;
  }
  return <div className="space-y-3">
    <DataTable
      columns={[
        { id: 'when', header: 'Fecha', cell: ({ row }) => formatDate(row.original.first_seen_at) },
        { id: 'name', header: 'Contacto', cell: ({ row }) =>
          `${row.original.contacts?.name ?? ''} ${row.original.contacts?.last_name ?? ''}`.trim()
          || row.original.contacts?.phone || '—' },
        { id: 'channel', header: 'Canal', cell: ({ row }) => (
          <span className="inline-flex flex-wrap items-center gap-1">
            <span>{CHANNEL_LABELS[row.original.channel] ?? row.original.channel}</span>
            {row.original.prospectia_inbox
              ? <Badge variant="secondary">{row.original.prospectia_inbox}</Badge>
              : null}
            {row.original.from_meta ? <Badge variant="secondary">Meta</Badge> : null}
            {row.original.origin === 'one' && row.original.has_prospectia_chat === false
              ? <Badge variant="outline">Solo contacto</Badge>
              : null}
            {row.original.origin === 'one' && row.original.has_prospectia_chat
              ? <Badge variant="outline">Con chat</Badge>
              : null}
            {row.original.linked_wa ? <Badge variant="outline">Mali WA</Badge> : null}
          </span>
        ) },
        { id: 'source', header: 'Fuente', cell: ({ row }) =>
          row.original.source_label
          || (row.original.origin === 'one' ? 'Prospectia' : '—') },
        { id: 'class', header: 'Clasificación', cell: ({ row }) =>
          row.original.origin === 'one'
            ? (row.original.has_prospectia_chat ? 'con_chat' : 'solo_contacto')
            : (row.original.classification || '—') },
        { id: 'advisor', header: 'Asesor', cell: ({ row }) => row.original.assigned_user_label || '—' },
      ]}
      data={items}
      getRowId={(row) => row.id}
      tableClassName="min-w-full"
    />
    <Pagination
      page={page}
      totalPages={Math.max(1, Math.ceil(Math.max(total, 1) / PAGE_SIZE))}
      onPageChange={setPage}
      summary={`${total} en total`}
    />
  </div>;
}

const PAYMENT_PROVIDERS = [
  { id: 'all', label: 'Todas las fuentes' },
  { id: 'niubiz', label: 'Niubiz' },
  { id: 'paycash', label: 'PagoEfectivo' },
  { id: 'mercadopago', label: 'Mercado Pago' },
] as const;

function AssociatePaymentPanel({
  initialCycleId = '', fixedCycle = false,
}: {
  initialCycleId?: string; fixedCycle?: boolean;
}) {
  const toast = useToast();
  const [cycleId, setCycleId] = useState(initialCycleId);
  const [provider, setProvider] = useState('all');
  const [code, setCode] = useState('');
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hits, setHits] = useState<Array<{
    provider: string; transactionCode: string; amount: number; currency: string; status: string;
    settlementKind?: 'positive' | 'authorized' | 'in_progress' | 'negative' | 'unknown';
    customerName: string | null; customerEmail: string | null;
  }>>([]);

  useEffect(() => {
    if (initialCycleId) setCycleId(initialCycleId);
  }, [initialCycleId]);

  async function lookup() {
    setBusy(true);
    setSelectedCode(null);
    try {
      const data = await api.lookupCrmEducationPayment(code.trim(), provider);
      setHits(data.hits);
      if (!data.hits.length) toast.error('Sin coincidencias');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Error al buscar');
    } finally {
      setBusy(false);
    }
  }

  async function associate() {
    const waCycleId = Number(cycleId);
    const transactionCode = selectedCode || code.trim();
    if (!Number.isInteger(waCycleId) || waCycleId < 1) {
      toast.error('Indica el ID de oportunidad (ciclo WA)');
      return;
    }
    if (!transactionCode) {
      toast.error('Elige una coincidencia o escribe el código');
      return;
    }
    setBusy(true);
    try {
      const result = await api.associateCrmEducationPayment({
        waCycleId,
        transactionCode,
      }) as { closesCycle?: boolean };
      toast.success(
        result?.closesCycle === false
          ? 'Código asociado (pendiente confirmación). El ciclo no se cierra desde aquí.'
          : selectedHit?.settlementKind === 'authorized'
            ? 'Código asociado. Ciclo puede cerrar en WA; Caja valida la liquidación.'
            : 'Código asociado a la venta',
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo asociar');
    } finally {
      setBusy(false);
    }
  }

  const selectedHit = hits.find((h) => h.transactionCode === selectedCode);
  const selectedBlocked = selectedHit?.settlementKind === 'negative';

  return <div className="max-w-xl space-y-4 rounded-md border p-4">
    {!fixedCycle && <>
      <p className="text-sm font-medium">Asociar pago a oportunidad</p>
      <div className="space-y-1">
        <Label>ID oportunidad (ciclo WA)</Label>
        <Input value={cycleId} onChange={(e) => setCycleId(e.target.value)} placeholder="Ej. 1234" />
      </div>
    </>}
    <div className="space-y-1">
      <Label>Fuente</Label>
      <Select value={provider} onValueChange={setProvider}>
        <SelectTrigger><SelectValue /></SelectTrigger>
        <SelectContent>
          {PAYMENT_PROVIDERS.map((p) =>
            <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
    <div className="space-y-1">
      <Label>Código / pedido / CIP (primeros dígitos)</Label>
      <Input value={code} onChange={(e) => setCode(e.target.value)}
        placeholder="Escribe ≥4 caracteres" onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); void lookup(); }
        }} />
    </div>
    <div className="flex gap-2">
      <Button type="button" variant="outline" disabled={busy || code.trim().length < 4} onClick={() => void lookup()}>
        Buscar
      </Button>
      <Button type="button"
        disabled={busy || selectedBlocked || (!selectedCode && code.trim().length < 4) || !cycleId}
        onClick={() => void associate()}>
        Asociar a oportunidad
      </Button>
    </div>
    {hits.length > 0 && <div className="max-h-56 space-y-2 overflow-y-auto">
      {hits.map((hit) => {
        const active = selectedCode === hit.transactionCode;
        const blocked = hit.settlementKind === 'negative';
        const authorized = hit.settlementKind === 'authorized';
        const pending = hit.settlementKind === 'in_progress' || hit.settlementKind === 'unknown';
        return <button key={`${hit.provider}-${hit.transactionCode}`} type="button"
          disabled={blocked}
          className={`w-full rounded-md border px-3 py-2 text-left text-sm ${
            blocked ? 'cursor-not-allowed opacity-60'
              : active ? 'border-primary bg-primary/5' : 'hover:bg-muted/40'
          }`}
          onClick={() => {
            if (blocked) return;
            setSelectedCode(hit.transactionCode);
            setCode(hit.transactionCode);
          }}>
          <span className="flex flex-wrap items-center gap-2 font-medium">
            <span>{hit.provider} · {hit.transactionCode}</span>
            <TreasuryStatusBadge status={hit.status} />
          </span>
          <span className="mt-0.5 block text-muted-foreground">
            {hit.amount} {hit.currency}
            {hit.customerName ? ` · ${hit.customerName}` : ''}
            {hit.customerEmail ? ` · ${hit.customerEmail}` : ''}
            {blocked ? ' · No asociable'
              : authorized ? ' · Asocia y cierra; Caja valida liquidación'
              : pending ? ' · Se asocia sin cerrar el ciclo' : ''}
          </span>
        </button>;
      })}
    </div>}
    {selectedHit?.settlementKind === 'authorized' ? (
      <p className="text-sm text-muted-foreground">
        Autorizada/en liquidación: se asocia, el ciclo puede cerrar en WA y queda observación para que Caja confirme.
      </p>
    ) : null}
    {selectedHit && (selectedHit.settlementKind === 'in_progress' || selectedHit.settlementKind === 'unknown') ? (
      <p className="text-sm text-muted-foreground">
        Cobro aún no pagado (p. ej. Por pagar): se asociará con observación; el ciclo no cierra hasta confirmación.
      </p>
    ) : null}
  </div>;
}

const ACTIVITY_RESULT_LABELS: Record<string, string> = {
  reached: 'Contestada',
  attempted: 'Cancelada',
  no_answer: 'Sin respuesta',
  left_voicemail: 'Buzón',
  bounced: 'Rebotado',
  other: 'Otro',
};

function formatDurationHms(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return '—';
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatAnuraWhen(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

function anuraDirectionBadge(direction: string) {
  const inbound = direction === 'inbound';
  return (
    <Badge
      variant="outline"
      className={inbound
        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
        : 'border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-400'}
    >
      {inbound ? 'Entrante' : 'Saliente'}
    </Badge>
  );
}

function anuraStatusBadge(result: string) {
  const label = ACTIVITY_RESULT_LABELS[result] ?? result;
  if (result === 'reached') {
    return (
      <Badge className="border-transparent bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
        {label}
      </Badge>
    );
  }
  if (result === 'attempted' || result === 'bounced') {
    return <Badge variant="destructive">{label}</Badge>;
  }
  if (result === 'no_answer') {
    return (
      <Badge className="border-transparent bg-amber-500/15 text-amber-800 dark:text-amber-400">
        {label}
      </Badge>
    );
  }
  return <Badge variant="secondary">{label}</Badge>;
}

type AnuraActivityRow = {
  id: string;
  result: string;
  occurredAt: string;
  notes: string | null;
  waCycleId: number | null;
  externalRef: string | null;
  direction: string;
  contactName: string | null;
  phone: string | null;
  agentName: string | null;
  durationSeconds: number | null;
  originLabel: string | null;
  originNumber: string | null;
  destinationLabel: string | null;
  destinationNumber: string | null;
  payload: unknown;
  summary: string;
};

function isPeruMobileDisplay(value: string | null | undefined): boolean {
  return Boolean(value?.trim().startsWith('+51'));
}

function AnuraPhoneCell({
  value,
  label,
  className,
}: {
  value: string | null | undefined;
  label: string;
  className?: string;
}) {
  if (isPeruMobileDisplay(value)) {
    return <CopyableValue value={value} label={label} className={className} />;
  }
  return (
    <span className={`whitespace-nowrap font-mono text-xs tabular-nums ${className ?? ''}`.trim()}>
      {value?.trim() || '—'}
    </span>
  );
}

/** Webhooks guardan { ...cdr } o { cdr: {...} } (ver fieldsFromPayload en la API). */
function anuraDisposition(payload: unknown): string | null {
  const raw = payload as { status?: unknown; disposition?: unknown; cdr?: { status?: unknown; disposition?: unknown } } | null;
  const value = raw?.cdr?.status ?? raw?.cdr?.disposition ?? raw?.status ?? raw?.disposition;
  return value == null ? null : String(value);
}

function AnuraCallDetail({ row }: { row: AnuraActivityRow }) {
  const payloadText = row.payload == null
    ? null
    : (() => {
        try {
          return JSON.stringify(row.payload, null, 2);
        } catch {
          return String(row.payload);
        }
      })();

  return (
    <div className="space-y-3 border-t border-border bg-muted/10 px-4 py-3 text-sm">
      <div>
        <div className="text-xs font-medium text-muted-foreground">Resumen</div>
        <p className="mt-0.5">{row.summary || '—'}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <div className="text-xs font-medium text-muted-foreground">Persona CRM</div>
          <div className="mt-0.5">{row.contactName || '—'}</div>
          <AnuraPhoneCell value={row.phone} label="Teléfono CRM" className="mt-0.5" />
        </div>
        <div>
          <div className="text-xs font-medium text-muted-foreground">Núm origen</div>
          <AnuraPhoneCell value={row.originNumber} label="Núm origen" className="mt-0.5" />
        </div>
        <div>
          <div className="text-xs font-medium text-muted-foreground">Núm destino</div>
          <AnuraPhoneCell value={row.destinationNumber} label="Núm destino" className="mt-0.5" />
        </div>
        <div>
          <div className="text-xs font-medium text-muted-foreground">Ciclo WA</div>
          <div className="mt-0.5 font-mono text-xs">{row.waCycleId ?? 'Sin ciclo'}</div>
        </div>
        <div>
          <div className="text-xs font-medium text-muted-foreground">CDR / externalRef</div>
          <div className="mt-0.5 break-all font-mono text-xs">{row.externalRef || '—'}</div>
        </div>
        <div>
          <div className="text-xs font-medium text-muted-foreground">Estado Anura</div>
          <div className="mt-0.5">{label(ANURA_DISPOSITION_LABELS, anuraDisposition(row.payload)) || '—'}</div>
        </div>
        <div>
          <div className="text-xs font-medium text-muted-foreground">Notas</div>
          <div className="mt-0.5 text-xs text-muted-foreground">{row.notes || '—'}</div>
        </div>
      </div>
      <div>
        <div className="text-xs font-medium text-muted-foreground">Payload Anura</div>
        {payloadText ? (
          <pre className="mt-1 max-h-64 overflow-auto rounded-md border border-border bg-background p-3 font-mono text-[11px] leading-relaxed">
            {payloadText}
          </pre>
        ) : (
          <p className="mt-0.5 text-xs text-muted-foreground">Sin payload guardado (fila antigua o solo nota).</p>
        )}
      </div>
    </div>
  );
}

function ActivityPanel() {
  const toast = useToast();
  const [cycleId, setCycleId] = useState('');
  const [channel, setChannel] = useState('call');
  const [result, setResult] = useState('attempted');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<Array<{
    id: string; channel: string; result: string; occurredAt: string; notes: string | null;
    waCycleId?: number | null; externalRef?: string | null; direction?: string | null;
  }>>([]);
  const [anuraRecent, setAnuraRecent] = useState<AnuraActivityRow[]>([]);
  const [anuraPage, setAnuraPage] = useState(1);
  const [anuraPages, setAnuraPages] = useState(0);
  const [anuraTotal, setAnuraTotal] = useState(0);
  const [anuraExpandedId, setAnuraExpandedId] = useState<string | null>(null);
  const anuraPageSize = 25;
  const [busy, setBusy] = useState(false);
  const [anuraEnabled, setAnuraEnabled] = useState(false);
  const [anuraNote, setAnuraNote] = useState('');

  const anuraColumns = useMemo<ColumnDef<AnuraActivityRow>[]>(() => [
    {
      id: 'when',
      header: 'Fecha',
      cell: ({ row }) => (
        <span className="whitespace-nowrap font-mono text-xs tabular-nums">
          {formatAnuraWhen(row.original.occurredAt)}
        </span>
      ),
    },
    {
      id: 'direction',
      header: 'Dirección',
      cell: ({ row }) => anuraDirectionBadge(row.original.direction),
    },
    {
      id: 'origin',
      header: 'Origen',
      cell: ({ row }) => (
        <span className="font-medium">{row.original.originLabel || '—'}</span>
      ),
    },
    {
      id: 'originNumber',
      header: 'Núm origen',
      cell: ({ row }) => (
        <AnuraPhoneCell
          value={row.original.originNumber}
          label="Núm origen"
          className="whitespace-nowrap"
        />
      ),
    },
    {
      id: 'destination',
      header: 'Destino',
      cell: ({ row }) => (
        <span className="font-medium">{row.original.destinationLabel || '—'}</span>
      ),
    },
    {
      id: 'destinationNumber',
      header: 'Núm destino',
      cell: ({ row }) => (
        <AnuraPhoneCell
          value={row.original.destinationNumber}
          label="Núm destino"
          className="whitespace-nowrap"
        />
      ),
    },
    {
      id: 'status',
      header: 'Estado',
      cell: ({ row }) => anuraStatusBadge(row.original.result),
    },
    {
      id: 'duration',
      header: 'Duración',
      cell: ({ row }) => (
        <span className="whitespace-nowrap font-mono text-xs tabular-nums">
          {formatDurationHms(row.original.durationSeconds)}
        </span>
      ),
    },
    {
      id: 'agent',
      header: 'Asesor',
      cell: ({ row }) => (
        <span className="text-sm">{row.original.agentName || '—'}</span>
      ),
    },
  ], []);

  async function loadAnuraRecent(page = anuraPage) {
    try {
      const data = await api.listAnuraActivitiesRecent({ page, pageSize: anuraPageSize });
      setAnuraPage(data.page);
      setAnuraPages(data.pages);
      setAnuraTotal(data.total);
      setAnuraRecent(data.items.map((row) => ({
        id: row.id,
        result: row.result,
        occurredAt: row.occurredAt,
        notes: row.notes,
        waCycleId: row.waCycleId,
        externalRef: row.externalRef,
        direction: row.direction,
        contactName: row.contactName ?? null,
        phone: row.phone ?? null,
        agentName: row.agentName ?? null,
        durationSeconds: row.durationSeconds ?? null,
        originLabel: row.originLabel ?? null,
        originNumber: row.originNumber ?? null,
        destinationLabel: row.destinationLabel ?? null,
        destinationNumber: row.destinationNumber ?? null,
        payload: row.payload ?? null,
        summary: row.summary
          || `${row.agentName || 'Un asesor'} llamó · ${ACTIVITY_RESULT_LABELS[row.result] ?? row.result}`,
      })));
    } catch {
      setAnuraRecent([]);
      setAnuraTotal(0);
      setAnuraPages(0);
      setAnuraExpandedId(null);
    }
  }

  useEffect(() => {
    void api.getAnuraContractSpike()
      .then((data) => {
        setAnuraNote(data.note);
        setAnuraEnabled(Boolean(data.runtime?.enabled));
      })
      .catch(() => setAnuraNote(''));
  }, []);

  useEffect(() => {
    setAnuraExpandedId(null);
    void loadAnuraRecent(anuraPage);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al cambiar página
  }, [anuraPage]);

  async function load() {
    const waCycleId = Number(cycleId);
    if (!Number.isInteger(waCycleId) || waCycleId < 1) {
      toast.error('Indica el ID de ciclo WA');
      return;
    }
    setBusy(true);
    try {
      const data = await api.listCrmEducationActivities(waCycleId);
      setItems(data);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Error al cargar');
    } finally {
      setBusy(false);
    }
  }

  async function create() {
    const waCycleId = Number(cycleId);
    if (!Number.isInteger(waCycleId) || waCycleId < 1) {
      toast.error('Indica el ID de ciclo WA');
      return;
    }
    setBusy(true);
    try {
      await api.createCrmEducationActivity({
        waCycleId,
        channel,
        result,
        occurredAt: new Date().toISOString(),
        notes: notes.trim() || undefined,
      });
      toast.success('Actividad registrada');
      setNotes('');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo registrar');
    } finally {
      setBusy(false);
    }
  }

  async function importAnura() {
    setBusy(true);
    try {
      const resultImport = await api.importAnuraActivities({ hours: 24, limit: 2000 });
      if (!resultImport.started) {
        toast.error('Import Anura ya en curso');
        return;
      }
      toast.success(`Anura: ${resultImport.created} nuevas · ${resultImport.skipped} omitidas · ${resultImport.unmatched} sin ciclo`);
      if (anuraPage === 1) await loadAnuraRecent(1);
      else setAnuraPage(1);
      const firstCycle = resultImport.items?.[0]?.waCycleId;
      if (firstCycle) setCycleId(String(firstCycle));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo importar Anura');
    } finally {
      setBusy(false);
    }
  }

  return <div className="space-y-6">
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">Llamadas Anura</h3>
        <Button type="button" variant="outline" size="sm" disabled={busy || !anuraEnabled}
          onClick={() => void importAnura()}>
          Importar 24h
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={busy}
          onClick={() => void loadAnuraRecent(anuraPage)}>
          Actualizar
        </Button>
        {!anuraEnabled && (
          <span className="text-xs text-muted-foreground">Falta ANURA_REFRESH_TOKEN</span>
        )}
      </div>
      {anuraNote && <p className="text-xs text-muted-foreground">{anuraNote}</p>}
      {anuraRecent.length === 0
        ? <EmptyState title="Sin llamadas Anura" description="Importa las últimas 24 h o espera nuevos CDRs." />
        : <>
            <DataTable
              columns={anuraColumns}
              data={anuraRecent}
              getRowId={(row) => row.id}
              tableClassName="min-w-full"
              onRowClick={(row) => setAnuraExpandedId((current) =>
                current === row.id ? null : row.id)}
              isRowExpanded={(row) => anuraExpandedId === row.id}
              renderExpandedRow={(row) => <AnuraCallDetail row={row} />}
              footer={
                <Pagination
                  page={anuraPage}
                  totalPages={Math.max(1, anuraPages)}
                  disabled={busy}
                  onPageChange={setAnuraPage}
                  summary={`${anuraTotal} llamadas`}
                />
              }
            />
          </>}
    </div>
    <div className="max-w-xl space-y-4 rounded-md border p-4">
      <h3 className="text-sm font-semibold">Registrar actividad manual</h3>
      <div className="space-y-1">
        <Label>ID ciclo WA</Label>
        <Input value={cycleId} onChange={(e) => setCycleId(e.target.value)} placeholder="Ej. 17089" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label>Canal</Label>
          <Select value={channel} onValueChange={setChannel}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="call">Llamada</SelectItem>
              <SelectItem value="email">Email</SelectItem>
              <SelectItem value="whatsapp">WhatsApp</SelectItem>
              <SelectItem value="other">Otro</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>Resultado</Label>
          <Select value={result} onValueChange={setResult}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="attempted">Intento sin contacto</SelectItem>
              <SelectItem value="reached">Contacto efectivo</SelectItem>
              <SelectItem value="no_answer">No contesta</SelectItem>
              <SelectItem value="left_voicemail">Buzón</SelectItem>
              <SelectItem value="bounced">Rebotado</SelectItem>
              <SelectItem value="other">Otro</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="space-y-1">
        <Label>Nota</Label>
        <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <div className="flex gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={() => void load()}>Listar ciclo</Button>
        <Button type="button" disabled={busy} onClick={() => void create()}>Registrar</Button>
      </div>
      {items.length > 0 && <ul className="space-y-1 text-sm text-muted-foreground">
        {items.map((item) => <li key={item.id}>
          {formatDate(item.occurredAt)} · {ACTIVITY_RESULT_LABELS[item.result] ?? item.result}
          {item.notes?.trim() ? ` · ${item.notes.trim()}` : ''}
        </li>)}
      </ul>}
    </div>
  </div>;
}

function CajaPaymentPanel() {
  const toast = useToast();
  const [cycleId, setCycleId] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  async function apply() {
    const waCycleId = Number(cycleId);
    if (!Number.isInteger(waCycleId) || waCycleId < 1) {
      toast.error('Indica el ID de oportunidad');
      return;
    }
    setBusy(true);
    try {
      const lookup = await api.lookupCrmEducationPayment(code.trim());
      const hit = lookup.hits[0];
      if (!hit) {
        toast.error('Sin coincidencias');
        return;
      }
      let sale = await api.getCrmEducationSaleByCycle(waCycleId);
      if (!sale) {
        await api.associateCrmEducationPayment({
          waCycleId,
          transactionCode: code.trim(),
        });
        sale = await api.getCrmEducationSaleByCycle(waCycleId);
      }
      if (!sale) {
        toast.error('No hay venta para este ciclo');
        return;
      }
      await api.applyCrmEducationPayment({
        saleId: sale.id,
        provider: hit.provider as 'niubiz' | 'paycash' | 'mercadopago',
        providerPaymentId: hit.providerPaymentId,
        transactionCode: hit.transactionCode,
        amountApplied: hit.amount,
        currency: hit.currency,
      });
      toast.success('Pago aplicado por Caja');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo aplicar');
    } finally {
      setBusy(false);
    }
  }

  return <div className="max-w-xl space-y-4 rounded-md border p-4">
    <h3 className="text-sm font-semibold">Caja — aplicar importe</h3>
    <div className="space-y-1">
      <Label>ID oportunidad</Label>
      <Input value={cycleId} onChange={(e) => setCycleId(e.target.value)} />
    </div>
    <div className="space-y-1">
      <Label>Código de pago</Label>
      <Input value={code} onChange={(e) => setCode(e.target.value)} />
    </div>
    <Button type="button" disabled={busy || code.trim().length < 4} onClick={() => void apply()}>
      Aplicar a venta
    </Button>
  </div>;
}

function BillingPanel() {
  const toast = useToast();
  const [cycleId, setCycleId] = useState('');
  const [status, setStatus] = useState<'pending' | 'obs' | 'obs_asesor' | 'boleteado'>('obs');
  const [note, setNote] = useState('');
  const [enrollmentRef, setEnrollmentRef] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    const waCycleId = Number(cycleId);
    if (!Number.isInteger(waCycleId) || waCycleId < 1) {
      toast.error('Indica el ID de oportunidad');
      return;
    }
    setBusy(true);
    try {
      const sale = await api.getCrmEducationSaleByCycle(waCycleId);
      if (!sale) {
        toast.error('Primero asocia una venta/pago a este ciclo');
        return;
      }
      await api.patchCrmEducationSaleBilling(sale.id, {
        billingStatus: status,
        billingNote: note.trim() || undefined,
        enrollmentRef: enrollmentRef.trim() || undefined,
      });
      toast.success('Boleteo / matrícula actualizado');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar');
    } finally {
      setBusy(false);
    }
  }

  return <div className="max-w-xl space-y-4 rounded-md border p-4">
    <h3 className="text-sm font-semibold">Postventa — OBS / boleteado / matrícula</h3>
    <div className="space-y-1">
      <Label>ID oportunidad</Label>
      <Input value={cycleId} onChange={(e) => setCycleId(e.target.value)} />
    </div>
    <div className="space-y-1">
      <Label>Estado boleteo</Label>
      <Select value={status} onValueChange={(value) => setStatus(value as typeof status)}>
        <SelectTrigger><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="pending">Pendiente</SelectItem>
          <SelectItem value="obs">Proceso OBS</SelectItem>
          <SelectItem value="obs_asesor">OBS pendiente asesor</SelectItem>
          <SelectItem value="boleteado">Boleteado</SelectItem>
        </SelectContent>
      </Select>
    </div>
    <div className="space-y-1">
      <Label>Observación</Label>
      <Input value={note} onChange={(e) => setNote(e.target.value)} />
    </div>
    <div className="space-y-1">
      <Label>Ref. matrícula / SIGE</Label>
      <Input value={enrollmentRef} onChange={(e) => setEnrollmentRef(e.target.value)} />
    </div>
    <Button type="button" disabled={busy} onClick={() => void save()}>Guardar</Button>
  </div>;
}
