import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useLiveRefresh } from '@/lib/crm-educacion-live';
import { useSearchParams } from 'react-router-dom';
import {
  DndContext, type DragEndEvent, KeyboardSensor, PointerSensor, useDraggable, useDroppable, useSensor, useSensors,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import {
  Activity, ArrowDownUp, ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight, ClipboardList, Clock, Columns3, Download, ExternalLink,
  GripVertical, Inbox, Layers3, List, MessageCircle, Phone, Plus, Search, SlidersHorizontal, Upload, UserRound, UserRoundPlus, UsersRound, Wallet,
} from 'lucide-react';
import { AlertBanner, EmptyState, TableShellSkeleton } from '@/components/feedback';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/contexts/toast-context';
import { useConfirm } from '@/hooks/use-confirm';
import { confirmDistribute } from '@/lib/crm-educacion-distribute';
import {
  api, type EducationCategoryScope,
} from '@/lib/api';
import { CALL_RESULT_LABELS } from '@/lib/crm-educacion-labels';
import { CrmEducacionCajaPanel } from './crm-educacion-caja-panel';
import { PaymentDialog } from './crm-educacion-payment-dialog';
import { StudentEditor } from './crm-educacion-payment-participant';
import { FamilyPanel } from './crm-educacion-family-panel';
import { CrmEducacionConflictsPanel } from './crm-educacion-conflicts-panel';
import { downloadLeadsTemplate, readLeadsFile } from '@/lib/crm-educacion-leads-import';
import {
  Badge, Button, Card, Checkbox, Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader,
  DialogTitle, DialogTrigger, Input, Label, Pagination, Popover, PopoverContent, PopoverTrigger,
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Tabs, TabsContent, TabsList, TabsTrigger,
} from '@/components/ui';

type Advisor = Awaited<ReturnType<typeof api.listCrmEducationAdvisors>>[number];
type Queue = Awaited<ReturnType<typeof api.listCrmEducationQueue>>;
type QueueItem = Queue['items'][number];
type Detail = Awaited<ReturnType<typeof api.getCrmEducationCycleDetail>>;
type Mode = 'advisor' | 'team' | 'caja';
type View = 'cycles' | 'queue' | 'management' | 'conflicts';
type QueueParams = NonNullable<Parameters<typeof api.listCrmEducationQueue>[0]>;
const pageSize = 25;
const stageSystems: Record<string, string> = {
  mali_one: 'ONE', mali_whatsapp: 'MALI Whatsapp', prospectia: 'Prospectia', anura: 'Anura',
  migracion_inactividad: 'Migración', migracion_wa_cerrado: 'Migración', migracion_venta: 'Migración',
};
/** «Primer nombre Primer apellido - Sistema» (o el correo si no se conoce el nombre); sin persona, solo el sistema. */
function stageAuthor(entry: { actor?: string | null; actor_name?: string | null; system?: string }) {
  const label = stageSystems[entry.system ?? 'mali_one'] ?? entry.system;
  const who = entry.actor_name || (entry.actor?.includes('@') ? entry.actor : null);
  return who ? `${who} - ${label}` : label;
}
const dates = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'short',
});

export const stages: Record<string, string> = {
  por_contactar: 'Por contactar', contactado: 'Contactado', evaluando: 'Evaluando',
  interesado: 'Interesado', promesa_de_compra: 'Promesa de compra', pago_reportado: 'Pago reportado',
  venta_exitosa: 'Venta exitosa', no_interesado: 'No interesado', sin_respuesta: 'Sin respuesta',
  inactividad: 'Inactividad', seguimiento: 'Seguimiento', negociacion: 'Negociación',
  venta_por_verificar: 'Venta histórica por verificar', cierre_historico: 'Cierre histórico',
};
/** Lo que el asesor marca a mano (API `EDUCACION_MANUAL_STAGES`); el resto lo pone el sistema. */
const editableStages = ['evaluando', 'interesado', 'promesa_de_compra', 'no_interesado'];
const callStatuses = CALL_RESULT_LABELS;
/** Valores que guardaba el antiguo menú «Ver como» en la misma clave que el asesor. */
const TEAM = '__team__';
const CAJA = '__caja__';
const MODES: [Mode, string][] = [['advisor', 'Asesor'], ['team', 'Coordinador'], ['caja', 'Caja']];
type CaptacionCatalog = Awaited<ReturnType<typeof api.getCrmCaptacionCatalog>>;
let captacionCatalogRequest: Promise<CaptacionCatalog> | undefined;
/** Fuentes, medios y sistemas de captación: se piden una vez y se comparten. */
function useCaptacionCatalog() {
  const [catalog, setCatalog] = useState<CaptacionCatalog>();
  useEffect(() => {
    let alive = true;
    (captacionCatalogRequest ??= api.getCrmCaptacionCatalog())
      .then(data => { if (alive) setCatalog(data); })
      .catch(() => { captacionCatalogRequest = undefined; });
    return () => { alive = false; };
  }, []);
  return catalog;
}
const labelOf = (list: Array<{ slug: string; label: string }> | undefined, slug: string | null | undefined) =>
  slug ? list?.find(item => item.slug === slug)?.label ?? slug : null;
/** Captación de la ficha: Fuente, Medio y Campaña o Detalle de la primera llegada. */
function captacionInfo(c: Detail['captacion'] | QueueItem['captacion'], catalog?: CaptacionCatalog) {
  return {
    source: labelOf(catalog?.sources, c?.source) ?? 'Sin dato',
    medium: labelOf(catalog?.mediums, c?.medium) ?? 'Sin dato',
    campaign: [c?.campaign, c?.detail].filter(Boolean).join(' · ') || 'Sin campaña',
  };
}
const activityLabels: Record<string, string> = { call: 'Llamada', whatsapp: 'WhatsApp', whatsapp_corporativo: 'WhatsApp corporativo', presencial: 'Presencial', correo: 'Correo', email: 'Correo', observation: 'Observación' };
const activityResults: Record<string, string> = {
  attempted: 'Intento registrado', reached: 'Contacto efectivo', no_answer: 'Sin respuesta',
  left_voicemail: 'Buzón de voz', bounced: 'Mensaje rechazado', other: 'Otro',
};
type ListTab = {
  id: string; label: string; params: QueueParams;
  /** Qué hay en la pestaña, en una línea. */
  description?: string;
  /** Pestaña del coordinador en «Por resolver». */
  resolve?: boolean;
  kpi?: { label: string; note: string; icon: typeof Layers3; tone: string };
};
const kpiTones = {
  open: 'bg-primary/10 text-primary', done: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400', other: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
};
const pendingNote = 'Observados de Caja, no leídos, por contactar y observaciones para hoy.';
const activeNote = 'Contactado, evaluando, interesado, promesa de compra y pago reportado.';
/** Pendientes / Activos / Cerrados; el coordinador suma «Por resolver». */
const listTabs: Record<Exclude<View, 'management' | 'conflicts'>, ListTab[]> = {
  cycles: [
    { id: 'pending', label: 'Pendientes', params: { view: 'portfolio', bucket: 'pending' }, description: pendingNote,
      kpi: { label: 'Pendientes', note: 'Para atender hoy', icon: Inbox, tone: kpiTones.other } },
    { id: 'active', label: 'Activos', params: { view: 'portfolio', bucket: 'active' }, description: activeNote,
      kpi: { label: 'Activos', note: 'En seguimiento', icon: Layers3, tone: kpiTones.open } },
    { id: 'closed', label: 'Cerrados', params: { view: 'portfolio', bucket: 'closed' },
      kpi: { label: 'Cerrados', note: 'Venta o cierre', icon: Check, tone: kpiTones.done } },
    { id: 'all', label: 'Todos', params: { view: 'portfolio' } },
  ],
  queue: [
    { id: 'pending', label: 'Pendientes', params: { view: 'all_cycles', bucket: 'pending' }, description: pendingNote,
      kpi: { label: 'Pendientes', note: 'Para atender hoy', icon: Inbox, tone: kpiTones.other } },
    { id: 'active', label: 'Activos', params: { view: 'all_cycles', bucket: 'active' }, description: activeNote,
      kpi: { label: 'Activos', note: 'En seguimiento', icon: Layers3, tone: kpiTones.open } },
    { id: 'closed', label: 'Cerrados', params: { view: 'all_cycles', bucket: 'closed' } },
    { id: 'all_cycles', label: 'Todos', params: { view: 'all_cycles' } },
    { id: 'to_reassign', label: 'Para reasignar', params: { view: 'to_reassign' }, resolve: true,
      description: 'Tres días o más en Por contactar desde que se asignó el asesor; lo que dejó quien cambió de equipo (por contactar, o 3 días sin respuesta del cliente) y lo de quien dejó de trabajar. Los pagos reportados se quedan con su asesor.',
      kpi: { label: 'Para reasignar', note: 'Sin intento o de otro equipo', icon: Clock, tone: kpiTones.other } },
    { id: 'unassigned', label: 'Para repartir', params: { view: 'unassigned' }, resolve: true,
      description: 'Clientes con un ciclo sin asesor (importados o sin repartir). Los reparte el coordinador.',
      kpi: { label: 'Para repartir', note: 'Sin asesor', icon: UserRoundPlus, tone: kpiTones.other } },
  ],
};
/** Recorrido principal del ciclo, para la barra de avance. */
const mainStages = ['por_contactar', 'contactado', 'evaluando', 'interesado', 'promesa_de_compra', 'pago_reportado', 'venta_exitosa'];
/** Color por etapa: avance de frío a cálido, venta en verde; cierres sin venta apagados. [fondo y texto, punto] */
const stageTones: Record<string, [string, string]> = {
  por_contactar: ['bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200', 'bg-slate-500'],
  contactado: ['bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200', 'bg-sky-500'],
  evaluando: ['bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200', 'bg-indigo-500'],
  interesado: ['bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200', 'bg-violet-500'],
  promesa_de_compra: ['bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200', 'bg-amber-500'],
  pago_reportado: ['bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200', 'bg-orange-500'],
  venta_exitosa: ['bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200', 'bg-emerald-500'],
  no_interesado: ['bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200', 'bg-rose-500'],
  sin_respuesta: ['bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300', 'bg-zinc-400'],
  inactividad: ['bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300', 'bg-zinc-400'],
};
stageTones.seguimiento = stageTones.evaluando;
stageTones.negociacion = stageTones.promesa_de_compra;
const neutralTone: [string, string] = ['bg-muted text-muted-foreground', 'bg-muted-foreground'];

function stageTone(cycle: { stage_slug: string; closed_at: string | null; close_reason: string | null }) {
  // Venta histórica sin confirmar: no se pinta como venta.
  if (cycle.stage_slug === 'venta_exitosa' && !cycle.closed_at) return neutralTone;
  return stageTones[cycle.close_reason || cycle.stage_slug] ?? neutralTone;
}

function StageBadge({ cycle }: { cycle: { stage_slug: string; closed_at: string | null; close_reason: string | null } }) {
  const [badge, dot] = stageTone(cycle);
  return <Badge variant="outline" className={`gap-1.5 border-transparent ${badge}`}>
    <span className={`size-1.5 rounded-full ${dot}`} aria-hidden="true" />{stageName(cycle)}
  </Badge>;
}

function Initials({ name, large = false }: { name: string; large?: boolean }) {
  const text = name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]).join('').toUpperCase() || '?';
  return <span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-full bg-primary/10 font-semibold text-primary ${large ? 'size-12 text-base' : 'size-9 text-xs'}`}>{text}</span>;
}

function humanize(value: string) {
  const text = value.replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function personName(person: { name: string | null; last_name: string | null } | null) {
  return [person?.name, person?.last_name].filter(Boolean).join(' ');
}

function stageName(cycle: { stage_slug: string; closed_at: string | null; close_reason: string | null }) {
  const stage = cycle.close_reason || cycle.stage_slug;
  if (stage === 'venta_exitosa' && !cycle.closed_at) return 'Venta histórica por verificar';
  return stages[stage] || 'Etapa sin clasificar';
}

function advisorName(advisors: Advisor[], email?: string | null) {
  return advisors.find(advisor => advisor.email === email?.toLowerCase())?.name ?? email ?? 'Sin asesor';
}

function Picker({ label, options, value, onChange }: {
  label: string;
  options: [string, string][];
  value: string;
  onChange: (value: string) => void;
}) {
  return <div className="grid gap-1.5">
    <Label className="text-xs text-muted-foreground">{label}</Label>
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="w-full bg-card"><SelectValue /></SelectTrigger>
      <SelectContent>{options.map(([id, name]) => <SelectItem value={id} key={id}>{name}</SelectItem>)}</SelectContent>
    </Select>
  </div>;
}

/** Curso y sede que le interesan al cliente. No reserva vacante ni reporta un pago. */
function InterestForm({ category, course, sede, busy, onSave }: {
  category: string; course: string | null; sede: string | null; busy: boolean;
  onSave: (body: { interest_course: string | null; interest_sede?: string | null }) => void;
}) {
  const toast = useToast();
  const none = '__none__';
  const [options, setOptions] = useState<Awaited<ReturnType<typeof api.getCrmEducationSaleOptions>>>();
  const [courseDraft, setCourse] = useState(course || none);
  const [sedeDraft, setSede] = useState(sede || none);
  useEffect(() => {
    let active = true;
    void api.getCrmEducationSaleOptions().then(data => { if (active) setOptions(data); })
      .catch(() => toast.error('No se pudo cargar el catálogo.'));
    return () => { active = false; };
  }, []);
  if (!options) return <p role="status" className="text-sm text-muted-foreground">Cargando catálogo…</p>;
  // El valor actual se conserva aunque no esté en el catálogo.
  const choices = (current: string | null, names: string[]): [string, string][] =>
    [[none, 'Por definir'], ...[...new Set([...(current ? [current] : []), ...names])].map((name): [string, string] => [name, name])];
  const courses = [
    ...(category === 'ep' ? [] : options.cursos.map(item => item.nombre)),
    ...(category === 'ca' ? [] : (options.ep ?? []).filter(item => item.crm)
      .map(item => item.ref.startsWith('programa:') ? item.grupos[0] : item.nombre)),
  ];
  return <>
    <Picker label="Curso o programa" options={choices(course, courses)} value={courseDraft} onChange={setCourse} />
    {category !== 'ep' && <Picker label="Sede" options={choices(sede, options.sedes.map(item => item.nombre))} value={sedeDraft} onChange={setSede} />}
    <DialogFooter>
      <DialogClose asChild><Button type="button" variant="outline">Cancelar</Button></DialogClose>
      <Button disabled={busy || (courseDraft === (course || none) && sedeDraft === (sede || none))} onClick={() => onSave({
        interest_course: courseDraft === none ? null : courseDraft,
        ...(category === 'ep' ? {} : { interest_sede: sedeDraft === none ? null : sedeDraft }),
      })}>Guardar</Button>
    </DialogFooter>
  </>;
}

export function CrmEducacionColaPanel({ categoria, access, teamWorkContent, onTeamWorkChange, onCoordinatorChange }: {
  categoria: EducationCategoryScope;
  /** full ve las tres vistas; asesor y cajero, solo la suya. */
  access: 'full' | 'advisor' | 'cashier';
  teamWorkContent: ReactNode;
  onTeamWorkChange: (active: boolean) => void;
  onCoordinatorChange: (active: boolean) => void;
}) {
  const { user } = useAuth();
  const [mode, setMode] = useState<Mode>(access === 'cashier' ? 'caja' : 'advisor');
  const [view, setView] = useState<View>('cycles');
  const [advisors, setAdvisors] = useState<Advisor[]>();
  const [advisor, setAdvisor] = useState('');
  const [advisorError, setAdvisorError] = useState(false);
  const [refreshDirectory, setRefreshDirectory] = useState(0);
  const email = user?.email.toLowerCase() ?? '';
  const viewAsKey = `crm-educacion:ver-como:${email}`;
  const modeKey = `crm-educacion:vista:${email}`;
  const restoredViewAs = useRef(false);
  const viewAsOptions: [string, string][] = (advisors ?? []).map(item => [item.email, item.name]);
  if (advisor && !viewAsOptions.some(([id]) => id === advisor)) viewAsOptions.unshift([advisor, advisor]);

  useEffect(() => {
    let cancelled = false;
    // La lista y los contadores no esperan a la lista de asesores.
    if (access === 'full') restoreViewAs();
    else setAdvisor(email);
    if (access === 'cashier') return;
    void api.listCrmEducationAdvisors().then(data => {
      if (!cancelled) {
        setAdvisors(data);
        setAdvisorError(false);
      }
    }).catch(() => {
      if (!cancelled) setAdvisorError(true);
    });
    return () => { cancelled = true; };
  }, [access, email, refreshDirectory]);

  // «Ver como» se conserva por usuario en este navegador.
  function restoreViewAs() {
    if (restoredViewAs.current || !email) return setAdvisor(current => current || email);
    restoredViewAs.current = true;
    const saved = localStorage.getItem(viewAsKey);
    const legacy = saved === TEAM ? 'team' : saved === CAJA ? 'caja' : null;
    const savedMode = MODES.find(([id]) => id === localStorage.getItem(modeKey))?.[0] ?? legacy;
    setAdvisor(current => current || (legacy ? '' : saved) || email);
    // Un enlace a un ciclo (?ciclo=) desde Caja abre la bandeja del equipo, no Caja.
    const linked = new URLSearchParams(window.location.search).has('ciclo');
    if (savedMode === 'caja' && linked) { setMode('team'); setView('queue'); } // sin guardar: Caja sigue siendo su vista
    else if (savedMode) openMode(savedMode);
  }

  function openMode(next: Mode) {
    localStorage.setItem(modeKey, next);
    setMode(next);
    setView(next === 'advisor' ? 'cycles' : 'queue');
  }
  useEffect(() => {
    onTeamWorkChange(view === 'management');
    return () => onTeamWorkChange(false);
  }, [view, onTeamWorkChange]);
  useEffect(() => onCoordinatorChange(mode === 'team'), [mode, onCoordinatorChange]);


  return <div className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div className="flex flex-wrap items-end gap-3">
        {access === 'full' && <Tabs value={mode} onValueChange={value => openMode(value as Mode)}>
          <TabsList aria-label="Vista">
            {MODES.map(([id, label]) => <TabsTrigger key={id} value={id}>{label}</TabsTrigger>)}
          </TabsList>
        </Tabs>}
        {access === 'full' && mode === 'advisor' && <div className="min-w-64">
          <Picker label="Asesor" value={advisor} options={viewAsOptions}
            onChange={value => {
              localStorage.setItem(viewAsKey, value);
              setAdvisor(value);
            }} />
        </div>}
      </div>
      <CommercialStageLegend />
    </div>
    {advisorError && <AlertBanner variant="error">
      No se pudo cargar la lista de asesores. <Button type="button" variant="ghost" onClick={() => setRefreshDirectory(value => value + 1)}>Reintentar</Button>
    </AlertBanner>}
    {mode === 'caja' ? <CrmEducacionCajaPanel /> : <>
    <div className="flex flex-wrap items-end justify-between gap-3">
      <h2 className="text-2xl font-semibold tracking-tight">
        {mode === 'team' ? 'Equipo de Educación' : advisor ? `Bandeja de ${advisorName(advisors ?? [], advisor)}` : 'Bandeja del asesor'}
      </h2>

    </div>
    <Tabs value={view} onValueChange={value => setView(value as View)}>
      {mode === 'team' && <TabsList aria-label="Trabajo del equipo">
          <TabsTrigger value="queue">Cola del equipo</TabsTrigger>
          <TabsTrigger value="conflicts">Conflictos</TabsTrigger>
          <TabsTrigger value="management">Asesores disponibles</TabsTrigger>
      </TabsList>}
      {view === 'management' ? <TabsContent value="management">{teamWorkContent}</TabsContent>
        : view === 'conflicts' ? <TabsContent value="conflicts" className="pt-2"><CrmEducacionConflictsPanel /></TabsContent>
        : <TabsContent value={view} className="pt-2">
          <CycleList key={`${view}:${categoria}:${advisor}`} categoria={categoria}
            view={view} advisors={advisors ?? []} actor={email}
            advisor={view === 'queue' ? 'all' : advisor}
            ready={view === 'queue' || Boolean(advisor)}
            onOwnersChanged={() => setRefreshDirectory(value => value + 1)} />
        </TabsContent>}
    </Tabs>
    </>}
  </div>;
}

function CommercialStageLegend() {
  const [open, setOpen] = useState(false);
  const [catalog, setCatalog] = useState<Awaited<ReturnType<typeof api.getCrmEducationCommercialStages>>>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!open || catalog) return;
    let cancelled = false;
    setError(false);
    void api.getCrmEducationCommercialStages().then(data => {
      if (!cancelled) setCatalog(data);
    }).catch(() => {
      if (!cancelled) setError(true);
    });
    return () => { cancelled = true; };
  }, [open, catalog, retry]);

  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button type="button" variant="outline" size="sm">Ver estados</Button></DialogTrigger>
    <DialogContent showCloseButton={false} className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Estados del ciclo</DialogTitle>
        <DialogDescription>Propuesta de CRM Educación para revisión del equipo.</DialogDescription>
      </DialogHeader>
      {error && <AlertBanner variant="error">
        No se pudo cargar el catálogo. <Button type="button" variant="ghost" size="sm" onClick={() => setRetry(value => value + 1)}>Reintentar</Button>
      </AlertBanner>}
      {!error && !catalog && <p role="status" className="text-muted-foreground">Cargando estados…</p>}
      {catalog && <>
        <div className="grid gap-5 sm:grid-cols-2">
          {[false, true].map(terminal => <section key={String(terminal)} className="space-y-3">
            <h3 className="font-semibold">{terminal ? 'Motivos de cierre' : 'Ciclo abierto'}</h3>
            <dl className="space-y-3">
              {catalog.stages.filter(stage => stage.terminal === terminal).map(stage => <div key={stage.slug}>
                <dt className="font-medium">{stage.label}</dt>
                <dd className="text-muted-foreground">{stage.description}</dd>
              </div>)}
            </dl>
          </section>)}
        </div>
      </>}
      <DialogFooter>
        <DialogClose asChild><Button type="button" variant="outline">Cerrar</Button></DialogClose>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

type Filters = { category: string; stage: string; course: string; sede: string; from: string; to: string; campaign: string };
const noFilters: Filters = { category: 'all', stage: 'all', course: '', sede: '', from: '', to: '', campaign: '' };
const sortOptions: [string, string][] = [
  ['last_contact:desc', 'Último contacto: reciente'], ['last_contact:asc', 'Último contacto: antiguo'],
  ['created:desc', 'Llegada: reciente'], ['created:asc', 'Llegada: antigua'],
];
const openBoardStages = ['por_contactar', 'contactado', 'evaluando', 'interesado', 'promesa_de_compra', 'pago_reportado'];
const closedBoardStages = ['venta_exitosa', 'no_interesado', 'sin_respuesta', 'inactividad'];
const filterStages = [...openBoardStages, ...closedBoardStages];
const shortDate = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: 'short' });
const shortTime = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit' });
const limaDay = (date: Date) => date.toLocaleDateString('en-CA', { timeZone: 'America/Lima' });

/** «Hoy 10:30» o «12 dic.». */
function lastContactLabel(iso?: string | null) {
  if (!iso) return null;
  const date = new Date(iso);
  return limaDay(date) === limaDay(new Date()) ? `Hoy ${shortTime.format(date)}` : shortDate.format(date);
}

/** En «Para reasignar» importa desde cuándo tiene asesor, no el último mensaje del cliente. */
function rowDate(item: QueueItem, toReassign: boolean) {
  return toReassign && item.assigned_at ? { title: 'Asignado', iso: item.assigned_at } : { title: 'Último contacto', iso: item.last_contact_at };
}

function CycleList({ categoria, view, advisors, actor, advisor, ready, onOwnersChanged }: {
  categoria: EducationCategoryScope;
  view: Exclude<View, 'management' | 'conflicts'>;
  advisors: Advisor[];
  actor: string;
  advisor: string;
  ready: boolean;
  onOwnersChanged: () => void;
}) {
  const tabs = listTabs[view];
  const [tab, setTab] = useState(tabs[0].id);
  const [query, setQuery] = useState('');
  const [teamAdvisor, setTeamAdvisor] = useState('all');
  const [source, setSource] = useState('all');
  const [medium, setMedium] = useState('all');
  const catalog = useCaptacionCatalog();
  const [interaction, setInteraction] = useState('all');
  const [filters, setFilters] = useState(noFilters);
  const [options, setOptions] = useState<{ courses: string[]; sedes: string[]; campaigns?: string[] }>();
  const [sort, setSort] = useState('last_contact:desc');
  const [display, setDisplay] = useState<'list' | 'board'>('list');
  const [page, setPage] = useState(1);
  const [queue, setQueue] = useState<Queue>();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [selection, setSelection] = useState('');
  const [revision, setRevision] = useState(0);
  const [relatedRow, setRelatedRow] = useState<QueueItem>();
  const [boardRow, setBoardRow] = useState<QueueItem>();
  const toast = useToast();
  const confirm = useConfirm();
  const [distributing, setDistributing] = useState<'carga' | 'equitativo' | null>(null);
  // Marcados de cualquier página.
  const [marked, setMarked] = useState<Map<string, QueueItem>>(new Map());
  const [batch, setBatch] = useState<QueueItem[] | 'all' | null>(null);
  const row = relatedRow ?? queue?.items.find(item => item.id === selection);
  const live = useLiveRefresh();
  // Recarga por aviso en vivo: sin esqueleto de carga y sin cerrar la ficha abierta.
  const lastLive = useRef(live);
  const rowRef = useRef(row);
  rowRef.current = row;
  const owner = view === 'queue' ? (teamAdvisor === 'all' ? undefined : teamAdvisor) : advisor || undefined;
  const active = tabs.find(item => item.id === tab)!;
  const [sortField, order] = sort.split(':') as ['last_contact' | 'created', 'asc' | 'desc'];
  const params: QueueParams = {
    ...active.params, categoria: filters.category !== 'all' ? filters.category : categoria,
    advisor: owner, query: query || undefined,
    source: source === 'all' ? undefined : source,
    medium: medium === 'all' ? undefined : medium,
    campaign: filters.campaign.trim() || undefined,
    interaction: interaction === 'all' ? undefined : interaction as QueueParams['interaction'],
    stage: filters.stage === 'all' ? undefined : filters.stage,
    course: filters.course.trim() || undefined, sede: filters.sede.trim() || undefined,
    // Días de Lima (UTC-5, sin horario de verano).
    from: filters.from ? new Date(`${filters.from}T00:00:00-05:00`).toISOString() : undefined,
    to: filters.to ? new Date(`${filters.to}T23:59:59.999-05:00`).toISOString() : undefined,
    sort: sortField, order,
  };
  const paramsKey = JSON.stringify(params);
  const advanced = [source, medium, interaction, filters.category, filters.stage].filter(value => value !== 'all').length
    + [filters.course, filters.sede, filters.campaign].filter(Boolean).length + (filters.from || filters.to ? 1 : 0);
  const boardStages = active.params.bucket === 'closed' || active.params.view === 'closed' ? closedBoardStages
    : filters.stage !== 'all' ? [filters.stage] : openBoardStages;

  useEffect(() => {
    if (!ready || display !== 'list') return;
    let cancelled = false;
    const quiet = live !== lastLive.current;
    lastLive.current = live;
    if (!quiet) {
      setLoading(true);
      setError(undefined);
    }
    const timeout = window.setTimeout(() => {
      void api.listCrmEducationQueue({ ...params, byClient: true, limit: pageSize, page }).then(result => {
        if (cancelled) return;
        const open = rowRef.current;
        // El ciclo más urgente del cliente pudo cambiar: la ficha abierta se queda como está.
        if (quiet && open && !result.items.some(item => item.id === open.id)) setRelatedRow(open);
        setQueue(result);
      }).catch((cause: unknown) => {
        if (!cancelled && !quiet) setError(cause instanceof Error ? cause.message : 'No se pudo cargar la lista.');
      }).finally(() => { if (!cancelled) setLoading(false); });
    }, query ? 250 : 0);
    return () => { cancelled = true; window.clearTimeout(timeout); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- params se resume en paramsKey
  }, [paramsKey, page, ready, revision, live, display]);

  // ?ciclo=<id>: «Abrir ficha en ONE» desde mali-whatsapp abre esa ficha sobre la lista.
  const [searchParams] = useSearchParams();
  const linkedCycle = searchParams.get('ciclo');
  useEffect(() => {
    if (!linkedCycle) return;
    let cancelled = false;
    void api.listCrmEducationQueue({ view: 'all_cycles', ciclo: linkedCycle, limit: 1 }).then(result => {
      if (!cancelled && result.items[0]) setRelatedRow(result.items[0]);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [linkedCycle]);

  // Contadores de las tarjetas superiores: misma cartera y categoría, sin búsqueda ni otros filtros.
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void Promise.all(tabs.filter(item => item.kpi).map(item => api.listCrmEducationQueue({
      ...item.params, categoria: filters.category !== 'all' ? filters.category : categoria, limit: 1, advisor: owner, byClient: true, totalsOnly: true,
    }).then(result => [item.id, result.total] as const).catch(() => null))).then(results => {
      if (!cancelled) setCounts(Object.fromEntries(results.filter(Boolean) as [string, number][]));
    });
    return () => { cancelled = true; };
  }, [owner, categoria, filters.category, ready, revision, tabs, live]);

  function resetList() {
    setPage(1);
    setSelection('');
    setRelatedRow(undefined);
    setMarked(new Map());
  }
  function openTab(id: string) {
    setTab(id);
    resetList();
  }
  function setFilter(patch: Partial<Filters>) {
    setFilters(current => ({ ...current, ...patch }));
    resetList();
  }
  /** Tras añadir un lead: se abre su ficha sobre la lista actual. */
  function added() {
    setRevision(value => value + 1);
    setDisplay('list');
  }
  async function distribute(modo: 'carga' | 'equitativo') {
    setDistributing(modo);
    try {
      const scope = (params.categoria ?? 'all') as EducationCategoryScope;
      if (!await confirmDistribute(confirm, scope, modo)) return;
      const result = await api.distributeCrmEducation({ categoria: scope, modo });
      toast.success(`${result.assigned} ciclos asignados${result.conflicts ? ` · ${result.conflicts} grupos requieren revisión` : ''}`);
      resetList();
      setRevision(value => value + 1);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudieron asignar los leads');
    } finally {
      setDistributing(null);
    }
  }
  // Reasignar en grupo: solo ciclos de ONE (los de mali-whatsapp sin ciclo en ONE no se asignan desde aquí).
  const pageItems = (queue?.items ?? []).filter(item => item.origin === 'one');
  function mark(list: QueueItem[], value: boolean) {
    setMarked(before => {
      const next = new Map(before);
      for (const item of list) if (value) next.set(item.id, item); else next.delete(item.id);
      return next;
    });
  }
  const kpis = tabs.filter(item => item.kpi);
  const mainTabs = tabs.filter(item => !item.resolve);
  const resolveTabs = tabs.filter(item => item.resolve);

  const detailProps = {
    live, advisors, actor, canAssign: Boolean(queue?.can_assign),
    // Cambiar el asesor solo desde la vista Coordinador (Cola del equipo), no desde la bandeja del asesor.
    fromTeamView: view === 'queue',
    onSaved: () => setRevision(value => value + 1), onAssigned: onOwnersChanged,
  };

  return <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(12rem,1fr))]">
      {kpis.map(item => {
        const Icon = item.kpi!.icon;
        return <button key={item.id} type="button" onClick={() => openTab(item.id)} aria-pressed={tab === item.id}
          className={`flex items-start gap-3 rounded-xl border bg-card p-4 text-left transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${tab === item.id ? 'border-primary/50 ring-1 ring-primary/30' : ''}`}>
          <span className={`grid size-10 shrink-0 place-items-center rounded-lg ${item.kpi!.tone}`}><Icon className="size-5" aria-hidden="true" /></span>
          <span className="min-w-0">
            <span className="block text-sm text-muted-foreground">{item.kpi!.label}</span>
            <span className="block text-2xl font-semibold tabular-nums">{counts[item.id]?.toLocaleString('es-PE') ?? '—'}</span>
            <span className="block text-xs text-muted-foreground">{item.kpi!.note}</span>
          </span>
        </button>;
      })}
    </div>

    {!loading && (queue?.whatsapp_status === 'unavailable' || queue?.whatsapp_status === 'stale') && <p role="status" className="text-sm text-muted-foreground">
      {queue.whatsapp_status === 'stale'
        ? 'mali-whatsapp no responde. Se muestra su última lectura disponible.'
        : 'mali-whatsapp no está disponible. Los resultados solo incluyen ciclos de ONE.'}
    </p>}

    <Card className="gap-0 py-0">
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold">{display === 'board' ? (view === 'queue' ? 'Ciclos del equipo' : 'Mis ciclos') : view === 'queue' ? 'Clientes del equipo' : 'Mis clientes'}</h3>
            {display === 'list' && queue && <Badge variant="secondary">{queue.total.toLocaleString('es-PE')} {queue.total === 1 ? 'cliente' : 'clientes'}</Badge>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Vista" className="flex rounded-md border p-0.5">
              <Button type="button" size="sm" variant={display === 'list' ? 'secondary' : 'ghost'} aria-pressed={display === 'list'}
                onClick={() => setDisplay('list')}><List aria-hidden="true" /> Lista</Button>
              <Button type="button" size="sm" variant={display === 'board' ? 'secondary' : 'ghost'} aria-pressed={display === 'board'}
                onClick={() => setDisplay('board')}><Columns3 aria-hidden="true" /> Tablero</Button>
            </div>
            <AddLeadDialog showSource={view === 'queue'} advisors={advisors} onDone={added} />
            {view === 'queue' && <ImportLeadsDialog onDone={() => { setRevision(value => value + 1); openTab('unassigned'); }} />}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input type="search" aria-label="Buscar cliente" className="pl-8" placeholder="Nombre, DNI, teléfono, correo, alumno o curso" value={query}
              onChange={event => { setQuery(event.target.value); resetList(); }} />
          </div>
          <Select value={sort} onValueChange={value => { setSort(value); resetList(); }}>
            <SelectTrigger aria-label="Ordenar" className="w-56 bg-card"><ArrowDownUp aria-hidden="true" /><SelectValue /></SelectTrigger>
            <SelectContent>{sortOptions.map(([id, name]) => <SelectItem value={id} key={id}>{name}</SelectItem>)}</SelectContent>
          </Select>
          <Popover onOpenChange={open => {
            if (open && !options) void api.getCrmEducationQueueFilterOptions().then(setOptions).catch(() => setOptions({ courses: [], sedes: [] }));
          }}>
            <PopoverTrigger asChild>
              <Button type="button" variant="outline" className="relative">
                <SlidersHorizontal aria-hidden="true" /> Filtros
                {advanced > 0 && <span className="absolute -right-1 -top-1 grid size-4 place-items-center rounded-full bg-primary text-[10px] text-primary-foreground">{advanced}</span>}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="grid max-h-[75dvh] w-80 gap-3 overflow-y-auto">
              <div className="grid grid-cols-2 gap-3">
                <Picker label="Categoría" value={filters.category} onChange={value => setFilter({ category: value })}
                  options={[['all', 'Todas'], ['ca', 'CA'], ['ep', 'EP'], ['otros', 'Otros']]} />
                <Picker label="Estado" value={filters.stage} onChange={value => setFilter({ stage: value })}
                  options={[['all', 'Todos'], ...filterStages.map(stage => [stage, stages[stage]] as [string, string])]} />
              </div>
              <Label className="grid gap-1.5 text-xs text-muted-foreground">Curso
                <Input list="crm-cursos" className="bg-card" value={filters.course} placeholder="Todos" onChange={event => setFilter({ course: event.target.value })} />
              </Label>
              <datalist id="crm-cursos">{options?.courses.map(course => <option key={course} value={course} />)}</datalist>
              <Label className="grid gap-1.5 text-xs text-muted-foreground">Sede
                <Input list="crm-sedes" className="bg-card" value={filters.sede} placeholder="Todas" onChange={event => setFilter({ sede: event.target.value })} />
              </Label>
              <datalist id="crm-sedes">{options?.sedes.map(sede => <option key={sede} value={sede} />)}</datalist>
              <fieldset className="grid grid-cols-2 gap-3">
                <legend className="mb-1.5 text-xs text-muted-foreground">Último contacto</legend>
                <Label className="grid gap-1 text-xs text-muted-foreground">Desde
                  <Input type="date" className="bg-card" value={filters.from} max={filters.to || undefined} onChange={event => setFilter({ from: event.target.value })} />
                </Label>
                <Label className="grid gap-1 text-xs text-muted-foreground">Hasta
                  <Input type="date" className="bg-card" value={filters.to} min={filters.from || undefined} onChange={event => setFilter({ to: event.target.value })} />
                </Label>
              </fieldset>
              {view === 'queue' && <>
              <div className="grid grid-cols-2 gap-3">
                <Picker label="Fuente" value={source} onChange={value => { setSource(value); resetList(); }}
                  options={[['all', 'Todas'], ...(catalog?.sources ?? []).map(item => [item.slug, item.label] as [string, string])]} />
                <Picker label="Medio" value={medium} onChange={value => { setMedium(value); resetList(); }}
                  options={[['all', 'Todos'], ...(catalog?.mediums ?? []).map(item => [item.slug, item.label] as [string, string])]} />
              </div>
              <Label className="grid gap-1.5 text-xs text-muted-foreground">Campaña o detalle
                <Input list="crm-campanas" className="bg-card" value={filters.campaign} placeholder="Todas" onChange={event => setFilter({ campaign: event.target.value })} />
              </Label>
              <datalist id="crm-campanas">{options?.campaigns?.map(campaign => <option key={campaign} value={campaign} />)}</datalist>
              </>}
              <Picker label="Conversación" value={interaction} onChange={value => { setInteraction(value); resetList(); }}
                options={[['all', 'Todas'], ['whatsapp', 'Con chat de mali-whatsapp'], ['prospectia', 'Con chat de Prospectia'], ['anura', 'Con llamada de Anura'],
                  ['manual', 'Con gestión manual'], ['none', 'Sin conversación']]} />
              {advanced > 0 && <Button type="button" variant="ghost" size="sm" onClick={() => {
                setSource('all'); setMedium('all'); setInteraction('all'); setFilters(noFilters); resetList();
              }}>Quitar filtros</Button>}
            </PopoverContent>
          </Popover>
          {view === 'queue' && <div className="w-56"><Select value={teamAdvisor} onValueChange={value => { setTeamAdvisor(value); resetList(); }}>
            <SelectTrigger aria-label="Asesor" className="w-full bg-card"><UserRound aria-hidden="true" /><SelectValue /></SelectTrigger>
            <SelectContent>{[['all', 'Todos los asesores'], ...advisors.map(item => [item.email, item.name])].map(([id, name]) =>
              <SelectItem value={id} key={id}>{name}</SelectItem>)}</SelectContent>
          </Select></div>}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div role="tablist" aria-label="Estado de trabajo" className="-mx-1 flex gap-1 overflow-x-auto px-1">
            {mainTabs.map(item => <Button key={item.id} type="button" role="tab" size="sm" aria-selected={tab === item.id}
              variant={tab === item.id ? 'secondary' : 'ghost'} className="shrink-0" onClick={() => openTab(item.id)}>{item.label}</Button>)}
          </div>
          {resolveTabs.length > 0 && <div role="tablist" aria-label="Por resolver" className="flex flex-wrap items-center gap-1">
            <span className="text-xs font-medium text-muted-foreground">Por resolver:</span>
            {resolveTabs.map(item => <Button key={item.id} type="button" role="tab" size="sm" aria-selected={tab === item.id}
              variant={tab === item.id ? 'secondary' : 'ghost'} onClick={() => openTab(item.id)}>{item.label}</Button>)}
          </div>}
        </div>
        {active.description && <p className="text-xs text-muted-foreground">{active.description}</p>}
        {tab === 'to_reassign' && queue?.can_assign && <div className="flex flex-wrap items-center gap-3">
          <Label className="flex items-center gap-2 text-sm font-normal">
            <Checkbox checked={pageItems.length > 0 && pageItems.every(item => marked.has(item.id))}
              onCheckedChange={value => mark(pageItems, value === true)} />Marcar esta página
          </Label>
          <Button type="button" size="sm" disabled={!marked.size}
            onClick={() => setBatch([...marked.values()])}>Reasignar marcados ({marked.size})</Button>
          <Button type="button" size="sm" variant="outline" disabled={!queue?.total} onClick={() => setBatch('all')}>
            Reasignar todo el filtro ({queue?.total ?? 0})</Button>
        </div>}
        {tab === 'unassigned' && <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" disabled={Boolean(distributing) || !counts.unassigned} onClick={() => void distribute('carga')}
            title="Cada lead va al asesor con menos ciclos abiertos">{distributing === 'carga' ? 'Asignando…' : 'Repartir por carga'}</Button>
          <Button type="button" size="sm" variant="outline" disabled={Boolean(distributing) || !counts.unassigned} onClick={() => void distribute('equitativo')}
            title="La misma cantidad de leads a cada asesor, sin mirar lo que ya tiene">{distributing === 'equitativo' ? 'Asignando…' : 'Repartir equitativamente'}</Button>
          <span className="text-xs text-muted-foreground">
            Reparte todos los ciclos sin asesor{filters.category !== 'all' ? ' de la categoría elegida' : ''} entre los disponibles hoy. No usa la búsqueda ni los demás filtros.
          </span>
        </div>}
      </div>
    </Card>

    {display === 'board' ? <>
      <CycleBoard params={params} paramsKey={paramsKey} stagesList={boardStages} live={live} revision={revision}
        showAdvisor={view === 'queue'} advisors={advisors} onOpen={setBoardRow} onMoved={() => setRevision(value => value + 1)} />
      <Dialog open={Boolean(boardRow)} onOpenChange={open => { if (!open) setBoardRow(undefined); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto p-0 sm:max-w-3xl">
          <DialogTitle className="sr-only">Ficha del cliente</DialogTitle>
          {boardRow && <ClientDetail key={boardRow.id} {...detailProps} canAssign={view === 'queue'} row={boardRow}
            onBack={() => setBoardRow(undefined)} />}
        </DialogContent>
      </Dialog>
    </> : <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(20rem,2fr)_minmax(0,3fr)]">
      {/* Desktop: cada columna scrollea sola; sticky evita que la ficha se vaya con el scroll de página. */}
      <Card className={`gap-0 py-0 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto ${row ? 'hidden lg:block' : ''}`}>
        {error ? <div className="p-4"><AlertBanner variant="error">{error} <Button type="button" variant="ghost" onClick={() => setRevision(value => value + 1)}>Reintentar</Button></AlertBanner></div>
          : loading ? <div className="p-4"><TableShellSkeleton rows={5} cols={2} density="compact" /></div>
            : queue?.items.length ? <ul className="divide-y">
              {queue.items.map(item => {
                const selected = row?.person.id === item.person.id;
                const date = rowDate(item, active.params.view === 'to_reassign');
                return <li key={item.id} className="flex items-center">
                  {tab === 'to_reassign' && queue.can_assign && item.origin === 'one' && <Checkbox className="ml-4" aria-label={`Marcar ${personName(item.person) || 'cliente'}`}
                    checked={marked.has(item.id)} onCheckedChange={value => mark([item], value === true)} />}
                  <button type="button" aria-current={selected ? 'true' : undefined}
                    onClick={() => { setRelatedRow(undefined); setSelection(item.id); }}
                    className={`flex w-full items-center gap-3 border-l-2 px-4 py-3 text-left transition-colors hover:bg-accent/50 focus-visible:bg-accent focus-visible:outline-none ${selected ? 'border-l-primary bg-accent' : 'border-l-transparent'}`}>
                    <Initials name={personName(item.person)} />
                    <CycleSummary item={item} advisors={view === 'queue' ? advisors : undefined} />
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <StageBadge cycle={item} />
                      {date.iso && <span className="text-xs tabular-nums text-muted-foreground" title={date.title}>
                        {date.title === 'Asignado' && 'Asignado '}{lastContactLabel(date.iso)}</span>}
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </button>
                </li>;
              })}
            </ul> : <EmptyState title="Sin clientes en esta vista" description="Prueba otra búsqueda, otros filtros o cambia de pestaña." />}
        {queue && queue.total > pageSize && <Pagination className="border-t p-3" page={queue.page}
          totalPages={Math.ceil(queue.total / pageSize)} onPageChange={next => { setPage(next); setSelection(''); setRelatedRow(undefined); }} />}
      </Card>
      {batch && <ReassignBatch items={batch} params={params} advisors={advisors} onClose={() => setBatch(null)}
        onDone={() => { resetList(); setRevision(value => value + 1); onOwnersChanged(); }} />}
      {row ? <div className="lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto">
        <ClientDetail key={row.id} {...detailProps} onBack={resetSelection} row={row} />
      </div>
        : <Card className="hidden items-center justify-center gap-2 px-6 py-16 text-center lg:flex">
          <Layers3 className="size-8 text-muted-foreground" aria-hidden="true" />
          <p className="font-medium">Selecciona un cliente</p>
          <p className="text-sm text-muted-foreground">La ficha del cliente se abre aquí sin perder la lista.</p>
        </Card>}
    </div>}
  </div>;

  function resetSelection() {
    setSelection('');
    setRelatedRow(undefined);
  }
}

/**
 * «Para reasignar» en grupo: elige asesor, confirma con un resumen y guarda uno a uno. Cada cliente se valida en el
 * servidor (programa, sede y línea de WhatsApp); lo que no se pudo queda en la lista de fallos.
 */
function ReassignBatch({ items, params, advisors, onClose, onDone }: {
  items: QueueItem[] | 'all'; params: QueueParams; advisors: Advisor[]; onClose: () => void; onDone: () => void;
}) {
  const confirm = useConfirm();
  const [rows, setRows] = useState<QueueItem[] | undefined>(Array.isArray(items) ? items : undefined);
  const [error, setError] = useState('');
  const [target, setTarget] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [failures, setFailures] = useState<string[]>([]);
  const stop = useRef(false);
  // El filtro de cuando se abrió: la lista de atrás puede cambiar mientras tanto.
  const [filter] = useState(params);
  useEffect(() => {
    if (items !== 'all') return;
    let cancelled = false;
    // Todo el filtro, página por página (un cliente por fila, como la lista).
    void (async () => {
      const found: QueueItem[] = [];
      for (let page = 1; ; page++) {
        const result = await api.listCrmEducationQueue({ ...filter, byClient: true, limit: 100, page });
        found.push(...result.items.filter(item => item.origin === 'one'));
        if (cancelled || page * 100 >= result.total || !result.items.length) break;
      }
      if (!cancelled) setRows(found);
    })().catch(cause => { if (!cancelled) setError(cause instanceof Error ? cause.message : 'No se pudo cargar la lista'); });
    return () => { cancelled = true; };
  }, [items, filter]);
  const options = advisors.filter(item => item.can_receive);
  const busy = progress !== null;
  const byOwner = Object.entries((rows ?? []).reduce<Record<string, number>>((acc, item) => {
    const name = advisorName(advisors, item.advisor_email);
    acc[name] = (acc[name] ?? 0) + 1;
    return acc;
  }, {})).sort((a, b) => b[1] - a[1]);

  async function run() {
    if (!rows?.length || !target) return;
    const name = advisorName(advisors, target);
    if (!await confirm({
      title: `¿Reasignar ${rows.length} ${rows.length === 1 ? 'cliente' : 'clientes'} a ${name}?`,
      description: [
        ...byOwner.map(([owner, count]) => `• ${count} de ${owner}.`),
        '• Cambian todos sus ciclos abiertos del mismo programa. Los demás programas conservan su asesor.',
        `• Se guardan uno a uno: si ${name} no puede atender el programa, la sede o la línea de WhatsApp de alguno, ese queda en la lista de fallos.`,
        '• El cambio también se envía a mali-whatsapp y Prospectia.',
        '',
        'Riesgo: no hay un botón para deshacerlo en grupo. Para corregir hay que reasignar cliente por cliente.',
      ].join('\n'),
      confirmLabel: 'Sí, reasignar',
    })) return;
    stop.current = false;
    const failed: string[] = [];
    let done = 0;
    for (const item of rows) {
      if (stop.current) break;
      setProgress(done + failed.length);
      if (item.advisor_email?.toLowerCase() === target) { done += 1; continue; }
      try {
        await api.assignCrmEducationOpportunity(item.id, { advisor_email: target, reason: 'Reasignación en grupo desde «Para reasignar»' });
        done += 1;
      } catch (cause) {
        failed.push(`${personName(item.person) || 'Cliente'}: ${cause instanceof Error ? cause.message : 'no se pudo'}`);
      }
    }
    setProgress(null);
    setFailures(failed);
    onDone();
    if (!failed.length) onClose();
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent>
      <DialogHeader><DialogTitle>Reasignar en grupo</DialogTitle>
        <DialogDescription>{rows ? `${rows.length} ${rows.length === 1 ? 'cliente' : 'clientes'} de «Para reasignar».` : 'Contando los clientes del filtro…'}</DialogDescription>
      </DialogHeader>
      {error && <AlertBanner variant="error">{error}</AlertBanner>}
      {byOwner.length > 0 && <ul className="max-h-32 list-disc overflow-y-auto pl-5 text-sm text-muted-foreground">
        {byOwner.map(([owner, count]) => <li key={owner}>{count} de {owner}</li>)}</ul>}
      <Picker label="Nuevo asesor" options={options.map(item => [item.email, item.name])} value={target} onChange={setTarget} />
      {busy && <p role="status" className="text-sm">Guardando {progress} de {rows?.length}…</p>}
      {failures.length > 0 && <AlertBanner variant="error">
        {failures.length} sin reasignar. Siguen en «Para reasignar».
        <ul className="mt-1 max-h-40 list-disc overflow-y-auto pl-5">{failures.map(text => <li key={text}>{text}</li>)}</ul>
      </AlertBanner>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={busy ? () => { stop.current = true; } : onClose}>{busy ? 'Detener' : 'Cerrar'}</Button>
        <Button type="button" disabled={busy || !rows?.length || !target} onClick={() => void run()}>Reasignar {rows?.length ?? ''}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

/** Nombre, curso, participante y avisos de un ciclo (lista y tablero). */
function CycleSummary({ item, advisors }: { item: QueueItem; advisors?: Advisor[] }) {
  return <span className="min-w-0 flex-1">
    <span className="flex items-center gap-1.5">
      <span className="truncate font-semibold">{personName(item.person) || 'Contacto sin nombre'}</span>
      {item.unread && <Badge className="h-5 shrink-0 bg-emerald-600 px-1.5 text-[10px] text-white">No leído</Badge>}
    </span>
    <span className="block truncate text-sm text-muted-foreground">{item.interest_course || 'Curso por definir'}</span>
    {(item.contact_cycles ?? 1) > 1 && <span className="block truncate text-xs text-muted-foreground">
      {(item.contact_open_cycles ?? 0) > 1 ? `${item.contact_open_cycles} ciclos abiertos` : `Cliente con ${item.contact_cycles} ciclos`}</span>}
    {item.beneficiary && <span className="block truncate text-xs">Participante: {personName(item.beneficiary)}</span>}
    {advisors && <span className="block truncate text-xs text-muted-foreground">{advisorName(advisors, item.advisor_email)}</span>}
    <CycleAlerts item={item} />
  </span>;
}

/** Lo que el asesor debe atender en un ciclo. */
function CycleAlerts({ item }: { item: QueueItem }) {
  return <>
    {item.payment_unclear && !item.payment_incomplete && <span className="block truncate text-xs font-medium text-primary">Confirmar si pagó</span>}
    {item.requires_review && <span className="block truncate text-xs font-medium text-primary">Posible duplicado: revisar</span>}
    {item.payment_incomplete && <span className="block truncate text-xs font-medium text-primary">Completar pago</span>}
    {item.next_action_type === 'observacion_caja' && <span className="block truncate text-xs text-primary">
      Observación de Caja</span>}
    {item.next_action_type === 'observacion' && item.next_action_at && <span className="block truncate text-xs text-primary">
      Observación para el {shortDate.format(new Date(item.next_action_at))}</span>}
  </>;
}

/** Tablero por etapa. Arrastrar una tarjeta cambia la etapa con las mismas reglas que la ficha. */
function CycleBoard({ params, paramsKey, stagesList, live, revision, showAdvisor, advisors, onOpen, onMoved }: {
  params: QueueParams; paramsKey: string; stagesList: string[]; live: number; revision: number;
  showAdvisor: boolean; advisors: Advisor[]; onOpen: (item: QueueItem) => void; onMoved: () => void;
}) {
  const toast = useToast();
  const [columns, setColumns] = useState<Record<string, { items: QueueItem[]; total: number }>>({});
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));
  const stagesKey = stagesList.join();
  const searching = Boolean(params.query);

  useEffect(() => {
    let cancelled = false;
    // Misma espera que la lista al teclear, para no disparar N columnas por tecla.
    const timeout = window.setTimeout(() => {
      void Promise.all(stagesList.map(stage => api.listCrmEducationQueue({ ...params, stage, page: 1, limit: limits[stage] ?? 20 })
        .then(result => [stage, { items: result.items, total: result.total }] as const)))
        .then(entries => { if (!cancelled) { setColumns(Object.fromEntries(entries)); setError(''); } })
        .catch((cause: unknown) => { if (!cancelled) setError(cause instanceof Error ? cause.message : 'No se pudo cargar el tablero.'); });
    }, searching ? 250 : 0);
    return () => { cancelled = true; window.clearTimeout(timeout); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- params se resume en paramsKey
  }, [paramsKey, stagesKey, limits, live, revision, reload]);

  async function move(event: DragEndEvent) {
    const item = event.active.data.current?.item as QueueItem | undefined;
    const target = event.over?.id ? String(event.over.id) : '';
    if (!item || !target || target === item.stage_slug) return;
    if (!editableStages.includes(target)) {
      toast.error(target === 'pago_reportado' ? 'Usa «Reportar pago» en la ficha.' : 'Esta etapa no se asigna a mano.');
      return;
    }
    // Se mueve al instante; si ONE la rechaza, se recarga el tablero.
    setColumns(current => {
      const next = { ...current };
      const from = next[item.stage_slug];
      if (from) next[item.stage_slug] = { items: from.items.filter(entry => entry.id !== item.id), total: from.total - 1 };
      const to = next[target];
      if (to) next[target] = { items: [{ ...item, stage_slug: target }, ...to.items], total: to.total + 1 };
      return next;
    });
    try {
      await api.patchCrmEducationOpportunity(item.id, { stage_slug: target });
      toast.success(`Etapa cambiada a ${stages[target]}.`);
      onMoved();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo cambiar la etapa.');
      setReload(value => value + 1);
    }
  }

  if (error) return <AlertBanner variant="error">{error} <Button type="button" variant="ghost" onClick={() => setReload(value => value + 1)}>Reintentar</Button></AlertBanner>;
  const loaded = stagesList.every(stage => columns[stage]);
  const matchTotal = stagesList.reduce((sum, stage) => sum + (columns[stage]?.total ?? 0), 0);
  return <DndContext sensors={sensors} onDragEnd={event => void move(event)}>
    {/* Altura viewport: scroll horizontal del tablero; cada columna scrollea sola (mismo criterio que lista #3). */}
    <div className="flex h-[calc(100dvh-14rem)] gap-3 overflow-x-auto pb-2">
      {stagesList.map(stage => <BoardColumn key={stage} stage={stage} column={columns[stage]} searching={searching}
        onMore={() => setLimits(current => ({ ...current, [stage]: Math.min(100, (current[stage] ?? 20) + 20) }))}>
        {columns[stage]?.items.map(item => <BoardCard key={item.id} item={item} onOpen={onOpen} toReassign={params.view === 'to_reassign'}
          advisors={showAdvisor ? advisors : undefined} />)}
      </BoardColumn>)}
    </div>
    {loaded && searching && matchTotal === 0 && <p role="status" className="text-sm text-muted-foreground">
      Sin coincidencias. Prueba otra búsqueda u otros filtros.
    </p>}
  </DndContext>;
}

function BoardColumn({ stage, column, searching, onMore, children }: {
  stage: string; column?: { items: QueueItem[]; total: number }; searching?: boolean; onMore: () => void; children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  const [, dot] = stageTones[stage] ?? neutralTone;
  return <section ref={setNodeRef} aria-label={stages[stage]}
    className={`flex h-full w-72 shrink-0 flex-col gap-2 rounded-xl border bg-muted/40 p-2 ${isOver ? 'ring-2 ring-primary/40' : ''}`}>
    <header className="flex shrink-0 items-center justify-between px-1 pt-1">
      <span className="flex items-center gap-2 text-sm font-semibold"><span className={`size-2 rounded-full ${dot}`} aria-hidden="true" />{stages[stage]}</span>
      <Badge variant="secondary" className="tabular-nums">{column ? column.total.toLocaleString('es-PE') : '…'}</Badge>
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto">
      {!column ? <TableShellSkeleton rows={3} cols={1} density="compact" />
        : column.items.length ? <ul className="flex flex-col gap-2">{children}</ul>
          : <p className="px-1 py-6 text-center text-xs text-muted-foreground">{searching ? 'Sin coincidencias' : 'Sin ciclos'}</p>}
    </div>
    {column && column.items.length < column.total && column.items.length < 100 &&
      <Button type="button" size="sm" variant="ghost" className="shrink-0" onClick={onMore}>Ver más</Button>}
  </section>;
}

function BoardCard({ item, advisors, onOpen, toReassign = false }: { item: QueueItem; advisors?: Advisor[]; onOpen: (item: QueueItem) => void; toReassign?: boolean }) {
  const date = rowDate(item, toReassign);
  const movable = item.origin === 'one' && !item.closed_at;
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: item.id, data: { item }, disabled: !movable });
  return <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform) }}
    className={`flex items-start gap-1 rounded-lg border bg-card p-2 shadow-xs ${isDragging ? 'z-10 opacity-80 shadow-lg' : ''}`}>
    {movable ? <button type="button" {...listeners} {...attributes} aria-label={`Mover ${personName(item.person) || 'ciclo'} a otra etapa`}
      className="mt-0.5 cursor-grab rounded p-0.5 text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <GripVertical className="size-4" aria-hidden="true" />
    </button> : <span className="w-5" aria-hidden="true" />}
    <button type="button" onClick={() => onOpen(item)} className="min-w-0 flex-1 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <CycleSummary item={item} advisors={advisors} />
      {date.iso && <span className="mt-1 block text-xs tabular-nums text-muted-foreground">{date.title}: {lastContactLabel(date.iso)}</span>}
    </button>
  </li>;
}

const touchChannels: [string, string][] = [
  ['llamada', 'Llamada'], ['whatsapp_corporativo', 'WhatsApp corporativo'], ['presencial', 'Presencial'], ['correo', 'Correo'], ['manual', 'Otro'],
];
const emptyLead = { name: '', last_name: '', category: 'ca', course: '', sede: '', channel: 'llamada', source: 'sin_dato' };

/** Añadir lead por teléfono: si ya existe registra un toque; si es otro curso abre otro ciclo del mismo lead. */
function AddLeadDialog({ onDone, showSource, advisors }: { showSource: boolean; advisors: Advisor[]; onDone: () => void }) {
  const captacionCatalog = useCaptacionCatalog();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [found, setFound] = useState<Awaited<ReturnType<typeof api.lookupCrmEducationLead>>>();
  const [form, setForm] = useState(emptyLead);
  const [busy, setBusy] = useState(false);
  const update = (patch: Partial<typeof form>) => setForm(current => ({ ...current, ...patch }));
  function reset() {
    setPhone(''); setFound(undefined); setBusy(false); setForm(emptyLead);
  }
  async function lookup() {
    setBusy(true);
    try {
      const result = await api.lookupCrmEducationLead(phone);
      setFound(result);
      const category = result.cycles[0]?.category;
      if (category) update({ category: category === 'ep' || category === 'ca' ? category : 'general' });
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo buscar el número.');
    } finally {
      setBusy(false);
    }
  }
  const matches = found?.cycles.filter(cycle => cycle.category === form.category) ?? [];
  const course = form.course.trim().toLowerCase();
  const target = matches.find(cycle => cycle.course?.trim().toLowerCase() === course)
    ?? matches.find(cycle => !course || !cycle.course);
  const warning = !course && matches.length > 1 ? 'Indica el curso para identificar el ciclo.'
    : target && !target.can_touch ? (target.advisor_email
      ? 'Este ciclo pertenece a otro asesor. Solo el titular o su cobertura puede registrar el toque.'
      : 'Coordinación debe asignar este ciclo antes de registrar un toque.') : '';
  async function submit() {
    if (warning) return;
    setBusy(true);
    try {
      const result = await api.addCrmEducationLead({
        phone, name: form.name || undefined, last_name: form.last_name || undefined,
        category: form.category as 'ca' | 'ep' | 'general', course: form.course || undefined, sede: form.sede || undefined,
        channel: form.channel as 'llamada' | 'manual' | 'whatsapp_corporativo' | 'presencial' | 'correo',
        source: found?.person || !showSource ? undefined : form.source,
      });
      toast.success(result.action === 'touch' ? 'El lead ya existía: se registró el toque.'
        : (result.action === 'new_cycle' ? 'Se abrió otro ciclo en el mismo lead' : 'Lead creado')
          + (result.advisor_email ? `, a cargo de ${advisorName(advisors, result.advisor_email)}.` : '. Quedó sin asesor: Coordinación debe repartirlo.'));
      setOpen(false);
      reset();
      onDone();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo añadir el lead.');
      setBusy(false);
    }
  }
  return <Dialog open={open} onOpenChange={next => { setOpen(next); if (!next) reset(); }}>
    <DialogTrigger asChild><Button type="button" size="sm"><UserRoundPlus aria-hidden="true" /> Añadir lead</Button></DialogTrigger>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Añadir lead</DialogTitle>
        <DialogDescription>Busca el teléfono. Si ya existe, muestra la ficha y puede registrar un toque; si no, se crea uno nuevo. Queda a tu nombre si atiendes ese programa.</DialogDescription>
      </DialogHeader>
      <form className="grid gap-3" onSubmit={event => { event.preventDefault(); void (found ? submit() : lookup()); }}>
        <div className="flex items-end gap-2">
          <Label className="grid flex-1 gap-1.5">Teléfono
            <Input type="tel" inputMode="tel" autoComplete="off" required value={phone} placeholder="987 654 321"
              onChange={event => { setPhone(event.target.value); setFound(undefined); }} />
          </Label>
          {!found && <Button type="submit" disabled={busy || phone.replace(/\D/g, '').length < 9}><Search aria-hidden="true" /> Buscar</Button>}
        </div>
        {found && (found.person ? <div role="status" className="rounded-lg border bg-muted/40 p-3 text-sm">
          <p className="font-medium">{personName(found.person) || 'Contacto sin nombre'}</p>
          <p className="text-muted-foreground">{found.person.phone || phone}</p>
          {found.cycles.length ? <ul className="mt-2 space-y-1 text-muted-foreground">{found.cycles.map(cycle => <li key={cycle.id}>
            {cycle.course || 'Curso por definir'} · {stages[cycle.stage_slug] ?? cycle.stage_slug}
            {' · '}{cycle.advisor_email ? advisorName(advisors, cycle.advisor_email) : 'Sin asesor'}
          </li>)}</ul>
            : <p className="mt-1 text-muted-foreground">Sin ciclos abiertos.</p>}
          <p className="mt-2 text-xs text-muted-foreground">Mismo curso: se registra el toque. Otro curso: se abre otro ciclo del mismo lead.</p>
        </div> : <p role="status" className="rounded-lg border bg-muted/40 p-3 text-sm">No existe en ONE. Se creará un lead nuevo.</p>)}
        {found && <>
          {!found.person && <div className="grid gap-3 sm:grid-cols-2">
            <Label className="grid gap-1.5">Nombre<Input required value={form.name} onChange={event => update({ name: event.target.value })} /></Label>
            <Label className="grid gap-1.5">Apellido<Input value={form.last_name} onChange={event => update({ last_name: event.target.value })} /></Label>
          </div>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Picker label="Categoría" value={form.category} onChange={value => update({ category: value })}
              options={[['ca', 'CA'], ['ep', 'EP'], ['general', 'Otros']]} />
            {found.person
              ? <Picker label="Canal del toque" value={form.channel} onChange={value => update({ channel: value })} options={touchChannels} />
              : <Label className="grid gap-1.5">Sede<Input value={form.sede} onChange={event => update({ sede: event.target.value })} /></Label>}
          </div>
          <Label className="grid gap-1.5">Curso<Input value={form.course} placeholder="Por definir" onChange={event => update({ course: event.target.value })} /></Label>
          {showSource && !found.person && <Picker label="Fuente (de dónde viene el lead)" value={form.source} onChange={value => update({ source: value })}
            options={(captacionCatalog?.sources ?? [{ slug: 'sin_dato', label: 'Sin dato' }]).filter(item => !('active' in item) || item.active)
              .map(item => [item.slug, item.label] as [string, string])} />}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setFound(undefined)}>Cambiar número</Button>
            {warning && <p role="status" className="text-sm text-muted-foreground">{warning}</p>}
            <Button type="submit" disabled={busy || Boolean(warning)}>{!found.person ? 'Crear lead' : target ? 'Registrar toque' : 'Abrir otro ciclo'}</Button>
          </DialogFooter>
        </>}
      </form>
    </DialogContent>
  </Dialog>;
}

/** Coordinador: importa una plantilla. Los números que ya existen se ignoran; los nuevos quedan para repartir. */
function ImportLeadsDialog({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Array<Record<string, string>>>();
  const [result, setResult] = useState<Awaited<ReturnType<typeof api.importCrmEducationLeads>>>();
  const [busy, setBusy] = useState(false);
  return <Dialog open={open} onOpenChange={next => { setOpen(next); if (!next) { setRows(undefined); setResult(undefined); } }}>
    <DialogTrigger asChild><Button type="button" size="sm" variant="outline"><Upload aria-hidden="true" /> Importar</Button></DialogTrigger>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Importar leads</DialogTitle>
        <DialogDescription>Excel o CSV con la plantilla. Si el teléfono ya existe en ONE, la fila se ignora. Los nuevos quedan en «Para repartir».</DialogDescription>
      </DialogHeader>
      {result ? <div role="status" className="space-y-2 text-sm">
        <p><strong>{result.created}</strong> leads creados · <strong>{result.skipped_existing}</strong> ya existían</p>
        {result.invalid.length > 0 && <div>
          <p className="font-medium">{result.invalid.length} filas no se importaron:</p>
          <ul className="max-h-40 overflow-y-auto text-muted-foreground">{result.invalid.map(item => <li key={item.row}>Fila {item.row}: {item.reason}</li>)}</ul>
        </div>}
        <DialogFooter><DialogClose asChild><Button type="button">Listo</Button></DialogClose></DialogFooter>
      </div> : <div className="grid gap-3">
        <Button type="button" variant="outline" onClick={downloadLeadsTemplate}><Download aria-hidden="true" /> Descargar plantilla</Button>
        <Label className="grid gap-1.5">Archivo
          <Input type="file" accept=".xlsx,.xls,.csv" onChange={event => {
            const file = event.target.files?.[0];
            setRows(undefined);
            if (file) void readLeadsFile(file).then(setRows).catch(() => toast.error('No se pudo leer el archivo.'));
          }} />
        </Label>
        {rows && <p role="status" className="text-sm text-muted-foreground">{rows.length} filas listas para importar.</p>}
        <DialogFooter>
          <DialogClose asChild><Button type="button" variant="outline">Cancelar</Button></DialogClose>
          <Button type="button" disabled={busy || !rows?.length || rows.length > 2000} onClick={() => {
            setBusy(true);
            void api.importCrmEducationLeads(rows!).then(data => { setResult(data); onDone(); })
              .catch((cause: unknown) => toast.error(cause instanceof Error ? cause.message : 'No se pudo importar.'))
              .finally(() => setBusy(false));
          }}>{rows && rows.length > 2000 ? 'Máximo 2000 filas' : 'Importar'}</Button>
        </DialogFooter>
      </div>}
    </DialogContent>
  </Dialog>;
}

/**
 * Ficha del cliente: sus datos, una tarjeta por ciclo abierto y los cerrados en el historial.
 * Se despliega un ciclo a la vez; empieza por el que se eligió en la lista.
 */
function ClientDetail({ row, onBack, onSaved, ...shared }: {
  row: QueueItem;
  live: number;
  onBack: () => void;
  advisors: Advisor[];
  actor: string;
  canAssign: boolean;
  fromTeamView: boolean;
  onSaved: () => void;
  onAssigned: () => void;
}) {
  const { live, advisors, actor, canAssign, fromTeamView } = shared;
  const [items, setItems] = useState<QueueItem[]>();
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [expanded, setExpanded] = useState(row.id);
  // Aquí y no en la tarjeta: al reabrir un ciclo, su tarjeta pasa del historial a los abiertos y se vuelve a montar.
  const [payingId, setPayingId] = useState('');
  const [historyOpen, setHistoryOpen] = useState(Boolean(row.closed_at));
  const [dialog, setDialog] = useState<'family' | 'cycle' | null>(null);
  const personId = row.person.id;
  useEffect(() => {
    let active = true;
    async function load() {
      const result: QueueItem[] = [];
      for (let page = 1; active; page++) {
        const data = await api.listCrmEducationQueue({ view: 'all_cycles', contactId: personId, sort: 'created', page, limit: 100 });
        result.push(...data.items);
        if (!data.items.length || result.length >= data.total) break;
      }
      return result;
    }
    void load().then(data => { if (active) { setItems(data); setError(false); } }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [personId, live, revision]);

  const cycles = items?.length ? items : [row];
  const open = cycles.filter(item => !item.closed_at);
  const closed = cycles.filter(item => item.closed_at);
  const base = cycles.find(item => item.id === expanded) ?? open[0] ?? row;
  const canEdit = open.some(item => canAssign || (actor
    && [item.advisor_email?.toLowerCase(), item.next_action_owner_email?.toLowerCase()].includes(actor)));
  function saved() {
    setRevision(value => value + 1);
    onSaved();
  }
  const card = (item: QueueItem) => {
    const isOpen = expanded === item.id;
    return <li key={item.id} className={`overflow-hidden rounded-xl border bg-card ${isOpen ? 'border-primary/40' : ''}`}>
      <button type="button" aria-expanded={isOpen} onClick={() => setExpanded(isOpen ? '' : item.id)}
        className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-accent/50 focus-visible:bg-accent focus-visible:outline-none">
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate font-semibold">{item.interest_course || 'Curso por definir'}</span>
            {item.unread && <Badge className="h-5 shrink-0 bg-emerald-600 px-1.5 text-[10px] text-white">No leído</Badge>}
          </span>
          <span className="block truncate text-sm text-muted-foreground">
            Alumno: {item.beneficiary ? personName(item.beneficiary) || 'Sin nombre' : 'el mismo cliente'} · {programLabel(item.category)}</span>
          {(fromTeamView || item.advisor_email?.toLowerCase() !== actor) && <span className="block truncate text-xs text-muted-foreground">
            Asesor: {item.advisor_email ? advisorName(advisors, item.advisor_email) : 'Sin asesor'}</span>}
          <CycleAlerts item={item} />
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <StageBadge cycle={item} />
          <span className="text-xs tabular-nums text-muted-foreground">{shortDate.format(new Date(item.closed_at ?? item.created_at))}</span>
        </span>
        <ChevronDown className={`size-4 shrink-0 text-muted-foreground transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {isOpen && <CycleDetail {...shared} row={item} onSaved={saved}
        showPayment={payingId === item.id} setShowPayment={value => setPayingId(value ? item.id : '')} />}
    </li>;
  };

  return <Card className="gap-0 py-0" aria-label={`Ficha de ${personName(row.person) || 'contacto sin nombre'}`}>
    <header className="space-y-3 border-b p-5">
      <Button type="button" variant="ghost" size="sm" className="-ml-2 lg:hidden" onClick={onBack}><ArrowLeft aria-hidden="true" /> Volver a la lista</Button>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Initials name={personName(row.person)} large />
          <div className="min-w-0">
            <h3 className="text-xl font-semibold tracking-tight">{personName(row.person) || 'Contacto sin nombre'}</h3>
            <p className="text-sm text-muted-foreground">{[row.person.phone, row.person.email].filter(Boolean).join(' · ') || 'Sin datos de contacto'}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => setDialog('family')}><UsersRound aria-hidden="true" /> Familia</Button>
          {canEdit && <Button type="button" size="sm" variant="outline" onClick={() => setDialog('cycle')}><Plus aria-hidden="true" /> Otro curso o alumno</Button>}
        </div>
      </div>
    </header>
    <div className="space-y-4 p-4">
      {error && <AlertBanner variant="error">No se pudieron cargar todos los ciclos del cliente.{' '}
        <Button type="button" variant="ghost" onClick={() => setRevision(value => value + 1)}>Reintentar</Button></AlertBanner>}
      <section className="space-y-2" aria-label="Ciclos abiertos">
        <h4 className="text-sm font-semibold">{open.length > 1 ? `Ciclos abiertos (${open.length})` : 'Ciclo abierto'}</h4>
        {open.length ? <ul className="space-y-2">{open.map(card)}</ul>
          : <p className="text-sm text-muted-foreground">{items ? 'No tiene ciclos abiertos.' : 'Cargando ciclos…'}</p>}
      </section>
      {closed.length > 0 && <section className="space-y-2" aria-label="Historial de ciclos">
        <Button type="button" variant="ghost" size="sm" aria-expanded={historyOpen} onClick={() => setHistoryOpen(!historyOpen)}>
          <Clock aria-hidden="true" /> Historial de ciclos ({closed.length})
          <ChevronDown className={historyOpen ? 'rotate-180' : ''} aria-hidden="true" />
        </Button>
        {historyOpen && <ul className="space-y-2">{closed.map(card)}</ul>}
      </section>}
    </div>
    <Dialog open={dialog !== null} onOpenChange={value => { if (!value) setDialog(null); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{dialog === 'cycle' ? 'Otro curso o alumno' : 'Familia y pagos'}</DialogTitle>
          <DialogDescription>{dialog === 'cycle' ? 'Se abre un ciclo nuevo del mismo cliente. Los demás no cambian.'
            : 'Personas de la familia y los pagos de cada alumno.'}</DialogDescription></DialogHeader>
        {dialog && <FamilyPanel key={dialog} adding={dialog === 'cycle'} opportunityId={base.id} contactId={personId} canEdit={canEdit} canMerge={canAssign}
          stageLabel={slug => stages[slug] || 'Etapa sin clasificar'}
          onChanged={() => { if (dialog === 'cycle') setDialog(null); saved(); }} />}
      </DialogContent>
    </Dialog>
  </Card>;
}

type TimelineKind = 'mensajes' | 'llamadas' | 'gestiones' | 'etapas' | 'asesor';
type TimelineItem = { id: string; date: string; kind: TimelineKind; title: string; detail?: string | null; author?: string; url?: string | null };
const timelineFilters: [TimelineKind | 'todo', string][] = [
  ['todo', 'Todo'], ['mensajes', 'Mensajes'], ['llamadas', 'Llamadas'], ['gestiones', 'Gestiones'], ['etapas', 'Etapas'], ['asesor', 'Asesor'],
];
const timelineIcons: Record<TimelineKind, typeof MessageCircle> = {
  mensajes: MessageCircle, llamadas: Phone, gestiones: ClipboardList, etapas: Layers3, asesor: UserRound,
};

function Timeline({ items }: { items: TimelineItem[] }) {
  if (!items.length) return <p className="py-2 text-sm text-muted-foreground">Aún no hay actividad en esta vista.</p>;
  return <ol className="divide-y">{items.map(item => {
    const Icon = timelineIcons[item.kind];
    return <li key={item.id} className="flex gap-3 py-3">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted"><Icon className="size-4 text-muted-foreground" aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <p className="font-medium">{item.title}</p>
          {item.date && <time className="text-xs text-muted-foreground">{dates.format(new Date(item.date))}</time>}
        </div>
        {item.detail && <p className="text-sm text-muted-foreground">{item.detail}</p>}
        {item.author && <p className="text-xs text-muted-foreground">{item.author}</p>}
        {item.url && <a className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline" target="_blank" rel="noreferrer" href={item.url}>
          Abrir conversación <ExternalLink className="size-3" aria-hidden="true" /></a>}
      </div>
    </li>;
  })}</ol>;
}

function StageStepper({ cycle }: { cycle: { stage_slug: string; closed_at: string | null; close_reason: string | null } }) {
  const current = mainStages.indexOf(cycle.closed_at ? cycle.close_reason ?? cycle.stage_slug : cycle.stage_slug);
  if (current < 0) return <p className="text-sm text-muted-foreground">
    {cycle.closed_at ? `Ciclo cerrado: ${stageName(cycle)}.` : `Etapa actual: ${stageName(cycle)}.`}
  </p>;
  const [, dot] = stageTone(cycle);
  return <ol className="-mx-1 flex overflow-x-auto px-1 pb-1" aria-label="Avance de etapas">
    {mainStages.map((slug, index) => {
      const done = index < current;
      const active = index === current;
      return <li key={slug} aria-current={active ? 'step' : undefined} className="relative flex min-w-[4.75rem] flex-1 flex-col items-center gap-1.5 text-center">
        {index > 0 && <span className={`absolute right-1/2 top-2.5 h-px w-full ${index <= current ? dot : 'bg-border'}`} aria-hidden="true" />}
        <span className={`relative grid size-5 place-items-center rounded-full border-2 ${done ? `border-transparent text-white ${stageTones[slug][1]}` : active ? `border-transparent ${dot}` : 'border-border bg-card'}`}>
          {done ? <Check className="size-3" aria-hidden="true" /> : active ? <span className="size-2 rounded-full bg-white" /> : null}
        </span>
        <span className={`text-[11px] leading-tight ${active ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>{stages[slug]}</span>
      </li>;
    })}
  </ol>;
}

/** Un ciclo desplegado dentro de la ficha del cliente: resumen, pagos y actividad. */
function CycleDetail({ live, row, advisors, actor, canAssign, fromTeamView, onSaved, onAssigned, showPayment, setShowPayment }: {
  row: QueueItem;
  showPayment: boolean;
  setShowPayment: (open: boolean) => void;
  live: number;
  advisors: Advisor[];
  actor: string;
  canAssign: boolean;
  fromTeamView: boolean;
  onSaved: () => void;
  onAssigned: () => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState('resumen');
  const [activityFilter, setActivityFilter] = useState<TimelineKind | 'todo'>('todo');
  const [dialog, setDialog] = useState<'assign' | 'contact' | 'not_paid' | 'interest' | null>(null);
  const [notPaidReason, setNotPaidReason] = useState('');
  const [studentOpen, setStudentOpen] = useState(false);
  const [detail, setDetail] = useState<Detail>();
  const [error, setError] = useState<string>();
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  // Quién puede recibirlo (programa, sede y línea del chat) lo dice la API; si no responde, la regla por programa.
  const [allowed, setAllowed] = useState<string[] | 'loading' | null>(null);
  useEffect(() => {
    if (dialog !== 'assign') return;
    let cancelled = false;
    setAllowed('loading');
    void api.listCrmEducationEligibleAdvisors(row.id).then(list => { if (!cancelled) setAllowed(list); },
      () => { if (!cancelled) setAllowed(null); });
    return () => { cancelled = true; };
  }, [dialog, row.id]);
  const eligible = Array.isArray(allowed) ? advisors.filter(item => allowed.includes(item.email.toLowerCase()))
    : allowed === 'loading' ? [] : advisors.filter(item => item.all_programs ||
      (row.category === 'general' ? item.programs.length > 0 : item.programs.includes(row.category)));
  const [target, setTarget] = useState('');
  const [stageDraft, setStageDraft] = useState('');
  const [observationDraft, setObservationDraft] = useState('');
  const [observationAt, setObservationAt] = useState('');
  const [contactResult, setContactResult] = useState('conversation');
  const [channel, setChannel] = useState('whatsapp_corporativo');
  const [correction, setCorrection] = useState('');
  useEffect(() => {
    if (!row.can_open) return;
    let cancelled = false;
    setError(undefined);
    void api.getCrmEducationCycleDetail(row.id).then(data => {
      if (cancelled) return;
      setDetail(data);
      // #10: observación de Caja → abrir Pago con el formulario listo.
      if (data.payment_incomplete || data.payment_unclear || data.sale?.observed_reports?.length || data.next_action_type === 'observacion_caja') {
        setTab('pago');
      }
    }).catch((cause: unknown) => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : 'No se pudo abrir la ficha.');
    });
    return () => { cancelled = true; };
  }, [revision, row.can_open, row.id, live]);

  async function assign() {
    const from = detail?.advisor_email;
    const program = programLabel(row.category);
    if (!await confirm({
      title: `¿${from ? 'Reasignar' : 'Asignar'} este cliente a ${advisorName(advisors, target)}?`,
      description: [
        from ? `• Lo deja ${advisorName(advisors, from)} y ya no le aparecerá en su bandeja de ${program}.` : '• Hoy no tiene asesor.',
        `• Cambian todos sus ciclos abiertos de ${program}. Los demás programas conservan su asesor.`,
        '• El cambio también se envía a mali-whatsapp y Prospectia.',
        '',
        'Si te equivocas, puedes volver a reasignarlo. Los dos cambios quedan en el historial.',
      ].join('\n'),
      confirmLabel: from ? 'Sí, reasignar' : 'Sí, asignar',
    })) return;
    await save(async () => {
      await api.assignCrmEducationOpportunity(row.id, { advisor_email: target });
      onAssigned();
    }, 'Asesor actualizado.');
  }

  async function save(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    try {
      await action();
      toast.success(message);
      setDialog(null);
      setRevision(value => value + 1);
      onSaved();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo guardar la gestión.');
    } finally {
      setBusy(false);
    }
  }
  const cycle = detail ?? row;
  const canManage = Boolean(detail && !detail.closed_at && actor && [
    detail.advisor_email?.toLowerCase(), detail.next_action_owner_email?.toLowerCase(),
  ].includes(actor));
  const observed = detail?.sale?.observed_reports ?? [];
  const selectedReport = observed.find(r => r.id === correction) ?? observed[0];
  // Un ciclo ganado sigue recibiendo cuotas.
  const canPay = canManage || Boolean((selectedReport || detail?.close_reason === 'venta_exitosa')
    && actor && detail?.advisor_email?.toLowerCase() === actor);

  // Mismo criterio que Familia: dueño del ciclo o quien puede asignar (cola del equipo).
  const canAddTouch = Boolean(detail && !detail.closed_at && (canManage || canAssign));
  // La etapa se sincroniza con WA y Prospectia: se cambia en cualquier ciclo guardado en ONE.
  const isOwner = Boolean(actor && [detail?.advisor_email?.toLowerCase(), detail?.next_action_owner_email?.toLowerCase()].includes(actor));
  const canChangeStage = row.origin === 'one' && detail && !detail.closed_at && (isOwner || canAssign);
  const canEditStudent = Boolean(detail && !detail.closed_at && (canManage || canAssign));
  const canReassign = canAssign && fromTeamView && detail && !detail.closed_at && advisors.length > 0;
  const selectedStage = stageDraft || cycle.stage_slug;
  const whatsappChats = detail?.whatsapp_chats ?? [];
  // Solo chats de WhatsApp: conversation_url puede ser de Prospectia, que tiene su propio botón.
  const whatsappUrl = detail?.whatsapp_url || whatsappChats.find(chat => chat.url)?.url;
  // Antes de la línea de tiempo: las llegadas usan el catálogo.
  const captacionCatalog = useCaptacionCatalog();
  const timeline: TimelineItem[] = [
    ...(detail?.stage_history ?? []).map(entry => ({
      id: `stage-${entry.id}`, date: entry.date, kind: 'etapas' as const,
      title: `${stages[entry.previous] || entry.previous} → ${stages[entry.next] || entry.next}`,
      detail: entry.note, author: stageAuthor(entry),
    })),
    ...(detail?.activities ?? []).filter(entry => entry.system === 'anura').map(entry => ({
      id: entry.id, date: entry.occurred_at, kind: 'llamadas' as const,
      title: `${callStatuses[entry.result] || entry.result || 'Llamada'}${entry.direction ? ` · ${entry.direction === 'inbound' ? 'Entrante' : 'Saliente'}` : ''}`,
      detail: entry.notes, author: 'Anura',
    })),
    ...(detail?.activities ?? []).filter(entry => entry.system !== 'anura').map(entry => ({
      id: entry.id, date: entry.occurred_at, kind: 'gestiones' as const,
      title: activityLabels[entry.channel] || 'Gestión',
      detail: entry.notes || activityResults[entry.result] || 'Actividad registrada',
    })),
    // El toque de una llamada o gestión ya está en la línea con su actividad: se repite solo el automático.
    ...(detail?.attempts ?? []).filter(entry => !detail!.activities.some(activity =>
      Math.abs(Date.parse(activity.occurred_at) - Date.parse(entry.created_at)) < 60_000)).map(entry => ({
      id: entry.id, date: entry.created_at, kind: 'gestiones' as const,
      title: entry.kind === 'call' ? 'Intento de llamada' : 'Intento de mensajería', detail: activityLabels[entry.platform] || entry.platform,
    })),
    ...(detail?.ownership ?? []).map((entry, index) => ({
      id: `owner-${index}`, date: entry.created_at, kind: 'asesor' as const,
      title: 'Cambio de asesor', detail: advisorName(advisors, entry.to_email),
    })),
    ...(fromTeamView ? detail?.arrivals ?? [] : []).map(entry => ({
      id: entry.id, date: entry.date, kind: 'mensajes' as const,
      title: `Llegada · ${labelOf(captacionCatalog?.sources, entry.source)} · ${labelOf(captacionCatalog?.mediums, entry.medium)}`,
      detail: [entry.campaign, entry.detail].filter(Boolean).join(' · ') || null, author: labelOf(captacionCatalog?.systems, entry.system) ?? undefined,
    })),
    ...whatsappChats.map(chat => ({
      id: `chat-${chat.id}`, date: chat.date ?? '', kind: 'mensajes' as const,
      title: chat.line_phone ? `Chat de mali-whatsapp · ${chat.line_phone} (${programLabel(chat.line_program)})` : 'Chat de mali-whatsapp',
      detail: `${chat.count} mensaje${chat.count === 1 ? '' : 's'}`, url: chat.url,
    })),
    ...(detail?.prospectia_url ? [{
      id: 'prospectia', date: detail.prospectia_last_at ?? '', kind: 'mensajes' as const,
      title: 'Conversación de Prospectia', detail: detail.prospectia_last_at ? 'Última actividad' : null, url: detail.prospectia_url,
    }] : []),
  ].sort((a, b) => b.date.localeCompare(a.date));
  const traceInfo = captacionInfo(detail ? detail.captacion : row.captacion, captacionCatalog);
  // En Datos del ciclo: 1–2 enlaces (no lista larga de chats/líneas).
  const conversationLinks = [
    ...(whatsappUrl ? [{ label: 'WhatsApp', url: whatsappUrl }] : []),
    ...(detail?.prospectia_url ? [{ label: 'Prospectia', url: detail.prospectia_url }] : []),
  ];
  const inactivitySideLabel = detail?.inactivity_side === 'lead' ? 'Lead'
    : detail?.inactivity_side === 'team' ? 'Asesor'
      : detail?.inactivity_side === 'caja' ? 'Caja' : null;

  return <div className="border-t">
    <div className="space-y-2 px-5 pt-4 empty:hidden">
      {detail && !detail.closed_at && !isOwner && !canAssign && <p className="text-sm text-muted-foreground">
        Lo atiende {detail.advisor_email ? advisorName(advisors, detail.advisor_email) : 'otro asesor'}: puedes verlo, no cambiarlo.</p>}
      {detail?.advisor_email && !detail.closed_at && detail.next_action_owner_email
        && detail.next_action_owner_email.toLowerCase() !== detail.advisor_email.toLowerCase() &&
        <div className="text-sm">
          <Badge variant="secondary">Cobertura temporal</Badge>
          <p>Titular {advisorName(advisors, detail.advisor_email)} · Atiende {advisorName(advisors, detail.next_action_owner_email)}</p>
          <p className="text-muted-foreground">Titular no disponible</p>
        </div>}
      {detail?.requires_review && <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant="secondary">Posible duplicado</Badge>
        <span className="text-muted-foreground">Sus datos coinciden con más de una persona o ciclo.</span>
        {canAssign && <Button type="button" size="sm" variant="outline" disabled={busy}
          onClick={() => void save(() => api.patchCrmEducationOpportunity(row.id, { reviewed: true }), 'Revisión cerrada.')}>Ya lo revisé</Button>}
      </div>}
      {(whatsappUrl || detail?.prospectia_url || canReassign) && <div className="flex flex-wrap gap-2">
        {whatsappUrl && <Button asChild size="sm" className="bg-emerald-700 text-white hover:bg-emerald-800">
          <a href={whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle aria-hidden="true" /> Abrir WhatsApp <ExternalLink className="size-3" aria-hidden="true" /></a>
        </Button>}
        {detail?.prospectia_url && <Button asChild size="sm" variant="outline">
          <a href={detail.prospectia_url} target="_blank" rel="noreferrer">Prospectia <ExternalLink className="size-3" aria-hidden="true" /></a>
        </Button>}
        {canReassign && <Button type="button" size="sm" variant="outline" onClick={() => setDialog('assign')}>
          <UserRoundPlus aria-hidden="true" /> {detail.advisor_email ? 'Reasignar' : 'Asignar'}
        </Button>}
      </div>}
    </div>

    {!row.can_open ? <section className="space-y-4 p-5">
      <SummaryData cycle={cycle} advisors={advisors} traceInfo={traceInfo} conversationLinks={conversationLinks} showCapture={fromTeamView} />
      <p className="text-sm text-muted-foreground">Consulta resumida. El historial está disponible para el asesor y quienes tienen acceso al ciclo.</p>
    </section> : error ? <div className="p-5"><AlertBanner variant="error">{error}</AlertBanner></div>
      : <Tabs value={tab} onValueChange={setTab} className="gap-0">
        <TabsList variant="line" className="w-full justify-start overflow-x-auto border-b px-5">
          <TabsTrigger value="resumen"><ClipboardList aria-hidden="true" /> Resumen</TabsTrigger>
          <TabsTrigger value="pago"><Wallet aria-hidden="true" /> Pagos</TabsTrigger>
          <TabsTrigger value="actividad"><Activity aria-hidden="true" /> Actividad</TabsTrigger>
        </TabsList>

        <TabsContent value="resumen" className="space-y-5 p-5">
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="flex items-center gap-2 font-semibold"><Layers3 className="size-4" aria-hidden="true" /> Etapa comercial</h4>
              <StageBadge cycle={cycle} />
            </div>
            <StageStepper cycle={cycle} />
            {canChangeStage && <div className="flex flex-wrap items-end gap-2">
              <Picker label="Cambiar etapa"
                options={editableStages.map(stage => [stage, stage === 'no_interesado' ? 'No interesado (cerrar ciclo)' : stages[stage]])}
                value={editableStages.includes(selectedStage) ? selectedStage : ''}
                onChange={setStageDraft} />
              <Button type="button" disabled={busy || !stageDraft || stageDraft === cycle.stage_slug}
                onClick={() => void save(async () => {
                  await api.patchCrmEducationOpportunity(row.id, { stage_slug: stageDraft });
                  setStageDraft('');
                }, 'Etapa guardada en ONE.')}>Guardar etapa</Button>
            </div>}
          </section>

          <section className="space-y-3 rounded-xl border border-primary/20 bg-primary/5 p-4" aria-label="Observación">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-card"><ClipboardList className="size-5 text-primary" aria-hidden="true" /></span>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-muted-foreground">Observación</p>
                  <p className={detail?.observation ? 'font-medium' : 'text-sm text-muted-foreground'}>{detail?.observation?.text || 'Sin observación en esta etapa.'}</p>
                  {detail?.observation && <p className="text-xs text-muted-foreground">
                    {advisorName(advisors, detail.observation.actor)} · {dates.format(new Date(detail.observation.date))}
                  </p>}
                  {detail?.observation?.remind_at && <p className="text-xs font-medium text-primary">
                    En Pendientes el {shortDate.format(new Date(detail.observation.remind_at))}</p>}
                </div>
              </div>
            </div>
            {canChangeStage && <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
              event.preventDefault();
              const text = observationDraft.trim();
              if (!text) return;
              void save(async () => {
                await api.patchCrmEducationOpportunity(row.id, {
                  observation: text,
                  // Mediodía de Lima: el día no cambia por zona horaria.
                  observation_at: observationAt ? new Date(`${observationAt}T12:00:00-05:00`).toISOString() : undefined,
                });
                setObservationDraft('');
                setObservationAt('');
              }, 'Observación guardada.');
            }}>
              {/* Texto libre por ahora; pasará a una lista cerrada por etapa. */}
              <Label className="grid flex-1 gap-1 text-xs text-muted-foreground">
                Nueva observación
                <Input className="bg-card" value={observationDraft} maxLength={500} placeholder="Qué pasó o en qué quedó"
                  onChange={event => setObservationDraft(event.target.value)} />
              </Label>
              <Label className="grid gap-1 text-xs text-muted-foreground">
                Recordar el (opcional)
                <Input type="date" className="bg-card" value={observationAt} min={limaDay(new Date())}
                  onChange={event => setObservationAt(event.target.value)} />
              </Label>
              <Button type="submit" disabled={busy || !observationDraft.trim()}>Guardar</Button>
            </form>}
          </section>

          <section className="flex flex-wrap items-center justify-between gap-2 border-t pt-5" aria-label="Alumno">
            <div className="min-w-0">
              <h4 className="flex items-center gap-2 font-semibold"><UserRound className="size-4" aria-hidden="true" /> Alumno</h4>
              <p className="text-sm">{personName(cycle.beneficiary ?? cycle.person) || 'Sin nombre'}{cycle.beneficiary ? '' : ' (el mismo cliente)'}</p>
              {detail && <p className="text-xs text-muted-foreground">{detail.missing_fields?.length
                ? `Falta para reportar un pago: ${detail.missing_fields.join(', ')}`
                : `Doc. ${(detail.beneficiary ?? detail.person).document_id}`}</p>}
            </div>
            {detail && <Button type="button" variant="outline" size="sm" onClick={() => setStudentOpen(true)}>
              {canEditStudent ? 'Editar alumno' : 'Ver alumno'}</Button>}
          </section>

          <section className="space-y-3 border-t pt-5" aria-label="Estado del ciclo">
            <h4 className="flex items-center gap-2 font-semibold"><Clock className="size-4" aria-hidden="true" /> Estado del ciclo</h4>
            {!detail ? <p role="status" className="text-sm text-muted-foreground">Cargando ficha…</p> : <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs text-muted-foreground">Sin actividad</dt>
                <dd className="font-medium">
                  {detail.inactive_days == null ? '—' : `${detail.inactive_days} días`}
                  {detail.inactivity_threshold_days != null ? ` de ${detail.inactivity_threshold_days}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Toques sin respuesta</dt>
                <dd className="font-medium">{detail.touch_count ?? 0} / {detail.touch_limit ?? 8}</dd>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <dt className="text-xs text-muted-foreground">Última</dt>
                <dd className="font-medium">
                  {detail.last_interaction_at
                    ? `${inactivitySideLabel ? `${inactivitySideLabel} · ` : ''}${dates.format(new Date(detail.last_interaction_at))}`
                    : 'Sin registro'}
                </dd>
              </div>
            </dl>}
          </section>

          <section className="space-y-3 border-t pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="flex items-center gap-2 font-semibold"><UserRound className="size-4" aria-hidden="true" /> Datos del ciclo</h4>
              {canChangeStage && <Button type="button" variant="outline" size="sm" onClick={() => setDialog('interest')}>Editar curso de interés</Button>}
            </div>
            <SummaryData cycle={cycle} advisors={advisors} traceInfo={traceInfo} conversationLinks={conversationLinks} showCapture={fromTeamView} />
          </section>

          <section className="space-y-1 border-t pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="flex items-center gap-2 font-semibold"><Activity className="size-4" aria-hidden="true" /> Actividad reciente</h4>
              <div className="flex flex-wrap items-center gap-2">
                {canAddTouch && <Button type="button" variant="outline" size="sm" onClick={() => setDialog('contact')}>
                  <Phone aria-hidden="true" /> Añadir toque</Button>}
                <Button type="button" variant="link" size="sm" onClick={() => setTab('actividad')}>Ver historial <ArrowRight aria-hidden="true" /></Button>
              </div>
            </div>
            {!detail ? <p role="status" className="text-sm text-muted-foreground">Cargando ficha…</p> : <Timeline items={timeline.slice(0, 3)} />}
          </section>
        </TabsContent>

        <TabsContent value="actividad" className="space-y-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="group" aria-label="Filtrar actividad" className="-mx-1 flex gap-1 overflow-x-auto px-1">
              {timelineFilters.map(([id, label]) => <Button key={id} type="button" size="sm" aria-pressed={activityFilter === id}
                variant={activityFilter === id ? 'secondary' : 'ghost'} className="shrink-0" onClick={() => setActivityFilter(id)}>{label}</Button>)}
            </div>
            {canAddTouch && <Button type="button" variant="outline" size="sm" onClick={() => setDialog('contact')}>
              <Phone aria-hidden="true" /> Añadir toque</Button>}
          </div>
          {detail?.whatsapp_history_unavailable && <p className="text-sm text-muted-foreground">El historial de chats de mali-whatsapp no está disponible por ahora.</p>}
          {!detail ? <p role="status" className="text-sm text-muted-foreground">Cargando ficha…</p>
            : <Timeline items={timeline.filter(item => activityFilter === 'todo' || item.kind === activityFilter)} />}
        </TabsContent>

        <TabsContent value="pago" className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-semibold">Pagos</h4>
            {canPay && detail && <Button size="sm" onClick={() => setShowPayment(true)}>{selectedReport ? 'Corregir pago' : 'Reportar pago'}</Button>}
          </div>
          {detail?.payment_unclear && <AlertBanner variant="info">
            <p className="font-medium">¿El cliente pagó?</p>
            <p>{[detail.payment_unclear.amount != null && `Hay una venta de S/ ${detail.payment_unclear.amount.toFixed(2)}`,
              detail.payment_unclear.code && `operación ${detail.payment_unclear.code}`].filter(Boolean).join(', ') || 'El ciclo figura con un pago en revisión'}, sin
              reportar a Caja{detail.closed_at ? ' y el ciclo está cerrado' : ''}.</p>
            {isOwner ? <div className="mt-2 flex flex-wrap gap-2">
              <Button type="button" size="sm" disabled={busy} onClick={() => void save(
                () => api.resolveCrmEducationUnclearPayment(row.id, { paid: true }).then(() => setShowPayment(true)),
                detail.closed_at ? 'Ciclo reabierto. Reporta el pago.' : 'Reporta el pago.')}>Sí pagó: reportar</Button>
              <Button type="button" size="sm" variant="outline" disabled={busy}
                onClick={() => { setNotPaidReason(''); setDialog('not_paid'); }}>No pagó</Button>
            </div> : <p>Lo confirma el asesor del ciclo.</p>}
          </AlertBanner>}
          {detail?.payment_incomplete && !detail.payment_unclear && <AlertBanner variant="info">
            Este ciclo figura en revisión, pero no tiene una venta vinculada. Comprueba el participante,
            el importe y la operación antes de reportar. Si el pago ya existe, avisa a tu coordinador.
          </AlertBanner>}
          {selectedReport && <Label className="grid gap-1">Pago observado
            <select value={selectedReport.id} onChange={event => setCorrection(event.target.value)} disabled={busy}>
              {observed.map(r => <option key={r.id} value={r.id}>{r.code} · S/ {r.amount} · {r.note}</option>)}
            </select>
            <AlertBanner variant="info">{selectedReport.note}</AlertBanner>
          </Label>}
          {!selectedReport && detail?.next_action_type === 'observacion_caja' && <AlertBanner variant="info">
            Caja observó este pago{detail.observation?.text ? `: ${detail.observation.text.replace(/^Caja:\s*/i, '')}` : '.'}
            {' '}Completa los datos o vuelve a reportar.
          </AlertBanner>}
          {!detail ? <p role="status" className="text-sm text-muted-foreground">Cargando ficha…</p>
            : <ol className="grid gap-3 sm:grid-cols-3">
              {(() => {
                // Semáforo: gris = no empieza, ámbar = en curso, rojo = Caja observó, verde = listo.
                const sale = detail.sale;
                const pending = sale?.pending_reports?.length ?? 0;
                const isObserved = observed.length > 0;
                const won = sale?.status === 'won';
                return [
                  { label: 'Comprobante', tone: isObserved ? 'rojo' : sale ? 'verde' : 'gris',
                    value: isObserved ? 'Observado: corrígelo' : pending ? `${pending} en Caja` : sale?.reported_txn_code ? `Recibido · ${sale.reported_txn_code}` : sale ? 'Registrado' : 'Sin comprobante' },
                  { label: 'Validación de Caja', tone: won ? 'verde' : isObserved ? 'rojo' : pending ? 'ambar' : 'gris',
                    value: isObserved ? 'Observado' : sale ? humanize(sale.payment_status) : 'Por iniciar' },
                  { label: 'Venta', tone: won ? 'verde' : sale?.status === 'cancelled' ? 'rojo' : sale ? 'ambar' : 'gris',
                    value: won ? 'Confirmada' : sale?.status === 'cancelled' ? 'Anulada' : 'Pendiente' },
                ];
              })().map(({ label, tone, value }) => <li key={label} className={`rounded-lg border p-3 ${{
                gris: '', ambar: 'border-amber-400 bg-amber-50 dark:bg-amber-950/30',
                rojo: 'border-red-400 bg-red-50 dark:bg-red-950/30', verde: 'border-emerald-400 bg-emerald-50 dark:bg-emerald-950/30',
              }[tone]}`}>
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  {tone === 'verde' ? <Check className="size-3.5 text-emerald-600" aria-hidden="true" />
                    : <span className={`size-2 rounded-full ${{ gris: 'bg-border', ambar: 'bg-amber-500', rojo: 'bg-red-500' }[tone]}`} aria-hidden="true" />} {label}
                </p>
                <p className="font-medium">{value}</p>
              </li>)}
            </ol>}
          {detail?.sale && <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
            {detail.sale.amount_agreed != null && <div><dt className="text-xs text-muted-foreground">Importe acordado</dt><dd>S/ {detail.sale.amount_agreed.toFixed(2)}</dd></div>}
            {detail.sale.amount_applied != null && <div><dt className="text-xs text-muted-foreground">Pagado</dt><dd>S/ {detail.sale.amount_applied.toFixed(2)}</dd></div>}
            <div><dt className="text-xs text-muted-foreground">Saldo</dt><dd>S/ {detail.sale.balance.toFixed(2)}</dd></div>
          </dl>}
          {detail?.sale?.pending_reports && detail.sale.pending_reports.length > 0 && <div className="space-y-1 text-sm">
            <p className="font-medium">Reportes en Caja ({detail.sale.pending_reports.length})</p>
            <ul className="space-y-1 text-muted-foreground">
              {detail.sale.pending_reports.map(r => <li key={r.id}>
                S/ {r.amount.toFixed(2)}
                {r.reported_txn_code ? ` · ${r.reported_txn_code}` : ''}
                {r.reported_method ? ` · ${r.reported_method}` : ''}
              </li>)}
            </ul>
          </div>}
          {detail && <PaymentDialog open={showPayment} onOpenChange={setShowPayment} opportunityId={row.id}
            category={row.category} detail={detail} correction={selectedReport}
            canChooseStudent={canManage && !detail.sale?.pending_reports?.length}
            onChanged={() => setRevision(value => value + 1)}
            onReported={() => { setRevision(value => value + 1); onSaved(); }} />}
        </TabsContent>
      </Tabs>}

    <Dialog open={studentOpen} onOpenChange={setStudentOpen}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader><DialogTitle>Alumno de este ciclo</DialogTitle>
          <DialogDescription>{cycle.interest_course || 'Curso por definir'}. El cambio no afecta a los otros ciclos.</DialogDescription></DialogHeader>
        {detail && <StudentEditor detail={detail} disabled={!canEditStudent} canChoose={!detail.sale?.pending_reports?.length}
          onChanged={() => { setRevision(value => value + 1); onSaved(); }} />}
      </DialogContent>
    </Dialog>
    <Dialog open={dialog !== null} onOpenChange={open => { if (!open) setDialog(null); }}>
      <DialogContent>
        {dialog === 'assign' && <>
          <DialogHeader><DialogTitle>{detail?.advisor_email ? 'Reasignar lead' : 'Asignar lead'}</DialogTitle>
            <DialogDescription>El cambio se propaga a mali-whatsapp y Prospectia.</DialogDescription></DialogHeader>
          <p className="text-sm text-muted-foreground">Se actualizarán todos los ciclos abiertos de esta persona en {programLabel(row.category)}. Los demás programas conservan su asesor.</p>
          {allowed === 'loading' ? <p className="text-sm text-muted-foreground">Buscando quién puede atenderlo…</p>
            : !eligible.length && <p>No hay asesores que puedan atender este programa y su línea de WhatsApp.</p>}
          <Picker label="Asesor" options={eligible.map(item => [item.email, item.name])} value={target} onChange={setTarget} />
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">Cancelar</Button></DialogClose>
            <Button disabled={busy || !target || target === detail?.advisor_email} onClick={() => void assign()}>Guardar</Button>
          </DialogFooter>
        </>}
        {dialog === 'interest' && <>
          <DialogHeader><DialogTitle>Curso de interés</DialogTitle>
            <DialogDescription>Solo actualiza este ciclo. No reserva vacante ni reporta un pago; el horario se elige al reportarlo.</DialogDescription></DialogHeader>
          <InterestForm category={row.category} course={cycle.interest_course} sede={cycle.interest_sede} busy={busy}
            onSave={body => void save(() => api.patchCrmEducationOpportunity(row.id, body), 'Curso de interés actualizado.')} />
        </>}
        {dialog === 'not_paid' && <>
          <DialogHeader><DialogTitle>El cliente no pagó</DialogTitle>
            <DialogDescription>Se descarta este pago y sale de Pendientes. Úsalo también si ya se reportó en otro ciclo. Queda en el historial.</DialogDescription></DialogHeader>
          <Label className="grid gap-1.5">Motivo
            <Input value={notPaidReason} maxLength={500} onChange={event => setNotPaidReason(event.target.value)} placeholder="Ej. Se arrepintió antes de pagar" />
          </Label>
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">Cancelar</Button></DialogClose>
            <Button disabled={busy || !notPaidReason.trim()} onClick={() => void save(
              () => api.resolveCrmEducationUnclearPayment(row.id, { paid: false, note: notPaidReason }), 'Pago descartado.')}>Descartar pago</Button>
          </DialogFooter>
        </>}
        {dialog === 'contact' && <>
          <DialogHeader><DialogTitle>Añadir toque</DialogTitle>
            <DialogDescription>Sobre este ciclo (sin buscar ni crear persona). WhatsApp corporativo es el número del asesor; no envía por mali-whatsapp. Un toque por canal al día.</DialogDescription></DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Picker label="Canal" options={touchChannels} value={channel} onChange={setChannel} />
            <Picker label="Resultado" options={[['conversation', 'Hubo conversación'], ['no_exchange', 'Sin respuesta']]} value={contactResult} onChange={setContactResult} />
          </div>
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">Cancelar</Button></DialogClose>
            <Button disabled={busy} onClick={() => void save(
              () => api.firstContactCrmEducationOpportunity(row.id, {
                outcome: contactResult as 'conversation' | 'no_exchange',
                channel: channel === 'llamada' ? 'call' : channel === 'manual' ? 'other' : channel as 'whatsapp_corporativo' | 'presencial' | 'correo',
              }), 'Toque registrado.',
            )}>Añadir toque</Button>
          </DialogFooter>
        </>}
      </DialogContent>
    </Dialog>
  </div>;
}

/** Programa de la línea o del ciclo: CA, EP, General, Centro… */
function programLabel(slug?: string | null) {
  const value = String(slug ?? 'general');
  return value === 'ca' || value === 'ep' ? value.toUpperCase() : value.charAt(0).toUpperCase() + value.slice(1);
}

function SummaryData({ cycle, advisors, traceInfo, conversationLinks, showCapture }: {
  showCapture: boolean;
  cycle: { advisor_email?: string | null; interest_course: string | null; interest_sede: string | null; beneficiary: { name: string | null; last_name: string | null } | null };
  advisors: Advisor[];
  traceInfo: { source: string; medium: string; campaign: string };
  conversationLinks: Array<{ label: string; url: string }>;
}) {
  return <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
    {[
      ['Asesor comercial', advisorName(advisors, cycle.advisor_email)],
      ['Curso de interés', cycle.interest_course || 'Por definir'],
      ['Sede', cycle.interest_sede || 'Por definir'],
      ...(showCapture ? [['Fuente', traceInfo.source],
      ['Medio', traceInfo.medium],
      ['Campaña o detalle', traceInfo.campaign]] : []),
    ].map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-medium">{value}</dd></div>)}
    <div>
      <dt className="text-xs text-muted-foreground">Conversaciones</dt>
      <dd className="font-medium">
        {conversationLinks.length === 0 ? 'Sin conversación' : <span className="flex flex-wrap gap-x-3 gap-y-1">
          {conversationLinks.map(link => (
            <a key={link.label} href={link.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline">
              {link.label} <ExternalLink className="size-3" aria-hidden="true" />
            </a>
          ))}
        </span>}
      </dd>
    </div>
  </dl>;
}
