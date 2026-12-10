import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  Activity, ArrowLeft, ArrowRight, CalendarClock, Check, ChevronRight, CircleAlert, ClipboardList, ExternalLink,
  Layers3, ListChecks, MessageCircle, Phone, Search, SlidersHorizontal, UserRound, UserRoundPlus, Wallet,
} from 'lucide-react';
import { AlertBanner, EmptyState, TableShellSkeleton } from '@/components/feedback';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/contexts/toast-context';
import { api, type EducationCategoryScope } from '@/lib/api';
import {
  Badge, Button, Card, Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader,
  DialogTitle, DialogTrigger, Input, Label, Pagination, Popover, PopoverContent, PopoverTrigger,
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
  Tabs, TabsContent, TabsList, TabsTrigger,
} from '@/components/ui';

type Advisor = Awaited<ReturnType<typeof api.listCrmEducationAdvisors>>[number];
type Queue = Awaited<ReturnType<typeof api.listCrmEducationQueue>>;
type QueueItem = Queue['items'][number];
type Detail = Awaited<ReturnType<typeof api.getCrmEducationCycleDetail>>;
type Mode = 'advisor' | 'team';
type View = 'cycles' | 'queue' | 'shifts' | 'management';
type QueueParams = NonNullable<Parameters<typeof api.listCrmEducationQueue>[0]>;
const pageSize = 25;
const weekdays = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const stageSystems: Record<string, string> = {
  mali_one: 'ONE', mali_whatsapp: 'MALI Whatsapp', prospectia: 'Prospectia', anura: 'Anura',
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
const editableStages = [
  'por_contactar', 'contactado', 'evaluando', 'interesado', 'promesa_de_compra',
  'no_interesado', 'sin_respuesta', 'inactividad',
];
const callStatuses: Record<string, string> = {
  reached: 'Contestó', no_answer: 'No contestó', attempted: 'No se completó',
  left_voicemail: 'Buzón de voz', bounced: 'Rebotó',
};
const TEAM = '__team__';
/** Canal de origen (por dónde llegó) según EducacionOpportunity.channel. */
const originLabels: Record<string, string> = {
  wa_mirror: 'mali-whatsapp', prospectia: 'Prospectia', widget: 'Formulario web', web: 'Formulario web',
  meta: 'Meta Lead Ads', tiktok: 'TikTok Lead Ads', anura: 'Anura', manual: 'Registro manual',
};

/** Trazabilidad: dónde está guardado el ciclo y por dónde llegó. */
function trace(origin: 'one' | 'wa' | undefined, channel?: string | null) {
  const stored = origin === 'wa' ? 'mali-whatsapp' : 'MALI ONE';
  const arrived = origin === 'wa' ? 'mali-whatsapp' : originLabels[channel ?? ''] ?? (channel || 'Sin canal');
  return { stored, arrived };
}
const activityLabels: Record<string, string> = { call: 'Llamada', whatsapp: 'WhatsApp', email: 'Correo', observation: 'Observación' };
const activityResults: Record<string, string> = {
  attempted: 'Intento registrado', reached: 'Contacto efectivo', no_answer: 'Sin respuesta',
  left_voicemail: 'Buzón de voz', bounced: 'Mensaje rechazado',
};
type ListTab = {
  id: string; label: string; params: QueueParams;
  kpi?: { label: string; note: string; icon: typeof Layers3; tone: string };
};
const kpiTones = {
  open: 'bg-primary/10 text-primary', late: 'bg-destructive/10 text-destructive', other: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
};
/** Pestañas por prioridad sobre las vistas que ya ofrece la cola. */
const listTabs: Record<Exclude<View, 'shifts' | 'management'>, ListTab[]> = {
  cycles: [
    { id: 'open', label: 'Activos', params: { view: 'portfolio', cycleState: 'open' },
      kpi: { label: 'Mis ciclos abiertos', note: 'En seguimiento', icon: Layers3, tone: kpiTones.open } },
    { id: 'overdue', label: 'Vencidos', params: { view: 'my_pending', task: 'overdue' },
      kpi: { label: 'Acciones vencidas', note: 'Requieren atención', icon: CircleAlert, tone: kpiTones.late } },
    { id: 'pending', label: 'Con tarea', params: { view: 'portfolio', task: 'registered' },
      kpi: { label: 'Con próxima acción', note: 'Tareas programadas', icon: ListChecks, tone: kpiTones.other } },
    { id: 'closed', label: 'Cerrados', params: { view: 'portfolio', cycleState: 'closed' } },
    { id: 'all', label: 'Todos', params: { view: 'portfolio' } },
  ],
  queue: [
    { id: 'all_open', label: 'Activos', params: { view: 'all_open' },
      kpi: { label: 'Ciclos abiertos', note: 'En seguimiento', icon: Layers3, tone: kpiTones.open } },
    { id: 'overdue', label: 'Vencidos', params: { view: 'overdue' },
      kpi: { label: 'Acciones vencidas', note: 'Requieren atención', icon: CircleAlert, tone: kpiTones.late } },
    { id: 'unassigned', label: 'Sin asignar', params: { view: 'unassigned' },
      kpi: { label: 'Sin asignar', note: 'Pendientes de repartir', icon: UserRoundPlus, tone: kpiTones.other } },
    { id: 'closed', label: 'Cerrados', params: { view: 'closed' } },
    { id: 'all_cycles', label: 'Todos', params: { view: 'all_cycles' } },
  ],
};
/** Recorrido principal del ciclo, para la barra de avance. */
const mainStages = ['por_contactar', 'contactado', 'evaluando', 'interesado', 'promesa_de_compra', 'pago_reportado', 'venta_exitosa'];
const nextActionLabels: Record<string, string> = {
  primer_contacto: 'Primer contacto', reintento: 'Reintento', contacto_acordado: 'Contacto acordado',
  consultar_pago: 'Consultar por el pago prometido', completar_ficha: 'Completar ficha para facturación', otro: 'Otro',
};
const limaDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' });
const limaTime = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', timeStyle: 'short' });
type Due = { label: string; tone: 'late' | 'today' | 'muted' };

function dueState(item: { next_action_at: string | null; closed_at: string | null }): Due {
  if (item.closed_at) return { label: 'Cerrado', tone: 'muted' };
  if (!item.next_action_at) return { label: 'Sin programar', tone: 'muted' };
  const at = new Date(item.next_action_at);
  if (at.getTime() <= Date.now()) return { label: 'Vencida', tone: 'late' };
  if (limaDay.format(at) === limaDay.format(new Date())) return { label: `Hoy, ${limaTime.format(at)}`, tone: 'today' };
  return { label: dates.format(at), tone: 'muted' };
}

function DueLabel({ due }: { due: Due }) {
  const tone = due.tone === 'late' ? 'text-destructive' : due.tone === 'today' ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground';
  const Icon = due.tone === 'late' ? CircleAlert : CalendarClock;
  return <span className={`inline-flex items-center gap-1 text-xs font-medium ${tone}`}><Icon className="size-3.5" aria-hidden="true" />{due.label}</span>;
}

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

export function CrmEducacionColaPanel({ categoria, teamWorkContent, onTeamWorkChange, onAssociatePayment }: {
  categoria: EducationCategoryScope;
  teamWorkContent: ReactNode;
  onTeamWorkChange: (active: boolean) => void;
  onAssociatePayment: (id: number) => void;
}) {
  const { user } = useAuth();
  const [mode, setMode] = useState<Mode>('advisor');
  const [view, setView] = useState<View>('cycles');
  const [advisors, setAdvisors] = useState<Advisor[]>();
  const [advisor, setAdvisor] = useState('');
  const [advisorError, setAdvisorError] = useState(false);
  const [refreshDirectory, setRefreshDirectory] = useState(0);
  const email = user?.email.toLowerCase() ?? '';
  const viewAsKey = `crm-educacion:ver-como:${email}`;
  const restoredViewAs = useRef(false);
  const viewAsOptions: [string, string][] = (advisors ?? []).map(item => [item.email, item.name]);
  if (advisor && !viewAsOptions.some(([id]) => id === advisor)) viewAsOptions.unshift([advisor, advisor]);

  useEffect(() => {
    let cancelled = false;
    void api.listCrmEducationAdvisors().then(data => {
      if (!cancelled) {
        setAdvisors(data);
        restoreViewAs();
        setAdvisorError(false);
      }
    }).catch(() => {
      if (!cancelled) {
        setAdvisorError(true);
        restoreViewAs();
      }
    });
    return () => { cancelled = true; };
  }, [email, refreshDirectory]);

  // «Ver como» se conserva por usuario en este navegador.
  function restoreViewAs() {
    if (restoredViewAs.current || !email) return setAdvisor(current => current || email);
    restoredViewAs.current = true;
    const saved = localStorage.getItem(viewAsKey);
    if (saved === TEAM) {
      setAdvisor(current => current || email);
      openMode('team');
    } else {
      setAdvisor(current => current || saved || email);
    }
  }

  function openMode(next: Mode) {
    setMode(next);
    setView(next === 'advisor' ? 'cycles' : 'queue');
  }
  useEffect(() => {
    onTeamWorkChange(view === 'management');
    return () => onTeamWorkChange(false);
  }, [view, onTeamWorkChange]);


  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-64">
        <Picker label="Ver como" value={mode === 'team' ? TEAM : advisor}
          options={[[TEAM, 'Coordinador · todo el equipo'], ...viewAsOptions]}
          onChange={value => {
            localStorage.setItem(viewAsKey, value);
            if (value === TEAM) return openMode('team');
            setAdvisor(value);
            openMode('advisor');
          }} />
      </div>
      <CommercialStageLegend />
    </div>
    {advisorError && <AlertBanner variant="error">
      No se pudo cargar la lista de asesores. <Button type="button" variant="ghost" onClick={() => setRefreshDirectory(value => value + 1)}>Reintentar</Button>
    </AlertBanner>}
    <div className="flex flex-wrap items-end justify-between gap-3">
      <h2 className="text-2xl font-semibold tracking-tight">
        {mode === 'team' ? 'Equipo de Educación' : advisor ? `Bandeja de ${advisorName(advisors ?? [], advisor)}` : 'Bandeja del asesor'}
      </h2>

    </div>
    <Tabs value={view} onValueChange={value => setView(value as View)}>
      {mode === 'team' && <TabsList aria-label="Trabajo del equipo">
          <TabsTrigger value="queue">Cola del equipo</TabsTrigger>
          <TabsTrigger value="shifts">Turnos</TabsTrigger>
          <TabsTrigger value="management">Gestión de WhatsApp</TabsTrigger>
      </TabsList>}
      {view === 'management' ? <TabsContent value="management">{teamWorkContent}</TabsContent> : view === 'shifts' ? <TabsContent value="shifts"><TeamShifts advisors={advisors ?? []} /></TabsContent>
        : <TabsContent value={view} className="pt-2">
          <CycleList key={`${view}:${categoria}:${advisor}`} categoria={categoria}
            onAssociatePayment={onAssociatePayment} view={view} advisors={advisors ?? []} actor={email}
            advisor={view === 'queue' ? 'all' : advisor}
            ready={view === 'queue' || Boolean(advisors) || advisorError}
            onOwnersChanged={() => setRefreshDirectory(value => value + 1)} />
        </TabsContent>}
    </Tabs>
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
        <section className="grid gap-2 border-t pt-3">
          <p className="text-muted-foreground">{catalog.next_action_note}</p>
        </section>
      </>}
      <DialogFooter>
        <DialogClose asChild><Button type="button" variant="outline">Cerrar</Button></DialogClose>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function TeamShifts({ advisors }: { advisors: Advisor[] }) {
  const [shifts, setShifts] = useState<Awaited<ReturnType<typeof api.listCrmEducationShifts>>>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void api.listCrmEducationShifts().then(data => {
      if (!cancelled) setShifts(data);
    }).catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, []);
  if (error) return <AlertBanner variant="error">No se pudieron cargar los turnos.</AlertBanner>;
  if (!shifts) return <TableShellSkeleton rows={4} cols={3} density="compact" />;
  if (!shifts.length) return <div className="space-y-3">
    <p className="text-sm text-muted-foreground">Aún no hay turnos registrados. Esta es la cartera por asesor.</p>
    <Card className="gap-0 py-0"><Table>
      <TableHeader><TableRow><TableHead>Asesor</TableHead><TableHead>Ciclos</TableHead></TableRow></TableHeader>
      <TableBody>{advisors.map(advisor => <TableRow key={advisor.email}><TableCell>{advisor.name}</TableCell><TableCell>{advisor.cycles}</TableCell></TableRow>)}</TableBody>
    </Table></Card>
  </div>;
  return <Card className="gap-0 py-0"><Table>
    <TableHeader><TableRow><TableHead>Día</TableHead><TableHead>Horario</TableHead><TableHead>Asesor</TableHead></TableRow></TableHeader>
    <TableBody>{shifts.map(shift => <TableRow key={shift.id}>
      <TableCell>{weekdays[shift.weekday]}</TableCell>
      <TableCell>{shift.startTime} a {shift.endTime}</TableCell>
      <TableCell>{advisorName(advisors, shift.advisorEmail)}</TableCell>
    </TableRow>)}</TableBody>
  </Table></Card>;
}

/**
 * Avisos en vivo de la API (cambios desde ONE, mali-whatsapp, Prospectia o Anura).
 * Devuelve un contador que sube como máximo una vez por segundo; con la pestaña oculta espera a que vuelva.
 */
function useLiveRefresh() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const source = new EventSource('/api/crm-educacion/events', { withCredentials: true });
    let timer: number | undefined;
    let pending = false;
    const fire = () => {
      timer = undefined;
      if (document.hidden) pending = true;
      else setTick(value => value + 1);
    };
    source.onmessage = () => { timer ??= window.setTimeout(fire, 1000); };
    const onVisible = () => {
      if (!document.hidden && pending) {
        pending = false;
        setTick(value => value + 1);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      source.close();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return tick;
}

function CycleList({ categoria, view, advisors, actor, advisor, ready, onOwnersChanged, onAssociatePayment }: {
  categoria: EducationCategoryScope;
  view: Exclude<View, 'shifts' | 'management'>;
  advisors: Advisor[];
  actor: string;
  advisor: string;
  ready: boolean;
  onAssociatePayment: (id: number) => void;
  onOwnersChanged: () => void;
}) {
  const tabs = listTabs[view];
  const [tab, setTab] = useState(tabs[0].id);
  const [query, setQuery] = useState('');
  const [teamAdvisor, setTeamAdvisor] = useState('all');
  const [system, setSystem] = useState('all');
  const [origin, setOrigin] = useState('all');
  const [interaction, setInteraction] = useState('all');
  const [page, setPage] = useState(1);
  const [queue, setQueue] = useState<Queue>();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [selection, setSelection] = useState('');
  const [revision, setRevision] = useState(0);
  const [relatedRow, setRelatedRow] = useState<QueueItem>();
  const row = relatedRow ?? queue?.items.find(item => item.id === selection);
  const live = useLiveRefresh();
  // Recarga por aviso en vivo: sin esqueleto de carga y sin cerrar la ficha abierta.
  const lastLive = useRef(live);
  const rowRef = useRef(row);
  rowRef.current = row;
  const owner = view === 'queue' ? (teamAdvisor === 'all' ? undefined : teamAdvisor) : advisor || undefined;
  const advanced = [system, origin, interaction].filter(value => value !== 'all').length;

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const quiet = live !== lastLive.current;
    lastLive.current = live;
    if (!quiet) {
      setLoading(true);
      setError(undefined);
    }
    const timeout = window.setTimeout(() => {
      void api.listCrmEducationQueue({
        ...tabs.find(item => item.id === tab)!.params,
        categoria, limit: pageSize, page, advisor: owner, query,
        system: system === 'all' ? undefined : system as QueueParams['system'],
        origin: origin === 'all' ? undefined : origin as QueueParams['origin'],
        interaction: interaction === 'all' ? undefined : interaction as QueueParams['interaction'],
      }).then(result => {
        if (cancelled) return;
        const open = rowRef.current;
        if (quiet && open && !result.items.some(item => item.id === open.id)) setRelatedRow(open);
        setQueue(result);
      }).catch((cause: unknown) => {
        if (!cancelled && !quiet) setError(cause instanceof Error ? cause.message : 'No se pudo cargar la lista.');
      }).finally(() => { if (!cancelled) setLoading(false); });
    }, query ? 250 : 0);
    return () => { cancelled = true; window.clearTimeout(timeout); };
  }, [owner, categoria, tab, interaction, origin, page, query, ready, revision, system, tabs, live]);

  // Contadores de las tarjetas superiores: misma cartera, sin búsqueda ni filtros avanzados.
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void Promise.all(tabs.filter(item => item.kpi).map(item => api.listCrmEducationQueue({
      ...item.params, categoria, limit: 1, advisor: owner,
    }).then(result => [item.id, result.total] as const).catch(() => null))).then(results => {
      if (!cancelled) setCounts(Object.fromEntries(results.filter(Boolean) as [string, number][]));
    });
    return () => { cancelled = true; };
  }, [owner, categoria, ready, revision, tabs, live]);

  function resetList() {
    setPage(1);
    setSelection('');
    setRelatedRow(undefined);
  }
  function openTab(id: string) {
    setTab(id);
    resetList();
  }
  return <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-3">
      {tabs.filter(item => item.kpi).map(item => {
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
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <Card className={`gap-0 py-0 ${row ? 'hidden lg:flex' : ''}`}>
        <div className="space-y-3 border-b p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">{view === 'queue' ? 'Ciclos del equipo' : 'Mis ciclos'}</h3>
            {queue && <Badge variant="secondary">{queue.total.toLocaleString('es-PE')} {queue.total === 1 ? 'ciclo' : 'ciclos'}</Badge>}
          </div>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input type="search" aria-label="Buscar ciclo" className="pl-8" placeholder="Persona, participante, curso o sede" value={query}
                onChange={event => { setQuery(event.target.value); resetList(); }} />
            </div>
            <Popover>
              <PopoverTrigger asChild>
                <Button type="button" variant="outline" aria-label="Filtros avanzados" className="relative">
                  <SlidersHorizontal aria-hidden="true" />
                  {advanced > 0 && <span className="absolute -right-1 -top-1 grid size-4 place-items-center rounded-full bg-primary text-[10px] text-primary-foreground">{advanced}</span>}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="grid w-72 gap-3">
                <Picker label="Sistema" value={system} onChange={value => { setSystem(value); resetList(); }}
                  options={[['all', 'Todos'], ['one', 'MALI ONE'], ['wa', 'mali-whatsapp']]} />
                <Picker label="Canal de origen" value={origin} onChange={value => { setOrigin(value); resetList(); }}
                  options={[['all', 'Todos'], ['whatsapp', 'mali-whatsapp'], ['prospectia', 'Prospectia'], ['web', 'Formulario web'],
                    ['meta', 'Meta Lead Ads'], ['tiktok', 'TikTok Lead Ads'], ['anura', 'Anura'], ['manual', 'Registro manual']]} />
                <Picker label="Canal de interacción" value={interaction} onChange={value => { setInteraction(value); resetList(); }}
                  options={[['all', 'Todos'], ['whatsapp', 'mali-whatsapp'], ['prospectia', 'Prospectia'], ['anura', 'Anura'], ['manual', 'Gestión manual']]} />
                {advanced > 0 && <Button type="button" variant="ghost" size="sm" onClick={() => {
                  setSystem('all'); setOrigin('all'); setInteraction('all'); resetList();
                }}>Quitar filtros</Button>}
              </PopoverContent>
            </Popover>
          </div>
          {view === 'queue' && <Picker label="Asesor" value={teamAdvisor} onChange={value => { setTeamAdvisor(value); resetList(); }}
            options={[['all', 'Todos los asesores'], ...advisors.map(item => [item.email, item.name] as [string, string])]} />}
          <div role="tablist" aria-label="Prioridad" className="-mx-1 flex gap-1 overflow-x-auto px-1">
            {tabs.map(item => <Button key={item.id} type="button" role="tab" size="sm" aria-selected={tab === item.id}
              variant={tab === item.id ? 'secondary' : 'ghost'} className="shrink-0" onClick={() => openTab(item.id)}>{item.label}</Button>)}
          </div>
        </div>
        {error ? <div className="p-4"><AlertBanner variant="error">{error} <Button type="button" variant="ghost" onClick={() => setRevision(value => value + 1)}>Reintentar</Button></AlertBanner></div>
          : loading ? <div className="p-4"><TableShellSkeleton rows={5} cols={2} density="compact" /></div>
            : queue?.items.length ? <ul className="divide-y">
              {queue.items.map(item => {
                const due = dueState(item);
                const selected = selection === item.id && !relatedRow;
                return <li key={item.id}>
                  <button type="button" aria-current={selected ? 'true' : undefined}
                    onClick={() => { setRelatedRow(undefined); setSelection(item.id); }}
                    className={`flex w-full items-center gap-3 border-l-2 px-4 py-3 text-left transition-colors hover:bg-accent/50 focus-visible:bg-accent focus-visible:outline-none ${selected ? 'border-l-primary bg-accent' : 'border-l-transparent'}`}>
                    <Initials name={personName(item.person)} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{personName(item.person) || 'Contacto sin nombre'}</span>
                      <span className="block truncate text-sm text-muted-foreground">{item.interest_course || 'Curso por definir'}</span>
                      {item.beneficiary && <span className="block truncate text-xs">Participante: {personName(item.beneficiary)}</span>}
                      {view === 'queue' && <span className="block truncate text-xs text-muted-foreground">{advisorName(advisors, item.advisor_email)}</span>}
                      {view === 'cycles' && item.next_action_type && item.advisor_email?.toLowerCase() !== advisor && <Badge variant="outline" className="mt-1">En cobertura</Badge>}
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <StageBadge cycle={item} />
                      <DueLabel due={due} />
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </button>
                </li>;
              })}
            </ul> : <EmptyState title="Sin ciclos para esta vista" description="Prueba otra búsqueda o cambia de pestaña." />}
        {queue && queue.total > pageSize && <Pagination className="border-t p-3" page={queue.page}
          totalPages={Math.ceil(queue.total / pageSize)} onPageChange={next => { setPage(next); setSelection(''); setRelatedRow(undefined); }} />}
      </Card>
      {row ? <CycleDetail key={row.id} live={live} onBack={resetSelection} onRelated={setRelatedRow} portfolioAdvisor={view === 'cycles' ? advisor : undefined}
        onAssociatePayment={onAssociatePayment} row={row} advisors={advisors} actor={actor}
        canAssign={Boolean(queue?.can_assign)}
        onSaved={() => setRevision(value => value + 1)}
        onAssigned={onOwnersChanged} />
        : <Card className="hidden items-center justify-center gap-2 px-6 py-16 text-center lg:flex">
          <Layers3 className="size-8 text-muted-foreground" aria-hidden="true" />
          <p className="font-medium">Selecciona un ciclo</p>
          <p className="text-sm text-muted-foreground">Su ficha se abre aquí sin perder la lista.</p>
        </Card>}
    </div>
  </div>;

  function resetSelection() {
    setSelection('');
    setRelatedRow(undefined);
  }
}

function ContactProfile({ row, advisor, onClose, onSelect }: {
  row: QueueItem; advisor?: string; onClose: () => void; onSelect: (row: QueueItem) => void;
}) {
  const [items, setItems] = useState<QueueItem[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    async function load() {
      if (row.origin === 'wa' && !row.wa_contact_id) return [row];
      const result: QueueItem[] = [];
      for (let page = 1; active; page++) {
        const data = await api.listCrmEducationQueue({ view: 'portfolio', advisor,
          contactId: row.origin === 'one' ? row.person.id : undefined, waContactId: row.wa_contact_id ?? undefined, page, limit: 100 });
        result.push(...data.items);
        if (!data.items.length || result.length >= data.total) break;
      }
      return result.sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id));
    }
    void load().then(data => { if (active) setItems(data); }).catch(() => { if (active) setError('No se pudieron cargar los ciclos.'); });
    return () => { active = false; };
  }, [row, advisor]);
  const groups = new Map<string, QueueItem[]>();
  for (const item of items ?? []) {
    const key = item.beneficiary?.id ?? '';
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[85vh] overflow-y-auto">
      <DialogHeader><DialogTitle>{personName(row.person) || 'Contacto sin nombre'}</DialogTitle>
        <DialogDescription>{[row.person.phone, row.person.email].filter(Boolean).join(' · ') || 'Ficha del contacto'}</DialogDescription></DialogHeader>
      <h3 className="font-semibold">Ciclos por participante</h3>
      {error ? <AlertBanner variant="error">{error}</AlertBanner> : !items ? <p role="status">Cargando ciclos…</p>
        : !items.length ? <p>Sin ciclos en tu alcance.</p> : [...groups.entries()].map(([id, group]) => <section key={id}>
          <h4 className="font-medium">{personName(group[0].beneficiary) || 'Participante por confirmar'}</h4>
          <ul className="divide-y">{group.map(item => <li key={item.id}><button type="button" className="w-full py-2 text-left" onClick={() => onSelect(item)}>
            {item.interest_course || 'Curso por definir'} · {item.closed_at ? 'Cerrado' : 'Abierto'} · {stageName(item)}
            <span className="block text-xs text-muted-foreground">{dates.format(new Date(item.created_at))}</span>
          </button></li>)}</ul>
        </section>)}
    </DialogContent>
  </Dialog>;
}

function ContactBeneficiaries({ row }: { row: QueueItem }) {
  const people = row.contact_beneficiaries?.length ? row.contact_beneficiaries : row.beneficiary ? [row.beneficiary] : [];
  if (!people.length) return null;
  return <span className="block text-xs font-normal text-muted-foreground">
    {people.length === 1 ? 'Participante' : 'Participantes'} del contacto: {people.map(person => personName(person) || 'Sin nombre').join(', ')}
  </span>;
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

function CycleDetail({ live, onBack, onRelated, portfolioAdvisor, row, advisors, actor, canAssign, onSaved, onAssigned, onAssociatePayment }: {
  row: QueueItem;
  live: number;
  onBack: () => void;
  onRelated: (row: QueueItem) => void;
  portfolioAdvisor?: string;
  advisors: Advisor[];
  actor: string;
  canAssign: boolean;
  onSaved: () => void;
  onAssigned: () => void;
  onAssociatePayment: (id: number) => void;
}) {
  const toast = useToast();
  const [tab, setTab] = useState('resumen');
  const [activityFilter, setActivityFilter] = useState<TimelineKind | 'todo'>('todo');
  const [dialog, setDialog] = useState<'assign' | 'contact' | 'schedule' | null>(null);
  const [contactOpen, setContactOpen] = useState(false);
  const [detail, setDetail] = useState<Detail>();
  const [error, setError] = useState<string>();
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState(row.advisor_email || advisors[0]?.email || '');
  const [stageDraft, setStageDraft] = useState('');
  const [observationDraft, setObservationDraft] = useState('');
  const [contactResult, setContactResult] = useState('conversation');
  const [channel, setChannel] = useState('whatsapp');
  const [actionType, setActionType] = useState('reintento');
  const [actionAt, setActionAt] = useState('');
  const [showPayment, setShowPayment] = useState(false);
  const [code, setCode] = useState('');
  const [amount, setAmount] = useState('');
  useEffect(() => {
    if (!row.can_open) return;
    let cancelled = false;
    setError(undefined);
    void api.getCrmEducationCycleDetail(row.id).then(data => {
      if (!cancelled) setDetail(data);
    }).catch((cause: unknown) => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : 'No se pudo abrir la ficha.');
    });
    return () => { cancelled = true; };
  }, [revision, row.can_open, row.id, live]);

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
  const inOne = cycle.commercial_authority === 'one';
  const waCycle = detail?.wa_cycle_id ?? row.wa_cycle_id;
  const canManage = Boolean(inOne && detail && !detail.closed_at && actor && [
    detail.advisor_email?.toLowerCase(), detail.next_action_owner_email?.toLowerCase(),
  ].includes(actor));
  const canRegisterFirstContact = canManage
    && (cycle.stage_slug === 'por_contactar' || cycle.stage_slug === 'contactado');
  // La etapa se sincroniza con WA y Prospectia: se cambia en cualquier ciclo guardado en ONE.
  const isOwner = Boolean(actor && [detail?.advisor_email?.toLowerCase(), detail?.next_action_owner_email?.toLowerCase()].includes(actor));
  const canChangeStage = row.origin === 'one' && detail && !detail.closed_at && (isOwner || canAssign);
  const canReassign = canAssign && inOne && detail && !detail.closed_at && advisors.length > 0;
  const selectedStage = stageDraft || cycle.stage_slug;
  const whatsappChats = detail?.whatsapp_chats ?? [];
  const whatsappUrl = detail?.whatsapp_url || whatsappChats.find(chat => chat.url)?.url || detail?.conversation_url;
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
    ...(detail?.activities.some(entry => entry.system !== 'anura')
      ? detail.activities.filter(entry => entry.system !== 'anura').map(entry => ({
        id: entry.id, date: entry.occurred_at, kind: 'gestiones' as const,
        title: activityLabels[entry.channel] || 'Gestión',
        detail: entry.notes || activityResults[entry.result] || 'Actividad registrada',
      }))
      : (detail?.attempts ?? []).map(entry => ({
        id: entry.id, date: entry.created_at, kind: 'gestiones' as const,
        title: entry.kind === 'call' ? 'Intento de llamada' : 'Intento de mensajería', detail: entry.platform,
      }))),
    ...(detail?.ownership ?? []).map((entry, index) => ({
      id: `owner-${index}`, date: entry.created_at, kind: 'asesor' as const,
      title: 'Cambio de asesor', detail: advisorName(advisors, entry.to_email),
    })),
    ...(detail?.captures ?? []).map(entry => ({
      id: entry.id, date: entry.created_at, kind: 'mensajes' as const, title: 'Captación de WhatsApp', detail: entry.source,
    })),
    ...whatsappChats.map(chat => ({
      id: `chat-${chat.id}`, date: chat.date ?? '', kind: 'mensajes' as const,
      title: 'Chat de mali-whatsapp', detail: `${chat.count} mensaje${chat.count === 1 ? '' : 's'}`, url: chat.url,
    })),
    ...(detail?.prospectia_url ? [{
      id: 'prospectia', date: detail.prospectia_last_at ?? '', kind: 'mensajes' as const,
      title: 'Conversación de Prospectia', detail: detail.prospectia_last_at ? 'Última actividad' : null, url: detail.prospectia_url,
    }] : []),
  ].sort((a, b) => b.date.localeCompare(a.date));
  const traceInfo = trace(row.origin, detail?.channel ?? row.channel);
  const due = dueState(cycle);
  const actionOwner = detail?.next_action_owner_email || cycle.advisor_email;

  return <Card className="gap-0 py-0" aria-label={`Ficha de ${personName(cycle.person) || 'contacto sin nombre'}`}>
    <header className="space-y-4 border-b p-5">
      <Button type="button" variant="ghost" size="sm" className="-ml-2 lg:hidden" onClick={onBack}><ArrowLeft aria-hidden="true" /> Volver a la lista</Button>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Initials name={personName(cycle.person)} large />
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">{waCycle != null ? `${row.origin === 'one' ? 'Vinculado a' : 'Gestionado en'} mali-whatsapp · Ciclo #${waCycle}` : 'Ciclo de MALI ONE'}</p>
            <h3 className="text-xl font-semibold tracking-tight">
              <button type="button" className="text-left underline-offset-4 hover:underline" onClick={() => setContactOpen(true)}
                title="Ver todos los ciclos del contacto">{personName(cycle.person) || 'Contacto sin nombre'}</button>
            </h3>
            <p className="text-sm text-muted-foreground">{cycle.interest_course || 'Curso por definir'}
              {cycle.beneficiary ? ` · Participante: ${personName(cycle.beneficiary) || 'Sin nombre'}` : ''}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {whatsappUrl && <Button asChild className="bg-emerald-700 text-white hover:bg-emerald-800">
            <a href={whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle aria-hidden="true" /> Abrir WhatsApp <ExternalLink className="size-3" aria-hidden="true" /></a>
          </Button>}
          {detail?.prospectia_url && <Button asChild variant="outline">
            <a href={detail.prospectia_url} target="_blank" rel="noreferrer">Prospectia <ExternalLink className="size-3" aria-hidden="true" /></a>
          </Button>}
          {canReassign && <Button type="button" variant="outline" onClick={() => setDialog('assign')}>
            <UserRoundPlus aria-hidden="true" /> {detail.advisor_email ? 'Reasignar' : 'Asignar'}
          </Button>}
        </div>
      </div>
      {contactOpen && <ContactProfile row={row} advisor={portfolioAdvisor} onClose={() => setContactOpen(false)}
        onSelect={item => { setContactOpen(false); onRelated(item); }} />}
    </header>

    {!row.can_open ? <section className="space-y-4 p-5">
      <SummaryData cycle={cycle} advisors={advisors} traceInfo={traceInfo} />
      <p className="text-sm text-muted-foreground">Consulta resumida. El historial está disponible para el asesor y quienes tienen acceso al ciclo.</p>
    </section> : error ? <div className="p-5"><AlertBanner variant="error">{error}</AlertBanner></div>
      : <Tabs value={tab} onValueChange={setTab} className="gap-0">
        <TabsList variant="line" className="w-full justify-start overflow-x-auto border-b px-5">
          <TabsTrigger value="resumen"><ClipboardList aria-hidden="true" /> Resumen</TabsTrigger>
          <TabsTrigger value="actividad"><Activity aria-hidden="true" /> Actividad</TabsTrigger>
          <TabsTrigger value="pago"><Wallet aria-hidden="true" /> Pago y matrícula</TabsTrigger>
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

          <section className="rounded-xl border border-primary/20 bg-primary/5 p-4" aria-label="Próxima acción">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-card"><CalendarClock className="size-5 text-primary" aria-hidden="true" /></span>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">Próxima acción <DueLabel due={due} /></p>
                  <p className="font-semibold">{cycle.closed_at ? 'Ciclo cerrado'
                    : cycle.next_action_type ? nextActionLabels[cycle.next_action_type] ?? cycle.next_action_type
                      : 'Sin próxima acción programada'}</p>
                  {!cycle.closed_at && <p className="text-sm text-muted-foreground">
                    {[cycle.next_action_at && dates.format(new Date(cycle.next_action_at)), advisorName(advisors, actionOwner)].filter(Boolean).join(' · ')}
                  </p>}
                </div>
              </div>
              {(canManage || canRegisterFirstContact) && <div className="flex flex-wrap gap-2">
                {canRegisterFirstContact && <Button type="button" variant="outline" size="sm" onClick={() => setDialog('contact')}>
                  <Phone aria-hidden="true" /> Registrar contacto</Button>}
                {canManage && <Button type="button" size="sm" onClick={() => setDialog('schedule')}>
                  <CalendarClock aria-hidden="true" /> Programar seguimiento</Button>}
              </div>}
            </div>
          </section>

          <section className="space-y-2">
            <h4 className="font-semibold">Observación</h4>
            <p className="text-sm">{detail?.observation?.text || 'Sin observación en esta etapa.'}</p>
            {detail?.observation && <p className="text-xs text-muted-foreground">
              {advisorName(advisors, detail.observation.actor)} · {dates.format(new Date(detail.observation.date))}
            </p>}
            {canChangeStage && <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
              event.preventDefault();
              const text = observationDraft.trim();
              if (!text) return;
              void save(async () => {
                await api.patchCrmEducationOpportunity(row.id, { observation: text });
                setObservationDraft('');
              }, 'Observación guardada.');
            }}>
              {/* Texto libre por ahora; pasará a una lista cerrada por etapa. */}
              <Label className="grid flex-1 gap-1 text-xs text-muted-foreground">
                Nueva observación
                <Input value={observationDraft} maxLength={500} onChange={event => setObservationDraft(event.target.value)} />
              </Label>
              <Button type="submit" variant="outline" disabled={busy || !observationDraft.trim()}>Guardar observación</Button>
            </form>}
          </section>

          <section className="space-y-3 border-t pt-5">
            <h4 className="flex items-center gap-2 font-semibold"><UserRound className="size-4" aria-hidden="true" /> Datos del ciclo</h4>
            <SummaryData cycle={cycle} advisors={advisors} traceInfo={traceInfo} />
            {row.contact_beneficiaries?.some(person => person.id !== row.beneficiary?.id) && <ContactBeneficiaries row={row} />}
          </section>

          <section className="space-y-1 border-t pt-5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="flex items-center gap-2 font-semibold"><Activity className="size-4" aria-hidden="true" /> Actividad reciente</h4>
              <Button type="button" variant="link" size="sm" onClick={() => setTab('actividad')}>Ver historial <ArrowRight aria-hidden="true" /></Button>
            </div>
            {!detail ? <p role="status" className="text-sm text-muted-foreground">Cargando ficha…</p> : <Timeline items={timeline.slice(0, 3)} />}
          </section>
        </TabsContent>

        <TabsContent value="actividad" className="space-y-3 p-5">
          <div role="group" aria-label="Filtrar actividad" className="-mx-1 flex gap-1 overflow-x-auto px-1">
            {timelineFilters.map(([id, label]) => <Button key={id} type="button" size="sm" aria-pressed={activityFilter === id}
              variant={activityFilter === id ? 'secondary' : 'ghost'} className="shrink-0" onClick={() => setActivityFilter(id)}>{label}</Button>)}
          </div>
          {detail?.whatsapp_history_unavailable && <p className="text-sm text-muted-foreground">El historial de chats de mali-whatsapp no está disponible por ahora.</p>}
          {!detail ? <p role="status" className="text-sm text-muted-foreground">Cargando ficha…</p>
            : <Timeline items={timeline.filter(item => activityFilter === 'todo' || item.kind === activityFilter)} />}
        </TabsContent>

        <TabsContent value="pago" className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-semibold">Pago y matrícula</h4>
            <div className="flex flex-wrap gap-2">
              {waCycle != null && <Button variant="outline" size="sm" onClick={() => onAssociatePayment(waCycle)}>Asociar pago</Button>}
              {canManage && <Button variant="outline" size="sm" onClick={() => setShowPayment(value => !value)}>{showPayment ? 'Cerrar formulario' : 'Reportar pago'}</Button>}
            </div>
          </div>
          {!detail ? <p role="status" className="text-sm text-muted-foreground">Cargando ficha…</p>
            : <ol className="grid gap-3 sm:grid-cols-3">
              {[
                ['Comprobante', detail.sale?.reported_txn_code ? `Recibido · ${detail.sale.reported_txn_code}` : detail.sale ? 'Registrado' : 'Sin comprobante', Boolean(detail.sale)],
                ['Validación de Caja', detail.sale ? humanize(detail.sale.payment_status) : 'Por iniciar', detail.sale?.status === 'won'],
                ['Venta', detail.sale?.status === 'won' ? 'Confirmada' : detail.sale?.status === 'cancelled' ? 'Anulada' : 'Pendiente', detail.sale?.status === 'won'],
              ].map(([label, value, done]) => <li key={String(label)} className="rounded-lg border p-3">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  {done ? <Check className="size-3.5 text-primary" aria-hidden="true" /> : <span className="size-2 rounded-full bg-border" aria-hidden="true" />} {label}
                </p>
                <p className="font-medium">{value}</p>
              </li>)}
            </ol>}
          {detail?.sale && <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
            {detail.sale.amount_agreed != null && <div><dt className="text-xs text-muted-foreground">Importe acordado</dt><dd>S/ {detail.sale.amount_agreed.toFixed(2)}</dd></div>}
            {detail.sale.amount_applied != null && <div><dt className="text-xs text-muted-foreground">Pagado</dt><dd>S/ {detail.sale.amount_applied.toFixed(2)}</dd></div>}
            <div><dt className="text-xs text-muted-foreground">Saldo</dt><dd>S/ {detail.sale.balance.toFixed(2)}</dd></div>
          </dl>}
          {canManage && showPayment && <form className="flex flex-wrap items-end gap-2 rounded-lg border p-3" onSubmit={event => {
            event.preventDefault();
            if (!code.trim()) return;
            void save(async () => {
              await api.reportCrmEducationPayment(row.id, {
                transaction_code: code.trim(),
                amount_agreed: amount ? Number(amount) : undefined,
              });
              setCode('');
              setAmount('');
              setShowPayment(false);
            }, 'Pago reportado.');
          }}>
            <Label className="grid gap-1">Código de operación<Input value={code} onChange={event => setCode(event.target.value)} required /></Label>
            <Label className="grid gap-1">Importe acordado<Input type="number" min="0.01" step="0.01" value={amount} onChange={event => setAmount(event.target.value)} /></Label>
            <Button type="submit" disabled={busy}>Guardar</Button>
          </form>}
        </TabsContent>
      </Tabs>}

    <Dialog open={dialog !== null} onOpenChange={open => { if (!open) setDialog(null); }}>
      <DialogContent>
        {dialog === 'assign' && <>
          <DialogHeader><DialogTitle>{detail?.advisor_email ? 'Reasignar ciclo' : 'Asignar ciclo'}</DialogTitle>
            <DialogDescription>El cambio se propaga a mali-whatsapp y Prospectia.</DialogDescription></DialogHeader>
          <Picker label="Asesor" options={advisors.map(item => [item.email, item.name])} value={target} onChange={setTarget} />
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">Cancelar</Button></DialogClose>
            <Button disabled={busy || !target || target === detail?.advisor_email} onClick={() => void save(async () => {
              await api.assignCrmEducationOpportunity(row.id, { advisor_email: target });
              onAssigned();
            }, 'Asesor actualizado.')}>Guardar</Button>
          </DialogFooter>
        </>}
        {dialog === 'contact' && <>
          <DialogHeader><DialogTitle>Registrar contacto</DialogTitle>
            <DialogDescription>Con conversación, el ciclo pasa a Evaluando; sin respuesta, queda en Contactado.</DialogDescription></DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Picker label="Medio" options={[['whatsapp', 'WhatsApp'], ['call', 'Llamada'], ['other', 'Otro']]} value={channel} onChange={setChannel} />
            <Picker label="Resultado" options={[['conversation', 'Hubo conversación'], ['no_exchange', 'Sin respuesta']]} value={contactResult} onChange={setContactResult} />
          </div>
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">Cancelar</Button></DialogClose>
            <Button disabled={busy} onClick={() => void save(
              () => api.firstContactCrmEducationOpportunity(row.id, {
                outcome: contactResult as 'conversation' | 'no_exchange',
                channel: channel as 'call' | 'whatsapp' | 'other',
              }), 'Contacto registrado.',
            )}>Registrar</Button>
          </DialogFooter>
        </>}
        {dialog === 'schedule' && <form className="grid gap-4" onSubmit={event => {
          event.preventDefault();
          if (!actionAt) return;
          void save(() => api.scheduleCrmEducationNextAction(row.id, {
            next_action_type: actionType, next_action_at: new Date(actionAt).toISOString(),
          }), 'Seguimiento programado.');
        }}>
          <DialogHeader><DialogTitle>Programar seguimiento</DialogTitle>
            <DialogDescription>Qué hacer y cuándo. Queda a cargo del asesor del ciclo.</DialogDescription></DialogHeader>
          <Picker label="Acción" options={Object.entries(nextActionLabels)} value={actionType} onChange={setActionType} />
          <Label className="grid gap-1.5 text-xs text-muted-foreground">Fecha y hora
            <Input type="datetime-local" required value={actionAt} onChange={event => setActionAt(event.target.value)} />
          </Label>
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">Cancelar</Button></DialogClose>
            <Button type="submit" disabled={busy || !actionAt}>Programar</Button>
          </DialogFooter>
        </form>}
      </DialogContent>
    </Dialog>
  </Card>;
}

function SummaryData({ cycle, advisors, traceInfo }: {
  cycle: { advisor_email?: string | null; interest_sede: string | null; beneficiary: { name: string | null; last_name: string | null } | null };
  advisors: Advisor[];
  traceInfo: { stored: string; arrived: string };
}) {
  return <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
    {[
      ['Asesor comercial', advisorName(advisors, cycle.advisor_email)],
      ['Canal de ingreso', traceInfo.arrived],
      ['Sede', cycle.interest_sede || 'Por definir'],
      ['Sistema', traceInfo.stored],
    ].map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-medium">{value}</dd></div>)}
  </dl>;
}
