import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useSearchParams } from 'react-router-dom';
import { ChevronRight, Columns3, ExternalLink, Link2, Mail, MessageCircle, Plus, RefreshCw, Save, Send, Trash2, X } from 'lucide-react';
import * as XLSX from 'xlsx';
import type {
  PamPaymentMethodDto,
  PamPlanDto,
  PamRegistrationDto,
  PamWelcomeDeliveryStatus,
} from '@mali-one/shared';
import { PAM_DEFAULT_PAYMENT_METHOD, formatLimaDateTime } from '@mali-one/shared';
import { PageHeader } from '@/components/page-header';
import { AlertBanner, EmptyState, TableShellSkeleton } from '@/components/feedback';
import { IconActionButton } from '@/components/icon-action-button';
import type { DataTableColumnMeta } from '@/components/ui/data-table';
import { useToast } from '@/contexts/toast-context';
import { useConfirm } from '@/hooks/use-confirm';
import { api } from '@/lib/api';
import {
  Button,
  Badge,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  Label,
  Pagination,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableShell,
} from '@/components/ui';

const EMPTY_NEW_PAYMENT = {
  nombres: '',
  apellidos: '',
  dni: '',
  celular: '',
  correo: '',
  plan: 'amigo',
  frecuencia: 'monthly',
  paymentMethod: PAM_DEFAULT_PAYMENT_METHOD,
  mpStatus: '',
  expiryDate: '',
};

type CrmContact = {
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
  segment_slugs: string[];
  attributes: Record<string, string>;
};

function contactDraftFromContact(contact: CrmContact) {
  return {
    name: contact.name,
    last_name: contact.last_name,
    email: contact.email ?? '',
    dni: contact.dni ?? contact.attributes.dni ?? '',
    segment_slugs: [...contact.segment_slugs],
    attributes: { ...contact.attributes },
  };
}

const CONTACT_FIELDS = [
  { key: 'name', label: 'Nombre', type: 'text' },
  { key: 'last_name', label: 'Apellido', type: 'text' },
  { key: 'email', label: 'Correo', type: 'email' },
  { key: 'dni', label: 'DNI', type: 'text' },
] as const;

type AttrDef = {
  id: number;
  segment_slug: string | null;
  slug: string;
  label: string;
  field_type: string;
  sort_order: number;
  required: boolean;
  active: boolean;
};

const MP_STATUSES = [
  { value: '', label: '— Sin estado —' },
  { value: 'pending', label: 'pending' },
  { value: 'in_process', label: 'in_process' },
  { value: 'approved', label: 'approved' },
  { value: 'authorized', label: 'authorized' },
  { value: 'rejected', label: 'rejected' },
  { value: 'cancelled', label: 'cancelled' },
  { value: 'refunded', label: 'refunded' },
  { value: 'charged_back', label: 'charged_back' },
];

const CONFIRMED_MP = ['approved', 'authorized'];
const PAYMENT_DETAIL_STATUS: Record<string, string> = {
  pending: 'Pendiente',
  in_process: 'En proceso',
  approved: 'Aprobado',
  authorized: 'Autorizado',
  rejected: 'Rechazado',
  cancelled: 'Cancelado',
  refunded: 'Reembolsado',
  charged_back: 'Contracargo',
};
const WELCOME_STATUS_COPY: Record<PamWelcomeDeliveryStatus, { label: string; tone?: string }> = {
  pending: { label: 'Pendiente' },
  sent: { label: 'Pendiente de entrega' },
  delivered: { label: 'Entregado', tone: 'text-emerald-700 dark:text-emerald-400' },
  bounced: { label: 'Rebotado', tone: 'text-destructive' },
  failed: { label: 'Falló el envío', tone: 'text-destructive' },
  invalid: { label: 'Correo inválido', tone: 'text-destructive' },
  untracked: { label: 'Sin seguimiento' },
  unavailable: { label: 'Estado no disponible' },
};

function WelcomeDeliveryLabel({ status }: { status: PamWelcomeDeliveryStatus }) {
  const copy = WELCOME_STATUS_COPY[status];
  return (
    <span className={`text-xs ${copy.tone ?? 'text-muted-foreground'}`}>
      {copy.label}
    </span>
  );
}

function PaymentWelcomeChannel({
  channel,
  recipient,
  status,
  sending,
  confirmed,
  onResend,
}: {
  channel: 'email' | 'whatsapp';
  recipient: string;
  status: PamWelcomeDeliveryStatus;
  sending: boolean;
  confirmed: boolean;
  onResend: () => void;
}) {
  const isEmail = channel === 'email';
  const label = isEmail ? 'Correo' : 'WhatsApp';
  const Icon = isEmail ? Mail : MessageCircle;
  return (
    <div className="flex items-start justify-between gap-3 py-3">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-medium">{label}</span>
          <span aria-live="polite"><WelcomeDeliveryLabel status={status} /></span>
        </div>
        <p className="break-all text-xs text-muted-foreground">
          {recipient || (isEmail ? 'Sin correo registrado' : 'Sin teléfono registrado')}
        </p>
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={!confirmed || !recipient || sending}
        onClick={onResend}
      >
        <Icon aria-hidden="true" />
        {sending ? 'Reenviando…' : isEmail ? 'Reenviar correo' : 'Reenviar WhatsApp'}
      </Button>
    </div>
  );
}
const HIDDEN_ATTR_SLUGS = new Set(['dni', 'email', 'correo']);
const COLS_STORAGE_KEY = 'crm-pam-contact-cols-v2';
const LEGACY_COLS_STORAGE_KEY = 'crm-pam-contact-cols-v1';

type FixedColId =
  | 'name'
  | 'last_name'
  | 'phone'
  | 'wa_identity'
  | 'email'
  | 'dni'
  | 'segments'
  | 'mp_ledger'
  | 'expiry'
  | 'welcome';

const CONTACT_COLUMN_WIDTHS: Record<string, number> = {
  name: 144,
  last_name: 120,
  phone: 112,
  wa_identity: 148,
  email: 184,
  dni: 84,
  segments: 106,
  mp_ledger: 118,
  expiry: 88,
  welcome: 86,
};

const FIXED_COLUMNS: Array<{ id: FixedColId; label: string; locked?: boolean }> =
  [
    { id: 'name', label: 'Nombre', locked: true },
    { id: 'last_name', label: 'Apellido' },
    { id: 'phone', label: 'Teléfono' },
    { id: 'wa_identity', label: 'Usuario WhatsApp' },
    { id: 'email', label: 'Email' },
    { id: 'dni', label: 'DNI' },
    { id: 'segments', label: 'Segmentos' },
    { id: 'mp_ledger', label: 'Estado de pago' },
    { id: 'expiry', label: 'Caducidad' },
    { id: 'welcome', label: 'Welcome' },
  ];

const DEFAULT_VISIBLE_COLS: FixedColId[] = [
  'name',
  'last_name',
  'phone',
  'wa_identity',
  'email',
  'dni',
  'segments',
  'mp_ledger',
  'expiry',
  'welcome',
];

function attrColId(slug: string) {
  return `attr:${slug}`;
}

function loadStoredVisibleCols(): Set<string> | null {
  try {
    const saved = localStorage.getItem(COLS_STORAGE_KEY);
    const raw = saved ?? localStorage.getItem(LEGACY_COLS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    const visible = new Set(parsed.filter((x): x is string => typeof x === 'string'));
    if (!saved) visible.add('wa_identity');
    return visible;
  } catch {
    return null;
  }
}

function formatDate(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-PE', { timeZone: 'UTC' });
}

function toDateInput(iso: string | null) {
  if (!iso) return '';
  return iso.slice(0, 10);
}

function paymentDraftFromRegistration(payment: PamRegistrationDto) {
  return {
    id: payment.id,
    mpStatus: payment.mpStatus ?? '',
    expiryDate: toDateInput(payment.expiryDate),
    paymentMethod: payment.paymentMethod ?? PAM_DEFAULT_PAYMENT_METHOD,
  };
}

/** Caducidad desde frecuencia (+ duración del plan del widget si existe). */
function computeExpiryDateInput(
  frecuencia: string,
  planSlug?: string,
  plans: PamPlanDto[] = [],
  from: Date = new Date(),
) {
  const plan = planSlug
    ? plans.find((p) => p.slug === planSlug)
    : undefined;
  const freq = String(frecuencia ?? '').toLowerCase();
  const isYearly =
    freq === 'yearly' ||
    freq.includes('anual') ||
    freq.includes('año') ||
    freq.includes('year');
  const durationLabel = String(
    (isYearly ? plan?.yearlyDuration : plan?.monthlyDuration) ?? frecuencia,
  ).toLowerCase();

  const date = new Date(from);
  const monthsMatch = durationLabel.match(/(\d+)\s*mes/);
  if (monthsMatch) {
    date.setMonth(date.getMonth() + Number(monthsMatch[1]));
  } else if (
    durationLabel.includes('año') ||
    durationLabel.includes('year') ||
    durationLabel.includes('anual') ||
    isYearly
  ) {
    date.setFullYear(date.getFullYear() + 1);
  } else {
    date.setMonth(date.getMonth() + 1);
  }

  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function dash(v: string | null | undefined) {
  const s = String(v ?? '').trim();
  return s || '—';
}

function waUsername(value: string | null) {
  return value ? `@${value.replace(/^@/, '')}` : null;
}

export function CrmPamPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlTab = searchParams.get('tab');
  const tab = urlTab === 'payments' ? 'payments' : 'contacts';
  useEffect(() => {
    if (urlTab === tab) return;
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, tab, urlTab]);

  const setTab = useCallback((value: string) => {
    if ((value !== 'contacts' && value !== 'payments') || value === tab) return;
    const next = new URLSearchParams(searchParams);
    next.set('tab', value);
    setSearchParams(next);
  }, [searchParams, setSearchParams, tab]);
  const [loading, setLoading] = useState(false);
  const [paymentsLoading, setPaymentsLoading] = useState(false);
  const [error, setError] = useState('');
  const [contacts, setContacts] = useState<CrmContact[]>([]);
  const [payments, setPayments] = useState<PamRegistrationDto[]>([]);
  const [paymentsTotal, setPaymentsTotal] = useState(0);
  const [paymentsPages, setPaymentsPages] = useState(0);
  const [paymentsPage, setPaymentsPage] = useState(1);
  const [paymentsPageSize, setPaymentsPageSize] = useState(50);
  const [attrDefs, setAttrDefs] = useState<AttrDef[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [q, setQ] = useState('');
  const [segment, setSegment] = useState('');
  const [attrKey, setAttrKey] = useState('');
  const [attrValue, setAttrValue] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [debouncedAttrValue, setDebouncedAttrValue] = useState('');
  const [segments, setSegments] = useState<
    Array<{ slug: string; label: string; color_key?: string }>
  >([]);

  const [selectedContact, setSelectedContact] = useState<CrmContact | null>(null);
  const [contactDetailOpen, setContactDetailOpen] = useState(false);
  const [draftContact, setDraftContact] = useState<ReturnType<typeof contactDraftFromContact> | null>(null);
  const [contactPaymentLookup, setContactPaymentLookup] = useState<{
    id: string;
    payment: PamRegistrationDto | null;
  } | null>(null);
  const [savingContactId, setSavingContactId] = useState<number | null>(null);

  const [paymentDetailOpen, setPaymentDetailOpen] = useState(false);
  const [paymentDraft, setPaymentDraft] = useState<ReturnType<typeof paymentDraftFromRegistration> | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [linkingPaymentId, setLinkingPaymentId] = useState<string | null>(null);
  const [resendingWelcome, setResendingWelcome] = useState<Record<string, boolean>>({});
  const [linking, setLinking] = useState(false);
  const [showNewPayment, setShowNewPayment] = useState(false);
  const [creatingPayment, setCreatingPayment] = useState(false);
  const [paymentMethods, setPaymentMethods] = useState<PamPaymentMethodDto[]>(
    [],
  );
  const [pamPlans, setPamPlans] = useState<PamPlanDto[]>([]);
  const [showMethodsManager, setShowMethodsManager] = useState(false);
  const [newMethodLabel, setNewMethodLabel] = useState('');
  const [savingMethod, setSavingMethod] = useState(false);
  const [newPayment, setNewPayment] = useState(EMPTY_NEW_PAYMENT);
  const [contactSuggestions, setContactSuggestions] = useState<CrmContact[]>(
    [],
  );
  const [suggestField, setSuggestField] = useState<'nombres' | 'celular' | null>(
    null,
  );
  const [suggestLoading, setSuggestLoading] = useState(false);
  const suggestTimer = useRef<number | null>(null);
  const [showExpiryNotices, setShowExpiryNotices] = useState(false);
  const [expiryPreviewLoading, setExpiryPreviewLoading] = useState(false);
  const [expirySending, setExpirySending] = useState(false);
  const [expiryPreview, setExpiryPreview] = useState<{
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
  } | null>(null);

  const [visibleCols, setVisibleCols] = useState<Set<string>>(
    () => loadStoredVisibleCols() ?? new Set(DEFAULT_VISIBLE_COLS),
  );

  const areaAttrDefs = useMemo(
    () =>
      attrDefs
        .filter(
          (d) =>
            d.active &&
            !d.segment_slug &&
            !HIDDEN_ATTR_SLUGS.has(d.slug),
        )
        .sort((a, b) => a.sort_order - b.sort_order || a.slug.localeCompare(b.slug)),
    [attrDefs],
  );

  useEffect(() => {
    localStorage.setItem(COLS_STORAGE_KEY, JSON.stringify([...visibleCols]));
  }, [visibleCols]);

  const isColVisible = useCallback(
    (id: string) => visibleCols.has(id),
    [visibleCols],
  );

  const visibleAttrDefs = useMemo(
    () => areaAttrDefs.filter((d) => isColVisible(attrColId(d.slug))),
    [areaAttrDefs, isColVisible],
  );

  const visibleColCount = useMemo(() => {
    let n = 0;
    for (const col of FIXED_COLUMNS) {
      if (isColVisible(col.id)) n += 1;
    }
    n += visibleAttrDefs.length;
    return Math.max(n, 1);
  }, [isColVisible, visibleAttrDefs.length]);

  function toggleCol(id: string, locked?: boolean) {
    if (locked) return;
    setVisibleCols((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        if (next.size <= 1) return prev;
        next.delete(id);
      } else {
        next.add(id);
      }
      next.add('name');
      return next;
    });
  }

  function showAllCols() {
    setVisibleCols(
      new Set([
        ...FIXED_COLUMNS.map((c) => c.id),
        ...areaAttrDefs.map((d) => attrColId(d.slug)),
      ]),
    );
  }

  function showDefaultCols() {
    setVisibleCols(new Set(DEFAULT_VISIBLE_COLS));
  }

  const paymentsById = useMemo(() => {
    const map = new Map<string, PamRegistrationDto>();
    for (const p of payments) map.set(p.id, p);
    return map;
  }, [payments]);

  const [linkedPaymentIds, setLinkedPaymentIds] = useState<Set<string>>(
    new Set(),
  );
  const loadContacts = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError('');
    try {
      const data = await api.listCrmPamContacts({
        q: debouncedQ || undefined,
        segment: segment || undefined,
        attr_key: attrKey || undefined,
        attr_value:
          attrKey && debouncedAttrValue ? debouncedAttrValue : undefined,
        page,
        limit: pageSize,
      }, signal);
      if (signal?.aborted) return;
      setContacts(data.items);
      setTotal(data.total);
      setPages(data.pages || (data.total > 0 ? Math.ceil(data.total / pageSize) : 0));
    } catch (e) {
      if (signal?.aborted) return;
      setError(e instanceof Error ? e.message : 'Error al cargar contactos');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [debouncedQ, segment, attrKey, debouncedAttrValue, page, pageSize]);

  const loadLinkedPaymentIds = useCallback(async (signal?: AbortSignal) => {
    try {
      const linkedPage = await api.listCrmPamContacts({
        attr_key: 'payment_id',
        limit: 500,
        page: 1,
      }, signal);
      if (signal?.aborted) return;
      const linked = new Set<string>();
      for (const c of linkedPage.items) {
        const pid = c.attributes.payment_id?.trim();
        if (pid) linked.add(pid);
      }
      setLinkedPaymentIds(linked);
    } catch {
      if (!signal?.aborted) setLinkedPaymentIds(new Set());
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(q.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedAttrValue(attrValue.trim()),
      300,
    );
    return () => window.clearTimeout(timer);
  }, [attrValue]);

  const loadPayments = useCallback(async (
    signal?: AbortSignal,
    opts?: { page?: number; limit?: number },
  ) => {
    const page = opts?.page ?? paymentsPage;
    const limit = opts?.limit ?? paymentsPageSize;
    setPaymentsLoading(true);
    try {
      const data = await api.listCrmPamPayments({ page, limit }, signal);
      if (signal?.aborted) return;
      setPayments(data.items);
      setPaymentsTotal(data.total);
      setPaymentsPages(
        data.pages || (data.total > 0 ? Math.ceil(data.total / limit) : 0),
      );
    } catch (e) {
      if (signal?.aborted) return;
      toast.error(e instanceof Error ? e.message : 'Error al cargar pagos');
    } finally {
      if (!signal?.aborted) setPaymentsLoading(false);
    }
  }, [paymentsPage, paymentsPageSize, toast]);

  const loadPaymentMethods = useCallback(async (signal?: AbortSignal) => {
    try {
      const rows = await api.listCrmPamPaymentMethods(signal);
      if (signal?.aborted) return;
      setPaymentMethods(rows);
    } catch (e) {
      if (signal?.aborted) return;
      toast.error(
        e instanceof Error ? e.message : 'Error al cargar medios de pago',
      );
    }
  }, [toast]);

  const loadPamPlans = useCallback(async () => {
    try {
      const rows = await api.getPamPlans();
      setPamPlans(rows);
    } catch {
      setPamPlans([]);
    }
  }, []);

  async function openExpiryNotices() {
    setShowExpiryNotices(true);
    setExpiryPreviewLoading(true);
    setExpiryPreview(null);
    try {
      const data = await api.previewPamExpiryNotices();
      setExpiryPreview(data);
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : 'No se pudo cargar el preview',
      );
      setShowExpiryNotices(false);
    } finally {
      setExpiryPreviewLoading(false);
    }
  }

  async function sendExpiryNotices() {
    if (!expiryPreview || expiryPreview.total === 0) return;
    const ok = await confirm({
      title: 'Enviar avisos de vencimiento',
      description: `Se enviarán ${expiryPreview.total} correo(s) a miembros con caducidad en los próximos ${expiryPreview.diasAntes} días. Revisa que el estado MP siga vigente antes de continuar.`,
      confirmLabel: 'Enviar ahora',
    });
    if (!ok) return;

    setExpirySending(true);
    try {
      const result = await api.sendPamExpiryNotices();
      toast.success(
        `Avisos: ${result.sent} enviados, ${result.errors} errores, ${result.skipped} omitidos`,
      );
      setShowExpiryNotices(false);
      setExpiryPreview(null);
      await loadPayments();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al enviar avisos');
    } finally {
      setExpirySending(false);
    }
  }

  const activePaymentMethods = useMemo(
    () => paymentMethods.filter((m) => m.active),
    [paymentMethods],
  );

  const activePamPlans = useMemo(
    () =>
      [...pamPlans]
        .filter((p) => p.activo)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [pamPlans],
  );

  async function createPaymentMethod() {
    const label = newMethodLabel.trim();
    if (!label) {
      toast.error('Escribe el nombre del medio de pago');
      return;
    }
    setSavingMethod(true);
    try {
      await api.createCrmPamPaymentMethod({ label });
      setNewMethodLabel('');
      toast.success('Medio de pago creado');
      await loadPaymentMethods();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo crear');
    } finally {
      setSavingMethod(false);
    }
  }

  async function togglePaymentMethodActive(method: PamPaymentMethodDto) {
    if (method.system && method.active) {
      toast.error('No se puede desactivar Mercado Pago');
      return;
    }
    try {
      await api.updateCrmPamPaymentMethod(method.id, {
        active: !method.active,
      });
      await loadPaymentMethods();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo actualizar');
    }
  }

  async function removePaymentMethod(method: PamPaymentMethodDto) {
    if (method.system) {
      toast.error('No se puede eliminar Mercado Pago');
      return;
    }
    const ok = await confirm({
      title: 'Eliminar medio de pago',
      description: `¿Eliminar “${method.label}”? Solo si no hay pagos usándolo.`,
    });
    if (!ok) return;
    try {
      await api.deleteCrmPamPaymentMethod(method.id);
      toast.success('Medio de pago eliminado');
      await loadPaymentMethods();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo eliminar');
    }
  }

  const loadAttrDefs = useCallback(async (signal?: AbortSignal) => {
    try {
      const [defs, segs] = await Promise.all([
        api.listCrmPamAttributeDefinitions(signal),
        api.listCrmPamSegments(signal).catch(() => []),
      ]);
      if (signal?.aborted) return;
      setAttrDefs(defs);
      setSegments(segs);
    } catch {
      if (!signal?.aborted) {
        setAttrDefs([]);
        setSegments([]);
      }
    }
  }, []);

  useEffect(() => {
    if (tab !== 'contacts') return;
    const ac = new AbortController();
    void loadContacts(ac.signal);
    void loadAttrDefs(ac.signal);
    return () => ac.abort();
  }, [tab, loadContacts, loadAttrDefs]);

  useEffect(() => {
    if (tab !== 'payments') return;
    const ac = new AbortController();
    void loadPayments(ac.signal);
    void loadPaymentMethods(ac.signal);
    void loadPamPlans();
    void loadLinkedPaymentIds(ac.signal);
    return () => ac.abort();
  }, [
    tab,
    paymentsPage,
    paymentsPageSize,
    loadPayments,
    loadPaymentMethods,
    loadPamPlans,
    loadLinkedPaymentIds,
  ]);

  useEffect(() => {
    if (!showNewPayment && !showMethodsManager) return;
    void loadPaymentMethods();
    void loadPamPlans();
  }, [showNewPayment, showMethodsManager, loadPaymentMethods, loadPamPlans]);

  useEffect(() => {
    if (activePamPlans.length === 0) return;
    setNewPayment((prev) => {
      if (activePamPlans.some((p) => p.slug === prev.plan)) return prev;
      return { ...prev, plan: activePamPlans[0].slug };
    });
  }, [activePamPlans]);

  const openContactEditor = useCallback((contact: CrmContact) => {
    setSelectedContact(contact);
    setDraftContact(contactDraftFromContact(contact));
    setContactDetailOpen(true);
  }, []);

  const contactPaymentId = selectedContact?.attributes.payment_id?.trim();
  useEffect(() => {
    if (tab !== 'contacts' || !contactDetailOpen || !contactPaymentId) return;
    const controller = new AbortController();
    void api.getCrmPamPayment(contactPaymentId, controller.signal)
      .then((payment) => {
        if (!controller.signal.aborted) setContactPaymentLookup({ id: contactPaymentId, payment });
      })
      .catch(() => {
        if (!controller.signal.aborted) setContactPaymentLookup({ id: contactPaymentId, payment: null });
      });
    return () => controller.abort();
  }, [tab, contactDetailOpen, contactPaymentId]);

  const savedContactDraft = selectedContact ? contactDraftFromContact(selectedContact) : null;
  const contactEdited = !!(draftContact && savedContactDraft && (
    CONTACT_FIELDS.some(({ key }) => draftContact[key] !== savedContactDraft[key]) ||
    draftContact.segment_slugs.length !== savedContactDraft.segment_slugs.length ||
    draftContact.segment_slugs.some((slug) => !savedContactDraft.segment_slugs.includes(slug)) ||
    Object.entries(draftContact.attributes).some(([key, value]) => value !== (savedContactDraft.attributes[key] ?? ''))
  ));

  async function saveContact(contactId: number) {
    if (!draftContact || !selectedContact || !contactEdited) return;
    setSavingContactId(contactId);
    try {
      await api.patchCrmPamContact(contactId, {
        name: draftContact.name,
        last_name: draftContact.last_name,
        email: draftContact.email || null,
        dni: draftContact.dni || null,
        segment_slugs: draftContact.segment_slugs,
        attributes: draftContact.attributes,
      });
      const updated = {
        ...selectedContact,
        ...draftContact,
        email: draftContact.email || null,
        dni: draftContact.dni || null,
      };
      setSelectedContact((current) => current?.contact_id === contactId ? updated : current);
      toast.success('Cambios del contacto guardados');
      await loadContacts();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al guardar');
    } finally {
      setSavingContactId(null);
    }
  }

  const updatePaymentInState = useCallback((updated: PamRegistrationDto) => {
    setPayments((prev) =>
      prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p)),
    );
    setContactPaymentLookup((current) => current?.payment?.id === updated.id
      ? { ...current, payment: { ...current.payment, ...updated } }
      : current);
  }, []);

  const refreshPayment = useCallback(async (id: string) => {
    try {
      updatePaymentInState(await api.getCrmPamPayment(id));
    } catch {
      toast.error('No se pudo actualizar el estado. Usa Actualizar para volver a consultarlo.');
    }
  }, [toast, updatePaymentInState]);

  async function savePayment(payment: PamRegistrationDto) {
    if (!paymentDraft || paymentDraft.id !== payment.id) return;
    const { id, mpStatus, expiryDate, paymentMethod } = paymentDraft;
    const saved = paymentDraftFromRegistration(payment);
    const statusChanged = mpStatus !== saved.mpStatus;
    setSavingId(id);
    try {
      const updated = await api.updatePamRegistration(id, {
        ...(statusChanged ? { mpStatus } : {}),
        ...(statusChanged || expiryDate !== saved.expiryDate ? { expiryDate } : {}),
        ...(paymentMethod !== saved.paymentMethod ? { paymentMethod } : {}),
      });
      updatePaymentInState(updated);
      setPaymentDraft((current) => (
        current === paymentDraft ? paymentDraftFromRegistration(updated) : current
      ));
      toast.success('Cambios del pago guardados');
      void loadContacts();
      void refreshPayment(id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al guardar pago');
    } finally {
      setSavingId(null);
    }
  }

  function fillPaymentFromContact(c: CrmContact) {
    const freq = String(c.attributes.frecuencia ?? '').trim();
    const plan = String(c.attributes.plan ?? '').trim();
    const medioLabel = String(c.attributes.medio_pago ?? '').trim().toLowerCase();
    const matchedMethod = paymentMethods.find(
      (m) =>
        m.active &&
        (m.label.toLowerCase() === medioLabel ||
          m.slug.toLowerCase() === medioLabel),
    );

    setNewPayment((prev) => ({
      ...prev,
      nombres: c.name.trim() || prev.nombres,
      apellidos: c.last_name.trim() || prev.apellidos,
      dni: (c.dni ?? c.attributes.dni ?? '').trim() || prev.dni,
      celular: c.phone?.trim() || prev.celular,
      correo: (c.email ?? '').trim() || prev.correo,
      plan: plan || prev.plan,
      frecuencia:
        freq === 'yearly' || freq === 'monthly' ? freq : prev.frecuencia,
      paymentMethod: matchedMethod?.slug ?? prev.paymentMethod,
    }));
  }

  async function openCreatePaymentFromContact(c: CrmContact) {
    const hasPayment = Boolean(c.attributes.payment_id?.trim());
    if (hasPayment) {
      const ok = await confirm({
        title: 'Crear otro pago',
        description:
          'Este contacto ya tiene un payment_id. ¿Crear un pago nuevo y re-vincular?',
        confirmLabel: 'Crear pago',
      });
      if (!ok) return;
    }
    fillPaymentFromContact(c);
    setContactSuggestions([]);
    setSuggestField(null);
    setShowNewPayment(true);
    setTab('payments');
    setContactDetailOpen(false);
    toast.success('Formulario de pago precargado desde el contacto');
  }

  async function searchContactSuggestions(
    field: 'nombres' | 'celular',
    raw: string,
  ) {
    const q = raw.trim();
    if (q.length < 2) {
      setContactSuggestions([]);
      setSuggestField(null);
      return;
    }
    setSuggestField(field);
    setSuggestLoading(true);
    try {
      const data = await api.listCrmPamContacts({
        q,
        page: 1,
        limit: 8,
      });
      setContactSuggestions(data.items);
      setSuggestField(field);
    } catch {
      setContactSuggestions([]);
    } finally {
      setSuggestLoading(false);
    }
  }

  function queueContactSuggestions(
    field: 'nombres' | 'celular',
    raw: string,
  ) {
    if (suggestTimer.current) window.clearTimeout(suggestTimer.current);
    suggestTimer.current = window.setTimeout(() => {
      void searchContactSuggestions(field, raw);
    }, 280);
  }

  function applyContactSuggestion(c: CrmContact) {
    fillPaymentFromContact(c);
    setContactSuggestions([]);
    setSuggestField(null);
  }

  async function createPayment() {
    if (
      !newPayment.nombres.trim() ||
      !newPayment.apellidos.trim() ||
      !newPayment.dni.trim() ||
      !newPayment.celular.trim() ||
      !newPayment.correo.trim() ||
      !newPayment.plan.trim()
    ) {
      toast.error('Completa nombre, apellido, DNI, celular, correo y plan');
      return;
    }
    setCreatingPayment(true);
    try {
      await api.createCrmPamPayment({
        nombres: newPayment.nombres.trim(),
        apellidos: newPayment.apellidos.trim(),
        dni: newPayment.dni.trim(),
        celular: newPayment.celular.trim(),
        correo: newPayment.correo.trim(),
        plan: newPayment.plan.trim(),
        frecuencia: newPayment.frecuencia,
        paymentMethod: newPayment.paymentMethod,
        ...(newPayment.mpStatus ? { mpStatus: newPayment.mpStatus } : {}),
        ...(newPayment.expiryDate
          ? { expiryDate: newPayment.expiryDate }
          : {}),
      });
      toast.success('Pago creado y vinculado al CRM');
      setShowNewPayment(false);
      setNewPayment(EMPTY_NEW_PAYMENT);
      setContactSuggestions([]);
      setSuggestField(null);
      setPaymentsPage(1);
      await Promise.all([
        loadPayments(undefined, { page: 1 }),
        loadContacts(),
        loadLinkedPaymentIds(),
      ]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al crear pago');
    } finally {
      setCreatingPayment(false);
    }
  }

  const resendWelcome = useCallback(async (id: string, channel: 'email' | 'whatsapp') => {
    const key = `${id}-${channel}`;
    setResendingWelcome((previous) => ({ ...previous, [key]: true }));
    try {
      if (channel === 'email') {
        const updated = await api.resendPamWelcome(id);
        if (updated.welcomeEmail !== 'ENVIADO') {
          toast.error('El correo de bienvenida no se pudo enviar');
          return;
        }
      } else {
        await api.resendPamWelcomeWhatsapp(id);
      }
      toast.success(channel === 'email' ? 'Correo de bienvenida enviado' : 'Bienvenida enviada por WhatsApp');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo reenviar la bienvenida');
    } finally {
      await refreshPayment(id);
      setResendingWelcome((previous) => ({ ...previous, [key]: false }));
    }
  }, [refreshPayment, toast]);

  async function linkPayment(id: string) {
    setLinkingPaymentId(id);
    try {
      await api.linkCrmPamPayment(id);
      toast.success('Pago vinculado (payment_id en contacto)');
      await Promise.all([loadContacts(), loadPayments(), loadLinkedPaymentIds()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al vincular');
    } finally {
      setLinkingPaymentId(null);
    }
  }

  async function linkAllByPhone() {
    const ok = await confirm({
      title: 'Vincular por teléfono',
      description:
        'Por cada teléfono, se asignará el pago más reciente como payment_id del contacto WhatsApp. ¿Continuar?',
      confirmLabel: 'Vincular',
    });
    if (!ok) return;
    setLinking(true);
    try {
      const result = await api.linkCrmPamPaymentsByPhone();
      toast.success(
        `Vinculados ${result.linked} teléfonos` +
          (result.errors.length ? ` (${result.errors.length} errores)` : ''),
      );
      await Promise.all([loadContacts(), loadPayments(), loadLinkedPaymentIds()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al vincular');
    } finally {
      setLinking(false);
    }
  }

  async function exportExcel() {
    try {
      const data = await api.listCrmPamContacts({
        q: debouncedQ || undefined,
        segment: segment || undefined,
        attr_key: attrKey || undefined,
        attr_value:
          attrKey && debouncedAttrValue ? debouncedAttrValue : undefined,
        page: 1,
        limit: 5000,
      });
      if (data.items.length === 0) {
        toast.error('No hay contactos para exportar');
        return;
      }

      const dynamicHeaders = areaAttrDefs.map((d) => ({
        slug: d.slug,
        label: d.label,
      }));
      const rows = data.items.map((c) => {
        const ledger = c.attributes.payment_id
          ? paymentsById.get(c.attributes.payment_id)
          : undefined;
        const row: Record<string, string | number> = {
          ID: c.contact_id,
          Nombre: c.name,
          Apellido: c.last_name,
          Teléfono: c.phone ?? '',
          'Usuario WhatsApp': waUsername(c.wa_username) ?? '',
          BSUID: c.whatsapp_user_id ?? '',
          Email: c.email ?? '',
          DNI: c.dni ?? c.attributes.dni ?? '',
          Segmentos: c.segment_slugs.join('; '),
        };
        for (const h of dynamicHeaders) {
          row[h.label] = c.attributes[h.slug] ?? '';
        }
        row['payment_id'] = c.attributes.payment_id ?? '';
        row['MP ledger'] = ledger?.mpStatus ?? '';
        row.Caducidad = ledger?.expiryDate
          ? String(ledger.expiryDate).slice(0, 10)
          : '';
        row.Welcome = ledger?.welcomeEmail ?? '';
        row['Opt-in email'] = c.opt_in_email ? 'sí' : 'no';
        return row;
      });

      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Contactos PAM');
      XLSX.writeFile(
        wb,
        `crm-pam-${new Date().toISOString().slice(0, 10)}.xlsx`,
      );
      toast.success(`Exportados ${rows.length} contactos`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al exportar');
    }
  }

  const { columns: contactColumns, minWidth: contactTableMinWidth } = useMemo(() => {
    const cols: ColumnDef<CrmContact>[] = [];

    if (isColVisible('name')) {
      cols.push({
        id: 'name',
        header: 'Nombre',
        meta: {
          className: 'sticky left-0 z-10 bg-card before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:bg-muted/50',
          headerClassName: 'before:opacity-100',
          cellClassName: 'before:opacity-0 before:transition-opacity [tr:hover>&]:before:opacity-100',
        } satisfies DataTableColumnMeta,
        cell: ({ row }) => {
          const c = row.original;
          const ledger = c.attributes.payment_id
            ? paymentsById.get(c.attributes.payment_id)
            : undefined;
          const pending =
            ledger &&
            (!ledger.mpStatus || !CONFIRMED_MP.includes(ledger.mpStatus));
          return (
            <div className="space-y-0.5">
              <div>
                {dash(c.name)}
                {pending && (
                  <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-xs text-amber-700 dark:text-amber-400">
                    Pago pendiente
                  </span>
                )}
              </div>
              <Button
                id={`pam-contact-toggle-${c.contact_id}`}
                type="button"
                size="sm"
                variant="ghost"
                className="-ml-2 gap-1.5 px-2"
                aria-haspopup="dialog"
                aria-label={`Ver ficha de ${c.name} ${c.last_name}`.trim()}
                onClick={(event) => {
                  event.stopPropagation();
                  openContactEditor(c);
                }}
              >
                Ver ficha <ChevronRight className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          );
        },
      });
    }
    if (isColVisible('last_name')) {
      cols.push({
        id: 'last_name',
        header: 'Apellido',
        cell: ({ row }) => dash(row.original.last_name),
      });
    }
    if (isColVisible('phone')) {
      cols.push({
        id: 'phone',
        header: 'Teléfono',
        cell: ({ row }) => (
          <span className="font-mono text-sm">{dash(row.original.phone)}</span>
        ),
      });
    }
    if (isColVisible('wa_identity')) {
      cols.push({
        id: 'wa_identity',
        header: 'Usuario WhatsApp',
        cell: ({ row }) => <div className="min-w-0">
          <div>{waUsername(row.original.wa_username) || (row.original.whatsapp_user_id ? 'Número privado' : '—')}</div>
          {row.original.whatsapp_user_id && (
            <div className="truncate font-mono text-[10px] text-muted-foreground" title={row.original.whatsapp_user_id}>
              {row.original.whatsapp_user_id}
            </div>
          )}
        </div>,
      });
    }
    if (isColVisible('email')) {
      cols.push({
        id: 'email',
        header: 'Email',
        cell: ({ row }) => dash(row.original.email),
      });
    }
    if (isColVisible('dni')) {
      cols.push({
        id: 'dni',
        header: 'DNI',
        cell: ({ row }) =>
          dash(row.original.dni ?? row.original.attributes.dni),
      });
    }
    if (isColVisible('segments')) {
      cols.push({
        id: 'segments',
        header: 'Segmentos',
        cell: ({ row }) => {
          const slugs = row.original.segment_slugs;
          if (slugs.length === 0) {
            return <span className="text-muted-foreground">—</span>;
          }
          return (
            <div className="flex flex-wrap gap-1">
              {slugs.map((slug) => {
                const meta = segments.find((s) => s.slug === slug);
                return (
                  <Badge key={slug} variant="secondary" className="h-auto max-w-full whitespace-normal font-normal [overflow-wrap:anywhere]">
                    {meta?.label ?? slug}
                  </Badge>
                );
              })}
            </div>
          );
        },
      });
    }
    for (const d of visibleAttrDefs) {
      cols.push({
        id: attrColId(d.slug),
        header: d.label,
        cell: ({ row }) => dash(row.original.attributes[d.slug]),
      });
    }
    if (isColVisible('mp_ledger')) {
      cols.push({
        id: 'mp_ledger',
        header: 'Estado de pago',
        cell: ({ row }) => {
          const c = row.original;
          const ledger = c.attributes.payment_id
            ? paymentsById.get(c.attributes.payment_id)
            : undefined;
          return dash(ledger?.mpStatus ?? c.attributes.mp_status ?? null);
        },
      });
    }
    if (isColVisible('expiry')) {
      cols.push({
        id: 'expiry',
        header: 'Caducidad',
        cell: ({ row }) => {
          const ledger = row.original.attributes.payment_id
            ? paymentsById.get(row.original.attributes.payment_id)
            : undefined;
          return ledger ? formatDate(ledger.expiryDate) : '—';
        },
      });
    }
    if (isColVisible('welcome')) {
      cols.push({
        id: 'welcome',
        header: 'Welcome',
        cell: ({ row }) => {
          const ledger = row.original.attributes.payment_id
            ? paymentsById.get(row.original.attributes.payment_id)
            : undefined;
          return ledger?.welcomeEmail ?? '—';
        },
      });
    }
    const widths = cols.map((column) => CONTACT_COLUMN_WIDTHS[column.id ?? ''] ?? 140);
    const minWidth = widths.reduce((total, width) => total + width, 0);
    return {
      minWidth,
      columns: cols.map((column, index) => ({
        ...column,
        meta: {
          ...column.meta,
          headerStyle: { width: `${widths[index] / minWidth * 100}%` },
        } satisfies DataTableColumnMeta,
      })),
    };
  }, [
    isColVisible,
    visibleAttrDefs,
    segments,
    paymentsById,
    openContactEditor,
  ]);

  const openPaymentDetail = useCallback((payment: PamRegistrationDto) => {
    setPaymentDraft(paymentDraftFromRegistration(payment));
    setPaymentDetailOpen(true);
  }, []);

  useEffect(() => {
    if (tab === 'contacts') setPaymentDetailOpen(false);
    else setContactDetailOpen(false);
  }, [tab]);

  const paymentColumns = useMemo<ColumnDef<PamRegistrationDto>[]>(
    () => [
      {
        id: 'createdAt',
        header: 'Registrado',
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="space-y-0.5">
              <div className="text-xs text-muted-foreground">{formatLimaDateTime(p.createdAt)}</div>
              <Button
                id={`pam-payment-toggle-${p.id}`}
                type="button"
                size="sm"
                variant="ghost"
                className="-ml-2 gap-1.5 px-2"
                aria-haspopup="dialog"
                aria-label={`Ver detalle del pago de ${p.nombres} ${p.apellidos}`.trim()}
                onClick={(event) => {
                  event.stopPropagation();
                  openPaymentDetail(p);
                }}
              >
                Ver detalle
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          );
        },
      },
      {
        id: 'persona',
        header: 'Persona',
        cell: ({ row }) => {
          const p = row.original;
          const pending =
            !p.mpStatus || !CONFIRMED_MP.includes(p.mpStatus);
          return (
            <div>
              <div>
                {p.nombres} {p.apellidos}
                {pending ? (
                  <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-xs text-amber-700 dark:text-amber-400">
                    pendiente
                  </span>
                ) : null}
              </div>
              <div className="text-xs text-muted-foreground">
                {p.correo} · {p.celular}
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                id: {p.id}
              </div>
            </div>
          );
        },
      },
      {
        id: 'plan',
        header: 'Plan',
        cell: ({ row }) =>
          `${row.original.plan} / ${row.original.frecuencia}`,
      },
      {
        id: 'paymentMethod',
        header: 'Medio de pago',
        cell: ({ row }) => {
          const p = row.original;
          const methodSlug = p.paymentMethod ?? PAM_DEFAULT_PAYMENT_METHOD;
          return (
            paymentMethods.find((m) => m.slug === methodSlug)?.label ??
            (methodSlug === PAM_DEFAULT_PAYMENT_METHOD
              ? 'Mercado Pago'
              : methodSlug)
          );
        },
      },
      {
        id: 'mpStatus',
        header: 'Estado de pago',
        cell: ({ row }) => row.original.mpStatus ?? '—',
      },
      {
        id: 'expiryDate',
        header: 'Caducidad',
        cell: ({ row }) => formatDate(row.original.expiryDate),
      },
      {
        id: 'welcomeEmailDelivery',
        header: 'Correo de bienvenida',
        cell: ({ row: { original: p } }) => (
          <WelcomeDeliveryLabel status={p.welcomeEmailDelivery ?? 'untracked'} />
        ),
      },
      {
        id: 'welcomeWhatsappDelivery',
        header: 'WhatsApp de bienvenida',
        cell: ({ row: { original: p } }) => (
          <WelcomeDeliveryLabel status={p.welcomeWhatsappDelivery ?? 'untracked'} />
        ),
      },
      {
        id: 'linked',
        header: 'Vínculo',
        cell: ({ row }) =>
          linkedPaymentIds.has(row.original.id) ? (
            <span className="text-xs text-emerald-600 dark:text-emerald-400">
              vinculado
            </span>
          ) : (
            <span className="text-xs text-amber-700 dark:text-amber-400">
              sin vínculo
            </span>
          ),
      },
    ],
    [linkedPaymentIds, paymentMethods, openPaymentDetail],
  );

  const contactPayment = contactPaymentLookup?.id === contactPaymentId
    ? contactPaymentLookup
    : null;
  const detailPayment = paymentsById.get(paymentDraft?.id ?? '') ??
    (contactPaymentLookup?.payment?.id === paymentDraft?.id ? contactPaymentLookup?.payment : null);
  const savedDetail = detailPayment ? paymentDraftFromRegistration(detailPayment) : null;
  const paymentEdited = Boolean(savedDetail && paymentDraft && (
    savedDetail.mpStatus !== paymentDraft.mpStatus ||
    savedDetail.expiryDate !== paymentDraft.expiryDate ||
    savedDetail.paymentMethod !== paymentDraft.paymentMethod
  ));
  const detailConfirmed = CONFIRMED_MP.includes(detailPayment?.mpStatus ?? '');
  const detailLinked = detailPayment ? (
    linkedPaymentIds.has(detailPayment.id) || contactPaymentId === detailPayment.id
  ) : false;
  const detailSaving = !!detailPayment && savingId === detailPayment.id;

  return (
    <div className="space-y-6">
      <PageHeader
        title="CRM PAM"
        description="Centralizadora: contactos WhatsApp + ledger de pagos (cruce por payment_id)."
      />

      {error ? <AlertBanner variant="error">{error}</AlertBanner> : null}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="contacts">Contactos</TabsTrigger>
          <TabsTrigger value="payments">Pagos</TabsTrigger>
        </TabsList>

        <TabsContent value="contacts" className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label htmlFor="q">Buscar</Label>
              <Input
                id="q"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setPage(1);
                }}
                placeholder="Toda la tabla…"
                className="w-56"
              />
            </div>
            <div className="space-y-1">
              <Label>Segmento</Label>
              <Select
                value={segment || '__all__'}
                onValueChange={(value) => {
                  setSegment(value === '__all__' ? '' : value);
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-44">
                  <SelectValue placeholder="Todos" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">Todos</SelectItem>
                  {segments.map((s) => (
                    <SelectItem key={s.slug} value={s.slug}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Atributo</Label>
              <Select
                value={attrKey || '__none__'}
                onValueChange={(value) => {
                  const next = value === '__none__' ? '' : value;
                  setAttrKey(next);
                  if (!next) setAttrValue('');
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-44">
                  <SelectValue placeholder="Atributo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">— Ninguno —</SelectItem>
                  {areaAttrDefs.map((d) => (
                    <SelectItem key={d.id} value={d.slug}>
                      {d.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {attrKey ? (
              <div className="space-y-1">
                <Label htmlFor="av">Valor</Label>
                <Input
                  id="av"
                  value={attrValue}
                  onChange={(e) => {
                    setAttrValue(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Filtra al escribir…"
                  className="w-40"
                />
              </div>
            ) : null}
            <Button variant="secondary" onClick={() => void exportExcel()}>
              Exportar Excel
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">
                  <Columns3 className="mr-1 size-4" />
                  Columnas ({visibleColCount})
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="max-h-80 w-64 overflow-y-auto"
              >
                <DropdownMenuLabel>Columnas fijas</DropdownMenuLabel>
                {FIXED_COLUMNS.map((col) => (
                  <DropdownMenuCheckboxItem
                    key={col.id}
                    checked={isColVisible(col.id)}
                    disabled={col.locked}
                    onCheckedChange={() => toggleCol(col.id, col.locked)}
                    onSelect={(e) => e.preventDefault()}
                  >
                    {col.label}
                    {col.locked ? ' (fija)' : ''}
                  </DropdownMenuCheckboxItem>
                ))}
                {areaAttrDefs.length > 0 ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>Atributos WhatsApp</DropdownMenuLabel>
                    {areaAttrDefs.map((d) => (
                      <DropdownMenuCheckboxItem
                        key={d.id}
                        checked={isColVisible(attrColId(d.slug))}
                        onCheckedChange={() =>
                          toggleCol(attrColId(d.slug))
                        }
                        onSelect={(e) => e.preventDefault()}
                      >
                        {d.label}
                      </DropdownMenuCheckboxItem>
                    ))}
                  </>
                ) : null}
                <DropdownMenuSeparator />
                <button
                  type="button"
                  className="relative flex w-full cursor-default items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent"
                  onClick={showAllCols}
                >
                  Mostrar todas
                </button>
                <button
                  type="button"
                  className="relative flex w-full cursor-default items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent"
                  onClick={showDefaultCols}
                >
                  Restablecer default
                </button>
              </DropdownMenuContent>
            </DropdownMenu>
            <span className="text-sm text-muted-foreground">
              {total} contactos
              {pages > 1 ? ` · pág. ${page}/${pages}` : ''}
            </span>
          </div>

          {loading ? (
            <TableShellSkeleton rows={8} cols={8} density="compact" />
          ) : contacts.length === 0 ? (
            <EmptyState
              title="Sin contactos"
              description="Configura WHATSAPP_CRM_* o espera altas del widget PAM (sync al CRM)."
            />
          ) : (
            <DataTable
              columns={contactColumns}
              data={contacts}
              getRowId={(c) => String(c.contact_id)}
              onRowClick={openContactEditor}
              tableClassName="table-fixed [&_th]:whitespace-normal [&_td]:whitespace-normal [&_th]:[overflow-wrap:anywhere] [&_td]:[overflow-wrap:anywhere]"
              tableStyle={{ minWidth: contactTableMinWidth }}
              footer={
                <Pagination
                  page={Math.max(1, page)}
                  totalPages={Math.max(1, pages)}
                  disabled={loading}
                  onPageChange={setPage}
                  summary={`${total} en total`}
                  pageSize={pageSize}
                  onPageSizeChange={(size) => {
                    setPageSize(size);
                    setPage(1);
                  }}
                  showWhenSinglePage
                />
              }
            />
          )}

        </TabsContent>

        <TabsContent value="payments" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              Ledger local. Cruce vía <code className="text-xs">payment_id</code>
              . Widget → Mercado Pago; históricos desde Contactos (Crear pago) o
              Añadir pago con autocompletado CRM.
              {paymentsTotal > 0
                ? ` · ${paymentsTotal} registro${paymentsTotal === 1 ? '' : 's'}`
                : ''}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setShowNewPayment((v) => !v)}>
                <Plus className="mr-1 size-4" />
                {showNewPayment ? 'Cerrar formulario' : 'Añadir pago'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void openExpiryNotices()}
              >
                <Mail className="mr-1 size-4" />
                Avisos de vencimiento
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowMethodsManager(true)}
              >
                Medios de pago
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={linking}
                onClick={() => void linkAllByPhone()}
              >
                <Link2 className="mr-1 size-4" />
                Vincular por teléfono
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void loadPayments();
                  void loadPaymentMethods();
                }}
              >
                <RefreshCw className="mr-1 size-4" />
                Actualizar
              </Button>
            </div>
          </div>

          <Dialog
            open={showExpiryNotices}
            onOpenChange={(open) => {
              setShowExpiryNotices(open);
              if (!open) setExpiryPreview(null);
            }}
          >
            <DialogContent className="max-w-3xl">
              <DialogHeader>
                <DialogTitle>Avisos de vencimiento</DialogTitle>
                <DialogDescription>
                  Preview de miembros con pago confirmado, aviso pendiente y
                  caducidad en los próximos{' '}
                  {expiryPreview?.diasAntes ?? 5} días. El envío automático del
                  cron está{' '}
                  {expiryPreview?.autoEnabled ? 'activado' : 'desactivado'}{' '}
                  por ahora (hasta integración MP).
                </DialogDescription>
              </DialogHeader>
              {expiryPreviewLoading ? (
                <p className="text-sm text-muted-foreground">Cargando preview…</p>
              ) : expiryPreview ? (
                <div className="space-y-3">
                  <p className="text-sm">
                    <span className="font-medium">{expiryPreview.total}</span>{' '}
                    destinatario{expiryPreview.total === 1 ? '' : 's'} elegible
                    {expiryPreview.total === 1 ? '' : 's'}.
                  </p>
                  {expiryPreview.total === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No hay avisos pendientes en la ventana actual.
                    </p>
                  ) : (
                    <TableShell
                      density="compact"
                      className="space-y-0"
                      frameClassName="max-h-80 overflow-auto"
                    >
                      <Table density="compact">
                        <TableHeader className="sticky top-0 z-10 bg-card">
                          <TableRow>
                            <TableHead>Nombre</TableHead>
                            <TableHead>Correo</TableHead>
                            <TableHead>Plan</TableHead>
                            <TableHead>Frec.</TableHead>
                            <TableHead>MP</TableHead>
                            <TableHead>Caduca</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {expiryPreview.candidates.map((c) => (
                            <TableRow key={c.id}>
                              <TableCell>
                                {c.nombres} {c.apellidos}
                              </TableCell>
                              <TableCell className="font-mono text-xs">
                                {c.correo}
                              </TableCell>
                              <TableCell>{c.plan}</TableCell>
                              <TableCell>{c.frecuencia}</TableCell>
                              <TableCell>{c.mpStatus ?? '—'}</TableCell>
                              <TableCell>
                                {formatDate(c.expiryDate)}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableShell>
                  )}
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={expiryPreviewLoading || expirySending}
                      onClick={() => void openExpiryNotices()}
                    >
                      <RefreshCw className="mr-1 size-4" />
                      Actualizar
                    </Button>
                    <Button
                      size="sm"
                      disabled={
                        expirySending ||
                        expiryPreviewLoading ||
                        expiryPreview.total === 0
                      }
                      onClick={() => void sendExpiryNotices()}
                    >
                      <Send className="mr-1 size-4" />
                      {expirySending
                        ? 'Enviando…'
                        : `Enviar ${expiryPreview.total} aviso(s)`}
                    </Button>
                  </div>
                </div>
              ) : null}
            </DialogContent>
          </Dialog>

          <Dialog
            open={showMethodsManager}
            onOpenChange={setShowMethodsManager}
          >
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle>Medios de pago</DialogTitle>
                <DialogDescription>
                  Catálogo usado al registrar y editar pagos del ledger PAM.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  <Input
                    className="max-w-xs"
                    placeholder="Ej. Niubiz, Izipay…"
                    value={newMethodLabel}
                    onChange={(e) => setNewMethodLabel(e.target.value)}
                  />
                  <Button
                    size="sm"
                    disabled={savingMethod}
                    onClick={() => void createPaymentMethod()}
                  >
                    <Plus className="mr-1 size-4" />
                    {savingMethod ? 'Creando…' : 'Crear medio'}
                  </Button>
                </div>
                <ul className="max-h-72 divide-y divide-border/60 overflow-auto rounded-md border border-border/50">
                  {paymentMethods.map((m) => (
                    <li
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
                    >
                      <div className="min-w-0">
                        <span className="font-medium">{m.label}</span>
                        <span className="ml-2 font-mono text-xs text-muted-foreground">
                          {m.slug}
                        </span>
                        {m.system ? (
                          <Badge variant="secondary" className="ml-2">
                            Sistema
                          </Badge>
                        ) : null}
                        {!m.active ? (
                          <Badge variant="outline" className="ml-2">
                            Inactivo
                          </Badge>
                        ) : null}
                      </div>
                      <div className="flex gap-1">
                        {!m.system ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void togglePaymentMethodActive(m)}
                          >
                            {m.active ? 'Desactivar' : 'Activar'}
                          </Button>
                        ) : null}
                        {!m.system ? (
                          <IconActionButton
                            label="Eliminar"
                            variant="ghost"
                            onClick={() => void removePaymentMethod(m)}
                          >
                            <Trash2 className="size-4" />
                          </IconActionButton>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </DialogContent>
          </Dialog>

          {showNewPayment ? (
            <div className="grid gap-3 rounded-md border border-border/60 p-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="relative flex min-w-0 flex-col gap-1.5">
                <Label>Nombres</Label>
                <Input
                  className="w-full min-w-0"
                  value={newPayment.nombres}
                  autoComplete="off"
                  placeholder="Escribe para buscar contacto…"
                  onChange={(e) => {
                    const value = e.target.value;
                    setNewPayment({ ...newPayment, nombres: value });
                    queueContactSuggestions('nombres', value);
                  }}
                  onBlur={() => {
                    window.setTimeout(() => {
                      if (suggestField === 'nombres') {
                        setSuggestField(null);
                        setContactSuggestions([]);
                      }
                    }, 150);
                  }}
                />
                {suggestField === 'nombres' &&
                (suggestLoading || contactSuggestions.length > 0) ? (
                  <div className="absolute top-full z-30 mt-1 max-h-56 w-full overflow-auto rounded-md border border-border bg-popover p-1 shadow-md">
                    {suggestLoading ? (
                      <p className="px-2 py-1.5 text-xs text-muted-foreground">
                        Buscando…
                      </p>
                    ) : (
                      contactSuggestions.map((c) => (
                        <button
                          key={c.contact_id}
                          type="button"
                          className="flex w-full flex-col rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => applyContactSuggestion(c)}
                        >
                          <span className="font-medium">
                            {c.name} {c.last_name}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {c.phone || waUsername(c.wa_username) || c.whatsapp_user_id || 'Sin teléfono'}
                            {c.email ? ` · ${c.email}` : ''}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                ) : null}
              </div>
              <div className="flex min-w-0 flex-col gap-1.5">
                <Label>Apellidos</Label>
                <Input
                  className="w-full min-w-0"
                  value={newPayment.apellidos}
                  onChange={(e) =>
                    setNewPayment({ ...newPayment, apellidos: e.target.value })
                  }
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1.5">
                <Label>DNI</Label>
                <Input
                  className="w-full min-w-0"
                  value={newPayment.dni}
                  onChange={(e) =>
                    setNewPayment({ ...newPayment, dni: e.target.value })
                  }
                />
              </div>
              <div className="relative flex min-w-0 flex-col gap-1.5">
                <Label>Celular</Label>
                <Input
                  className="w-full min-w-0"
                  value={newPayment.celular}
                  autoComplete="off"
                  placeholder="Escribe para buscar contacto…"
                  onChange={(e) => {
                    const value = e.target.value;
                    setNewPayment({ ...newPayment, celular: value });
                    queueContactSuggestions('celular', value);
                  }}
                  onBlur={() => {
                    window.setTimeout(() => {
                      if (suggestField === 'celular') {
                        setSuggestField(null);
                        setContactSuggestions([]);
                      }
                    }, 150);
                  }}
                />
                {suggestField === 'celular' &&
                (suggestLoading || contactSuggestions.length > 0) ? (
                  <div className="absolute top-full z-30 mt-1 max-h-56 w-full overflow-auto rounded-md border border-border bg-popover p-1 shadow-md">
                    {suggestLoading ? (
                      <p className="px-2 py-1.5 text-xs text-muted-foreground">
                        Buscando…
                      </p>
                    ) : (
                      contactSuggestions.map((c) => (
                        <button
                          key={c.contact_id}
                          type="button"
                          className="flex w-full flex-col rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => applyContactSuggestion(c)}
                        >
                          <span className="font-medium">
                            {c.name} {c.last_name}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {c.phone || waUsername(c.wa_username) || c.whatsapp_user_id || 'Sin teléfono'}
                            {c.email ? ` · ${c.email}` : ''}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                ) : null}
              </div>
              <div className="flex min-w-0 flex-col gap-1.5">
                <Label>Correo</Label>
                <Input
                  className="w-full min-w-0"
                  value={newPayment.correo}
                  onChange={(e) =>
                    setNewPayment({ ...newPayment, correo: e.target.value })
                  }
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1.5">
                <Label>Plan</Label>
                <Select
                  value={newPayment.plan}
                  onValueChange={(value) =>
                    setNewPayment((prev) => ({
                      ...prev,
                      plan: value,
                      ...(CONFIRMED_MP.includes(prev.mpStatus)
                        ? {
                            expiryDate: computeExpiryDateInput(
                              prev.frecuencia,
                              value,
                              pamPlans,
                            ),
                          }
                        : {}),
                    }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Elegir membresía" />
                  </SelectTrigger>
                  <SelectContent>
                    {activePamPlans.map((p) => (
                      <SelectItem key={p.id} value={p.slug}>
                        {p.name}
                      </SelectItem>
                    ))}
                    {newPayment.plan &&
                    !activePamPlans.some((p) => p.slug === newPayment.plan) ? (
                      <SelectItem value={newPayment.plan}>
                        {newPayment.plan} (histórico)
                      </SelectItem>
                    ) : null}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex min-w-0 flex-col gap-1.5">
                <Label>Frecuencia</Label>
                <Select
                  value={newPayment.frecuencia}
                  onValueChange={(value) =>
                    setNewPayment((prev) => ({
                      ...prev,
                      frecuencia: value,
                      ...(CONFIRMED_MP.includes(prev.mpStatus)
                        ? {
                            expiryDate: computeExpiryDateInput(
                              value,
                              prev.plan,
                              pamPlans,
                            ),
                          }
                        : {}),
                    }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="monthly">Mensual</SelectItem>
                    <SelectItem value="yearly">Anual</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex min-w-0 flex-col gap-1.5">
                <Label>Medio de pago</Label>
                <Select
                  value={newPayment.paymentMethod}
                  onValueChange={(value) =>
                    setNewPayment({ ...newPayment, paymentMethod: value })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {activePaymentMethods.map((m) => (
                      <SelectItem key={m.id} value={m.slug}>
                        {m.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex min-w-0 flex-col gap-1.5">
                <Label>Estado de pago (opcional)</Label>
                <Select
                  value={newPayment.mpStatus || '__none__'}
                  onValueChange={(value) => {
                    const mpStatus = value === '__none__' ? '' : value;
                    setNewPayment((prev) => ({
                      ...prev,
                      mpStatus,
                      ...(CONFIRMED_MP.includes(mpStatus)
                        ? {
                            expiryDate: computeExpiryDateInput(
                              prev.frecuencia,
                              prev.plan,
                              pamPlans,
                            ),
                          }
                        : {}),
                    }));
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="—" />
                  </SelectTrigger>
                  <SelectContent>
                    {MP_STATUSES.map((s) => (
                      <SelectItem
                        key={s.value || 'empty'}
                        value={s.value || '__none__'}
                      >
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex min-w-0 flex-col gap-1.5">
                <Label>Caducidad (opcional)</Label>
                <Input
                  type="date"
                  value={newPayment.expiryDate}
                  onChange={(e) =>
                    setNewPayment({
                      ...newPayment,
                      expiryDate: e.target.value,
                    })
                  }
                />
              </div>
              <div className="flex items-end sm:col-span-2 lg:col-span-3">
                <Button
                  disabled={creatingPayment}
                  onClick={() => void createPayment()}
                >
                  {creatingPayment ? 'Guardando…' : 'Crear pago y sync CRM'}
                </Button>
              </div>
            </div>
          ) : null}

          {paymentsLoading ? (
            <TableShellSkeleton rows={8} cols={9} density="compact" />
          ) : payments.length === 0 ? (
            <EmptyState
              title="Sin pagos"
              description="Registros del widget o altas manuales aparecerán aquí."
            />
          ) : (
            <DataTable
              columns={paymentColumns}
              data={payments}
              getRowId={(p) => p.id}
              tableClassName="min-w-[800px]"
              onRowClick={openPaymentDetail}
              footer={
                <Pagination
                  page={Math.max(1, paymentsPage)}
                  totalPages={Math.max(1, paymentsPages)}
                  disabled={paymentsLoading}
                  onPageChange={setPaymentsPage}
                  summary={`${paymentsTotal} en total`}
                  pageSize={paymentsPageSize}
                  onPageSizeChange={(size) => {
                    setPaymentsPageSize(size);
                    setPaymentsPage(1);
                  }}
                  showWhenSinglePage
                />
              }
            />
          )}
        </TabsContent>

      </Tabs>

      <Sheet open={tab === 'contacts' && contactDetailOpen} onOpenChange={setContactDetailOpen}>
        {selectedContact && draftContact && (
          <SheetContent
            id="pam-contact-detail"
            showCloseButton={false}
            className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-lg"
            onCloseAutoFocus={(event) => {
              const trigger = document.getElementById(`pam-contact-toggle-${selectedContact.contact_id}`);
              if (trigger) {
                event.preventDefault();
                trigger.focus({ preventScroll: true });
              }
            }}
          >
            <SheetHeader className="relative shrink-0 gap-1 border-b border-border px-5 py-4 pr-14 sm:px-6 sm:pr-14">
              <SheetDescription>Ficha del contacto</SheetDescription>
              <SheetTitle className="break-words text-lg font-semibold">
                {[selectedContact.name, selectedContact.last_name].filter(Boolean).join(' ') || 'Contacto sin nombre'}
              </SheetTitle>
              <SheetClose asChild>
                <Button type="button" variant="ghost" size="icon" className="absolute right-4 top-4" aria-label="Cerrar ficha del contacto">
                  <X aria-hidden="true" />
                </Button>
              </SheetClose>
            </SheetHeader>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 sm:px-6">
              <dl className="grid gap-x-4 gap-y-3 border-b border-border py-4 sm:grid-cols-2">
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">Teléfono</dt>
                  <dd className="font-medium">{selectedContact.phone || 'Sin teléfono'}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">Correo</dt>
                  <dd className="break-all font-medium">{selectedContact.email || 'Sin correo'}</dd>
                </div>
              </dl>

              <section aria-labelledby="pam-contact-payment-heading" className="space-y-2 border-b border-border py-4">
                <h3 id="pam-contact-payment-heading" className="font-semibold">Pago vinculado</h3>
                {!contactPaymentId ? (
                  <p className="text-sm text-muted-foreground">Este contacto aún no tiene un pago vinculado.</p>
                ) : !contactPayment ? (
                  <p className="text-sm text-muted-foreground" role="status">Consultando el pago…</p>
                ) : contactPayment.payment ? (
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <p className="break-words font-medium">
                        {contactPayment.payment.plan} · {contactPayment.payment.frecuencia}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {PAYMENT_DETAIL_STATUS[contactPayment.payment.mpStatus ?? ''] ?? contactPayment.payment.mpStatus ?? 'Sin estado'}
                        {contactPayment.payment.expiryDate ? ` · Vigencia hasta ${formatDate(contactPayment.payment.expiryDate)}` : ''}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const payment = contactPayment.payment;
                        if (!payment) return;
                        setContactDetailOpen(false);
                        setTab('payments');
                        openPaymentDetail(payment);
                      }}
                    >
                      Ver pago <ChevronRight aria-hidden="true" />
                    </Button>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">No se pudo consultar el pago vinculado.</p>
                )}
              </section>

              <form
                id="pam-contact-edit-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (contactEdited && savingContactId !== selectedContact.contact_id) void saveContact(selectedContact.contact_id);
                }}
              >
                <fieldset disabled={savingContactId === selectedContact.contact_id} className="min-w-0">
                  <section aria-labelledby="pam-contact-edit-heading" className="space-y-3 border-b border-border py-4">
                    <h3 id="pam-contact-edit-heading" className="font-semibold">Editar contacto</h3>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {CONTACT_FIELDS.map(({ key, label, type }) => (
                        <div key={key} className="min-w-0 space-y-1.5">
                          <Label htmlFor={`pam-contact-${key}`}>{label}</Label>
                          <Input
                            id={`pam-contact-${key}`}
                            type={type}
                            value={draftContact[key]}
                            onChange={(event) => setDraftContact({ ...draftContact, [key]: event.target.value })}
                          />
                        </div>
                      ))}
                    </div>
                  </section>

                  <fieldset className="min-w-0 border-b border-border pb-4 pt-2">
                    <legend className="pt-4 font-semibold">Segmentos</legend>
                    <div className="flex flex-wrap gap-x-4 gap-y-2">
                      {[...new Set([...segments.map((segment) => segment.slug), ...selectedContact.segment_slugs])].map((slug) => {
                        const label = segments.find((segment) => segment.slug === slug)?.label;
                        return (
                          <label key={slug} className="flex items-center gap-2 text-sm">
                            <input
                              type="checkbox"
                              className="size-4 accent-primary"
                              checked={draftContact.segment_slugs.includes(slug)}
                              onChange={(event) => {
                                const segmentSlugs = new Set(draftContact.segment_slugs);
                                if (event.target.checked) segmentSlugs.add(slug);
                                else segmentSlugs.delete(slug);
                                setDraftContact({ ...draftContact, segment_slugs: [...segmentSlugs] });
                              }}
                            />
                            {label ?? `${slug} (inactivo)`}
                          </label>
                        );
                      })}
                      {segments.length === 0 && selectedContact.segment_slugs.length === 0 && (
                        <p className="text-sm text-muted-foreground">No hay segmentos configurados.</p>
                      )}
                    </div>
                  </fieldset>

                  {areaAttrDefs.length > 0 && (
                    <details className="py-4">
                      <summary className="cursor-pointer rounded-sm font-medium focus-visible:outline-2 focus-visible:outline-ring">Atributos de WhatsApp</summary>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        {areaAttrDefs.map((definition) => (
                          <div key={definition.id} className="min-w-0 space-y-1.5">
                            <Label htmlFor={`pam-contact-attr-${definition.id}`}>{definition.label}</Label>
                            <Input
                              id={`pam-contact-attr-${definition.id}`}
                              value={draftContact.attributes[definition.slug] ?? ''}
                              onChange={(event) => setDraftContact({
                                ...draftContact,
                                attributes: { ...draftContact.attributes, [definition.slug]: event.target.value },
                              })}
                            />
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </fieldset>
              </form>
            </div>

            <SheetFooter className="shrink-0 flex-row flex-wrap justify-between border-t border-border px-5 py-4 sm:px-6">
              <Button type="button" variant="outline" onClick={() => void openCreatePaymentFromContact(selectedContact)}>
                <Plus aria-hidden="true" /> Crear pago
              </Button>
              <Button type="submit" form="pam-contact-edit-form" disabled={!contactEdited || savingContactId === selectedContact.contact_id}>
                <Save aria-hidden="true" />
                {savingContactId === selectedContact.contact_id ? 'Guardando…' : 'Guardar cambios'}
              </Button>
            </SheetFooter>
          </SheetContent>
        )}
      </Sheet>

      <Sheet open={tab === 'payments' && paymentDetailOpen && !!detailPayment} onOpenChange={setPaymentDetailOpen}>
        {detailPayment && paymentDraft && (
          <SheetContent
            id="pam-payment-detail"
            showCloseButton={false}
            className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-lg"
            onCloseAutoFocus={(event) => {
              const trigger = document.getElementById(`pam-payment-toggle-${detailPayment.id}`);
              if (trigger) {
                event.preventDefault();
                trigger.focus({ preventScroll: true });
              }
            }}
          >
            <SheetHeader className="relative shrink-0 gap-1 border-b border-border px-5 py-4 pr-14 sm:px-6 sm:pr-14">
              <SheetDescription>Detalle del pago</SheetDescription>
              <SheetTitle className="break-words text-lg font-semibold">
                {detailPayment.nombres} {detailPayment.apellidos}
              </SheetTitle>
              <SheetClose asChild>
                <Button type="button" variant="ghost" size="icon" className="absolute right-4 top-4" aria-label="Cerrar detalle del pago">
                  <X aria-hidden="true" />
                </Button>
              </SheetClose>
            </SheetHeader>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 sm:px-6">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-b border-border py-4">
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">Membresía</dt>
                  <dd className="break-words font-medium">{detailPayment.plan} · {detailPayment.frecuencia}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Estado del pago</dt>
                  <dd className="font-medium">
                    {(detailPayment.mpStatus && (PAYMENT_DETAIL_STATUS[detailPayment.mpStatus] ?? detailPayment.mpStatus)) || 'Sin estado'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Vigencia hasta</dt>
                  <dd className="font-medium">{detailPayment.expiryDate ? formatDate(detailPayment.expiryDate) : 'Sin fecha'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Contacto CRM</dt>
                  <dd className="font-medium">{detailLinked ? 'Vinculado' : 'Sin vincular'}</dd>
                </div>
              </dl>

              <section aria-labelledby="pam-payment-welcome-heading" className="border-b border-border py-4">
                <h3 id="pam-payment-welcome-heading" className="font-semibold">Bienvenida</h3>
                {!detailConfirmed && (
                  <p className="mt-1 text-xs text-muted-foreground">El reenvío se habilita cuando guardas el pago como aprobado o autorizado.</p>
                )}
                <div className="mt-1 divide-y divide-border">
                  <PaymentWelcomeChannel
                    channel="email"
                    recipient={detailPayment.correo}
                    status={detailPayment.welcomeEmailDelivery ?? 'untracked'}
                    confirmed={detailConfirmed}
                    sending={!!resendingWelcome[`${detailPayment.id}-email`]}
                    onResend={() => void resendWelcome(detailPayment.id, 'email')}
                  />
                  <PaymentWelcomeChannel
                    channel="whatsapp"
                    recipient={detailPayment.celular}
                    status={detailPayment.welcomeWhatsappDelivery ?? 'untracked'}
                    confirmed={detailConfirmed}
                    sending={!!resendingWelcome[`${detailPayment.id}-whatsapp`]}
                    onResend={() => void resendWelcome(detailPayment.id, 'whatsapp')}
                  />
                </div>
              </section>

              <form
                id="pam-payment-edit-form"
                className="space-y-3 border-b border-border py-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (paymentEdited && !detailSaving) void savePayment(detailPayment);
                }}
              >
                <h3 className="font-semibold">Editar pago</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor="pam-detail-method">Medio de pago</Label>
                    <Select
                      value={paymentDraft.paymentMethod}
                      disabled={detailSaving}
                      onValueChange={(paymentMethod) => setPaymentDraft({ ...paymentDraft, paymentMethod })}
                    >
                      <SelectTrigger id="pam-detail-method" className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {paymentMethods.filter((m) => m.active || m.slug === savedDetail?.paymentMethod).map((m) => (
                          <SelectItem key={m.id} value={m.slug}>{m.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor="pam-detail-status">Estado del pago</Label>
                    <Select
                      value={paymentDraft.mpStatus || '__none__'}
                      disabled={detailSaving}
                      onValueChange={(value) => {
                        const mpStatus = value === '__none__' ? '' : value;
                        const alreadyConfirmed = CONFIRMED_MP.includes(paymentDraft.mpStatus);
                        setPaymentDraft({
                          ...paymentDraft,
                          mpStatus,
                          expiryDate: !alreadyConfirmed && CONFIRMED_MP.includes(mpStatus)
                            ? computeExpiryDateInput(detailPayment.frecuencia, detailPayment.plan, pamPlans)
                            : paymentDraft.expiryDate,
                        });
                      }}
                    >
                      <SelectTrigger id="pam-detail-status" className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {MP_STATUSES.map((s) => (
                          <SelectItem key={s.value || 'empty'} value={s.value || '__none__'}>
                            {PAYMENT_DETAIL_STATUS[s.value] ?? 'Sin estado'}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor="pam-detail-expiry">Fecha de caducidad</Label>
                    <Input
                      id="pam-detail-expiry"
                      type="date"
                      value={paymentDraft.expiryDate}
                      disabled={detailSaving}
                      onChange={(event) => setPaymentDraft({ ...paymentDraft, expiryDate: event.target.value })}
                    />
                  </div>
                </div>
              </form>

              <details className="py-4 text-sm">
                <summary className="cursor-pointer rounded-sm font-medium focus-visible:outline-2 focus-visible:outline-ring">Datos del registro</summary>
                <dl className="mt-3 space-y-2 text-xs">
                  <div>
                    <dt className="text-muted-foreground">Fecha de registro</dt>
                    <dd>{formatLimaDateTime(detailPayment.createdAt)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">ID de pago</dt>
                    <dd className="break-all font-mono">{detailPayment.id}</dd>
                  </div>
                </dl>
                {detailPayment.checkoutUrl?.startsWith('https://') && (
                  <Button asChild variant="link" size="sm" className="mt-2 px-0">
                    <a href={detailPayment.checkoutUrl} target="_blank" rel="noreferrer">
                      Abrir enlace de pago <ExternalLink aria-hidden="true" />
                    </a>
                  </Button>
                )}
              </details>
            </div>

            <SheetFooter className="shrink-0 flex-row flex-wrap justify-between border-t border-border px-5 py-4 sm:px-6">
              <Button
                type="button"
                variant="outline"
                disabled={linkingPaymentId === detailPayment.id}
                onClick={() => void linkPayment(detailPayment.id)}
              >
                <Link2 aria-hidden="true" />
                {linkingPaymentId === detailPayment.id ? 'Vinculando…' : detailLinked ? 'Actualizar vínculo' : 'Vincular contacto'}
              </Button>
              <Button type="submit" form="pam-payment-edit-form" disabled={!paymentEdited || detailSaving}>
                <Save aria-hidden="true" />
                {detailSaving ? 'Guardando…' : 'Guardar cambios'}
              </Button>
            </SheetFooter>
          </SheetContent>
        )}
      </Sheet>
    </div>
  );
}
