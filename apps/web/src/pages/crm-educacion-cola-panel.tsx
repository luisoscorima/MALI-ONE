import { type ReactNode, useEffect, useRef, useState } from 'react';
import { AlertBanner, EmptyState, TableShellSkeleton } from '@/components/feedback';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/contexts/toast-context';
import { api, type EducationCategoryScope } from '@/lib/api';
import {
  Badge, Button, Card, Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader,
  DialogTitle, DialogTrigger, Input, Label, Pagination,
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
const filters: Record<Exclude<View, 'shifts' | 'management'>, [string, string][]> = {
  cycles: [['open', 'Abiertos + pendientes'], ['pending', 'Con tarea pendiente'], ['closed', 'Cerrados'], ['all', 'Todos los ciclos']],
  queue: [['all_cycles', 'Todos los ciclos'], ['unassigned', 'Sin asesor'], ['overdue', 'Vencidos'], ['closed', 'Cerrados']],
};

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
  const [filter, setFilter] = useState(filters[view][0][0]);
  const [query, setQuery] = useState('');
  const [system, setSystem] = useState('all');
  const [origin, setOrigin] = useState('all');
  const [interaction, setInteraction] = useState('all');
  const [page, setPage] = useState(1);
  const [queue, setQueue] = useState<Queue>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [selection, setSelection] = useState('');
  const [revision, setRevision] = useState(0);
  const [relatedRow, setRelatedRow] = useState<QueueItem>();
  const row = relatedRow ?? queue?.items.find(item => item.id === selection);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    setLoading(true);
    setError(undefined);
    const timeout = window.setTimeout(() => {
      const queueView = view === 'queue' ? filter as QueueParams['view'] : 'portfolio';
      void api.listCrmEducationQueue({
        categoria, view: queueView, limit: pageSize, page,
        advisor: advisor && advisor !== 'all' ? advisor : undefined,
        query,
        system: system === 'all' ? undefined : system as QueueParams['system'],
        origin: origin === 'all' ? undefined : origin as QueueParams['origin'],
        interaction: interaction === 'all' ? undefined : interaction as QueueParams['interaction'],
        task: view === 'cycles' && filter === 'pending' ? 'registered' : undefined,
        cycleState: view === 'cycles' && (filter === 'open' || filter === 'closed') ? filter : undefined,
      }).then(result => {
        if (!cancelled) setQueue(result);
      }).catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'No se pudo cargar la lista.');
      }).finally(() => { if (!cancelled) setLoading(false); });
    }, query ? 250 : 0);
    return () => { cancelled = true; window.clearTimeout(timeout); };
  }, [advisor, categoria, filter, interaction, origin, page, query, ready, revision, system, view]);

  function resetList() {
    setPage(1);
    setSelection('');
    setRelatedRow(undefined);
  }
  return <div className="space-y-3">
    <div className="flex flex-wrap items-end gap-3">
      <div className="grid gap-1.5">
        <Label htmlFor="education-queue-search" className="text-xs text-muted-foreground">Buscar</Label>
        <Input id="education-queue-search" type="search" placeholder="Contacto, participante, curso o sede" value={query}
          onChange={event => { setQuery(event.target.value); resetList(); }} />
      </div>
      <Picker label="Mostrar" options={filters[view]} value={filter} onChange={value => { setFilter(value); resetList(); }} />
      <Picker label="Sistema" value={system} onChange={value => { setSystem(value); resetList(); }}
        options={[[ 'all', 'Todos' ], ['one', 'MALI ONE'], ['wa', 'mali-whatsapp']]} />
      <Picker label="Canal de origen" value={origin} onChange={value => { setOrigin(value); resetList(); }}
        options={[[ 'all', 'Todos' ], ['whatsapp', 'mali-whatsapp'], ['prospectia', 'Prospectia'], ['web', 'Formulario web'],
          ['meta', 'Meta Lead Ads'], ['tiktok', 'TikTok Lead Ads'], ['anura', 'Anura'], ['manual', 'Registro manual']]} />
      <Picker label="Canal de interacción" value={interaction} onChange={value => { setInteraction(value); resetList(); }}
        options={[[ 'all', 'Todos' ], ['whatsapp', 'mali-whatsapp'], ['prospectia', 'Prospectia'], ['anura', 'Anura'], ['manual', 'Gestión manual']]} />
    </div>

    {!loading && (queue?.whatsapp_status === 'unavailable' || queue?.whatsapp_status === 'stale') && <p role="status" className="text-sm text-muted-foreground">
      {queue.whatsapp_status === 'stale'
        ? 'mali-whatsapp no responde. Se muestra su última lectura disponible.'
        : 'mali-whatsapp no está disponible. Los resultados solo incluyen ciclos de ONE.'}
    </p>}
    {error ? <AlertBanner variant="error">{error} <Button type="button" variant="ghost" onClick={() => setRevision(value => value + 1)}>Reintentar</Button></AlertBanner>
      : loading ? <TableShellSkeleton rows={5} cols={3} density="compact" />
        : <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(20rem,2fr)]">
          <Card className="gap-0 py-0">
            <p className="border-b px-4 py-3 text-sm font-medium">{(queue?.total ?? 0).toLocaleString('es-PE')} {queue?.total === 1 ? 'ciclo' : 'ciclos'}</p>
            {queue?.items.length ? <ul className="divide-y">
              {queue.items.map(item => (
                <li key={item.id}>
                  <Button variant="ghost" aria-current={selection === item.id ? 'true' : undefined} onClick={() => { setRelatedRow(undefined); setSelection(item.id); }}
                    className={`grid h-auto w-full grid-cols-[minmax(0,1fr)_minmax(0,1fr)_4.5rem] gap-2 whitespace-normal rounded-none px-4 py-3 text-left sm:gap-4 ${selection === item.id ? 'bg-accent' : ''}`}>
                    <span><span className="block font-semibold">{personName(item.person) || 'Contacto sin nombre'}</span><span className="block text-xs font-normal text-muted-foreground">{item.interest_course || 'Curso por definir'}</span>
                      {item.beneficiary && <span className="block text-xs">Participante: {personName(item.beneficiary)}</span>}
                      {view === 'cycles' && item.next_action_type && item.advisor_email?.toLowerCase() !== advisor && <Badge variant="outline">En cobertura</Badge>}
                      {view === 'queue' && <ContactBeneficiaries row={item} />}
                    </span>
                    <span>
                      <span className="block">{stageName(item)}</span>
                      <span className="block text-xs font-normal text-muted-foreground">
                        {(({ stored, arrived }) => `${stored} · Origen: ${arrived}${item.source_label && item.source_label !== arrived ? ` (${item.source_label})` : ''}`)(trace(item.origin, item.channel))}
                        {view === 'queue' ? ` · ${advisorName(advisors, item.advisor_email)}` : ''}
                      </span>
                    </span>
                    <span className="text-right text-xs text-muted-foreground">{item.next_action_at ? dates.format(new Date(item.next_action_at)) : '—'}</span>
                  </Button>
                </li>
              ))}
            </ul> : <EmptyState title="Sin ciclos para esta vista" description="Prueba otra búsqueda o cambia el filtro." />}
            {queue && queue.total > pageSize && <Pagination className="border-t p-3" page={queue.page}
              totalPages={Math.ceil(queue.total / pageSize)} onPageChange={next => { setPage(next); setSelection(''); setRelatedRow(undefined); }} />}
          </Card>
          {row ? <CycleDetail key={row.id} onRelated={setRelatedRow} portfolioAdvisor={view === 'cycles' ? advisor : undefined} onAssociatePayment={onAssociatePayment} row={row} advisors={advisors} actor={actor}
            canAssign={Boolean(queue?.can_assign)}
            onSaved={() => setRevision(value => value + 1)}
            onAssigned={onOwnersChanged} />
            : <Card className="px-4 py-5"><p className="text-sm text-muted-foreground">Selecciona un ciclo para abrir su ficha.</p></Card>}
        </div>}
  </div>;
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

function CycleDetail({ onRelated, portfolioAdvisor, row, advisors, actor, canAssign, onSaved, onAssigned, onAssociatePayment }: {
  row: QueueItem;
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
  }, [revision, row.can_open, row.id]);

  async function save(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    try {
      await action();
      toast.success(message);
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
  const selectedStage = stageDraft || cycle.stage_slug;
  const anuraCalls = (detail?.activities ?? []).filter(entry => entry.system === 'anura');
  const history = [
    ...(detail?.activities.length ? detail.activities.filter(entry => entry.system !== 'anura').map(entry => ({
      id: entry.id,
      date: entry.occurred_at,
      label: activityLabels[entry.channel] || 'Gestión',
      value: entry.notes || activityResults[entry.result] || 'Actividad registrada',
    })) : (detail?.attempts ?? []).map(entry => ({
      id: entry.id, date: entry.created_at,
      label: entry.kind === 'call' ? 'Intento de llamada' : 'Intento de mensajería', value: entry.platform,
    }))),
    ...(detail?.ownership ?? []).map((entry, index) => ({ id: `owner-${index}`, date: entry.created_at, label: 'Cambio de asesor', value: advisorName(advisors, entry.to_email) })),
    ...(detail?.captures ?? []).map(entry => ({ id: entry.id, date: entry.created_at, label: 'Captación de WhatsApp', value: entry.source })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  const stageHistory = detail?.stage_history ?? [];
  const traceInfo = trace(row.origin, detail?.channel ?? row.channel);
  const whatsappChats = detail?.whatsapp_chats ?? [];
  return <Card className="gap-0 py-0" aria-label="Ficha del ciclo">
    <section className="space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-xl font-semibold tracking-tight"><span className="block text-xs font-normal text-muted-foreground">Contacto</span><button type="button" className="text-left underline underline-offset-4" onClick={() => setContactOpen(true)}>{personName(cycle.person) || 'Contacto sin nombre'}</button></h3>
        {contactOpen && <ContactProfile row={row} advisor={portfolioAdvisor} onClose={() => setContactOpen(false)}
          onSelect={item => { setContactOpen(false); onRelated(item); }} />}
        <Badge variant="secondary">{stageName(cycle)}</Badge>
      </div>
      {waCycle != null && <p className="text-xs text-muted-foreground">
        {row.origin === 'one' ? 'Vinculado a mali-whatsapp' : 'Gestionado en mali-whatsapp'} · Ciclo #{waCycle}
      </p>}
      {canChangeStage && <div className="space-y-2">
        <div className="flex flex-wrap items-end gap-2">
          <Picker label="Etapa comercial"
            options={editableStages.map(stage => [stage, stage === 'no_interesado' ? 'No interesado (cerrar ciclo)' : stages[stage]])}
            value={editableStages.includes(selectedStage) ? selectedStage : ''}
            onChange={setStageDraft} />
          <Button type="button" disabled={busy || !stageDraft || stageDraft === cycle.stage_slug}
            onClick={() => void save(async () => {
              await api.patchCrmEducationOpportunity(row.id, { stage_slug: stageDraft });
              setStageDraft('');
            }, 'Etapa guardada en ONE.')}>Guardar etapa</Button>
        </div>
      </div>}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        {[
          ...(cycle.beneficiary ? [['Participante de este ciclo', personName(cycle.beneficiary) || 'Sin nombre']] : []), ['Asesor', advisorName(advisors, cycle.advisor_email)],
          ['Curso de interés', cycle.interest_course || 'Por definir'], ['Sede', cycle.interest_sede || 'Por definir'],
          ['Sistema', traceInfo.stored], ['Canal de origen', traceInfo.arrived],
        ].map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd>{value}</dd></div>)}
      </dl>
      {row.contact_beneficiaries?.some(person => person.id !== row.beneficiary?.id) && <ContactBeneficiaries row={row} />}
    </section>
    <section className="space-y-3 border-t p-5">
      <div className="flex items-start justify-between gap-2">
        <div><h4 className="font-semibold">Observación</h4>
          <p className="text-sm">{detail?.observation?.text || 'Sin observación en esta etapa.'}</p>
          {detail?.observation && <p className="text-xs text-muted-foreground">
            {advisorName(advisors, detail.observation.actor)} · {dates.format(new Date(detail.observation.date))}
          </p>}
        </div>
        {cycle.next_action_at && <Badge variant="outline">{dates.format(new Date(cycle.next_action_at))}</Badge>}
      </div>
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
      {canAssign && inOne && detail && !detail.closed_at && advisors.length > 0 && <div className="flex flex-wrap items-end gap-2">
        <Picker label="Asesor" options={advisors.map(item => [item.email, item.name])} value={target} onChange={setTarget} />
        <Button disabled={busy || !target || target === detail.advisor_email} onClick={() => void save(async () => {
          await api.assignCrmEducationOpportunity(row.id, { advisor_email: target });
          onAssigned();
        }, 'Asesor actualizado.')}>{detail.advisor_email ? 'Reasignar' : 'Asignar'}</Button>
      </div>}
      {canRegisterFirstContact && <div className="flex flex-wrap items-end gap-2">
        <Picker label="Medio" options={[[ 'whatsapp', 'WhatsApp' ], ['call', 'Llamada'], ['other', 'Otro']]} value={channel} onChange={setChannel} />
        <Picker label="Resultado" options={[[ 'conversation', 'Hubo conversación' ], ['no_exchange', 'Sin respuesta']]} value={contactResult} onChange={setContactResult} />
        <Button disabled={busy} onClick={() => void save(
          () => api.firstContactCrmEducationOpportunity(row.id, {
            outcome: contactResult as 'conversation' | 'no_exchange',
            channel: channel as 'call' | 'whatsapp' | 'other',
          }), 'Contacto registrado.',
        )}>Registrar contacto</Button>
      </div>}
    </section>
    {(canManage || detail?.sale || (row.can_open && waCycle != null)) && <section className="space-y-3 border-t p-5">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-semibold">Pago</h4>
        {row.can_open && waCycle != null && <Button variant="outline" size="sm" onClick={() => onAssociatePayment(waCycle)}>Asociar pago</Button>}
        {canManage && <Button variant="outline" size="sm" onClick={() => setShowPayment(value => !value)}>{showPayment ? 'Cerrar formulario' : 'Reportar pago'}</Button>}
      </div>
      {detail?.sale && <p className="text-sm text-muted-foreground">Estado {detail.sale.payment_status.replaceAll('_', ' ')} · Saldo S/ {detail.sale.balance.toFixed(2)}</p>}
      {canManage && showPayment && <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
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
    </section>}
    {row.can_open && <section className="space-y-3 border-t p-5">
      <h4 className="font-semibold">Interacciones por plataforma</h4>
      {error ? <AlertBanner variant="error">{error}</AlertBanner>
        : !detail ? <p className="text-sm text-muted-foreground">Cargando ficha…</p>
          : <div className="space-y-3 text-sm">
            <div>
              <p className="font-medium">mali-whatsapp</p>
              {detail.whatsapp_history_unavailable ? <p className="text-muted-foreground">Historial de chats no disponible por ahora.</p>
                : whatsappChats.length ? <ul className="divide-y">{whatsappChats.map(chat => <li key={chat.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>{chat.count} mensaje{chat.count === 1 ? '' : 's'} · {chat.date ? dates.format(new Date(chat.date)) : '—'}</span>
                  {chat.url ? <a className="underline" target="_blank" rel="noreferrer" href={chat.url}>Abrir conversación</a>
                    : <span className="text-muted-foreground">Sin enlace</span>}
                </li>)}</ul>
                  : detail.whatsapp_url ? <a className="underline" target="_blank" rel="noreferrer" href={detail.whatsapp_url}>Abrir conversación</a>
                    : <p className="text-muted-foreground">Sin chats vinculados.</p>}
            </div>
            <div>
              <p className="font-medium">Prospectia</p>
              {detail.prospectia_url ? <p>
                {detail.prospectia_last_at ? <>Última actividad {dates.format(new Date(detail.prospectia_last_at))} · </> : null}
                <a className="underline" target="_blank" rel="noreferrer" href={detail.prospectia_url}>Abrir conversación</a>
              </p> : <p className="text-muted-foreground">Sin conversación Prospectia.</p>}
            </div>
            <div>
              <p className="font-medium">Anura</p>
              {anuraCalls.length ? <ul className="divide-y">{anuraCalls.map(entry => <li key={entry.id} className="flex justify-between gap-3 py-2">
                <span><strong className="font-medium">{callStatuses[entry.result] || entry.result || 'Llamada'}</strong>
                  {entry.direction ? ` · ${entry.direction === 'inbound' ? 'Entrante' : 'Saliente'}` : ''}
                  {entry.notes ? <span className="block text-xs text-muted-foreground">{entry.notes}</span> : null}</span>
                <time className="text-xs text-muted-foreground">{dates.format(new Date(entry.occurred_at))}</time>
              </li>)}</ul> : <p className="text-muted-foreground">Sin llamadas Anura.</p>}
            </div>
          </div>}
    </section>}
    {row.can_open && <section className="space-y-2 border-t p-5">
      <h4 className="font-semibold">Historial de etapas</h4>
      {!detail ? <p className="text-sm text-muted-foreground">Cargando ficha…</p>
        : stageHistory.length ? <ul className="divide-y text-sm">{stageHistory.map(entry => <li key={entry.id} className="space-y-1 py-2">
          <div className="flex justify-between gap-3">
            <span>{stages[entry.previous] || entry.previous} → {stages[entry.next] || entry.next}</span>
            <time className="text-xs text-muted-foreground">{dates.format(new Date(entry.date))}</time>
          </div>
          <p className="text-xs text-muted-foreground">{stageAuthor(entry)}{entry.note ? ` · ${entry.note}` : ''}</p>
        </li>)}</ul> : <p className="text-sm text-muted-foreground">Aún no hay cambios de etapa registrados.</p>}
    </section>}
    <section className="space-y-2 border-t p-5">
      <h4 className="font-semibold">Historial</h4>
      {!row.can_open ? <p className="text-sm text-muted-foreground">Consulta resumida. El historial está disponible para el asesor y quienes tienen acceso al ciclo.</p>
        : error ? <AlertBanner variant="error">{error}</AlertBanner>
          : !detail ? <p className="text-sm text-muted-foreground">Cargando ficha…</p>
            : history.length ? <ul className="divide-y text-sm">{history.map(entry => <li key={entry.id} className="flex justify-between gap-3 py-2">
              <span>{entry.label} · {entry.value}</span><time className="text-xs text-muted-foreground">{dates.format(new Date(entry.date))}</time>
            </li>)}</ul> : <p className="text-sm text-muted-foreground">Aún no hay gestiones registradas en este ciclo.</p>}
    </section>
  </Card>;
}
