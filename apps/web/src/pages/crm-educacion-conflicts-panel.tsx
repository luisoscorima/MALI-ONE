import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveRefresh } from '@/lib/crm-educacion-live';
import { mergeBatchSummary, mergePlan } from '@/lib/crm-educacion-duplicates';
import { matchesSearch } from '@/lib/crm-educacion-search';
import { AlertBanner, EmptyState, TableShellSkeleton } from '@/components/feedback';
import { useConfirm } from '@/hooks/use-confirm';
import { useToast } from '@/contexts/toast-context';
import { api, ApiRequestError, type CrmEducationDuplicate } from '@/lib/api';
import { stages } from './crm-educacion-cola-panel';
import { ChatLinks, cycleText, DuplicateDialog, personData } from './crm-educacion-duplicates-panel';
import {
  Badge, Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  Input, Label, Pagination, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui';

type Item = Awaited<ReturnType<typeof api.listCrmEducationOwnerReview>>[number];
type Kind = 'owner' | 'duplicate';
/** Un conflicto de cualquier tipo, con lo que comparten los filtros y la selección. */
type Row = { id: string; motives: string[]; activity: string | null; search: Array<string | number | null> }
  & ({ kind: 'owner'; item: Item } | { kind: 'duplicate'; item: CrmEducationDuplicate });
type Action = 'one' | 'latest' | 'other' | 'pick' | 'close';

const KINDS: Record<Kind, string> = { owner: 'Asesor distinto', duplicate: 'Ficha repetida' };
const pageSize = 25;

const toRows = (owners: Item[], duplicates: CrmEducationDuplicate[]): Row[] => [
  ...duplicates.map(item => ({
    kind: 'duplicate' as const, id: `duplicate:${item.id}`, item, motives: item.shared.map(text => `Mismo ${text}`), activity: item.last_activity,
    search: item.persons.flatMap(person => [person.name, ...person.phones, person.email, person.document_id,
      ...person.cycles.flatMap(cycle => [cycle.wa_cycle_id && `#${cycle.wa_cycle_id}`, cycle.interest, cycle.advisor_email])]),
  })),
  ...owners.map(item => ({
    kind: 'owner' as const, id: `owner:${item.id}`, item, motives: [item.reason], activity: item.last_activity,
    search: [item.name, `#${item.cycle}`, item.search, item.one, item.other],
  })),
];

const ACTIONS: Record<Action, { label: string; help: string; reason: string }> = {
  one: { label: 'Conservar el asesor de ONE', help: 'WhatsApp pasa a tener el mismo asesor que ONE.', reason: 'Se conserva el asesor de ONE' },
  latest: { label: 'Dejar al último asesor asignado', help: 'Gana la asignación más reciente, sea de ONE o de WhatsApp, y se copia al otro.', reason: 'Se conserva la última asignación' },
  other: { label: 'Usar el asesor de WhatsApp', help: 'ONE pasa a tener el mismo asesor que WhatsApp.', reason: 'Se conserva el asesor de WhatsApp' },
  pick: { label: 'Elegir otro asesor', help: 'El asesor que elijas queda en ONE y en WhatsApp.', reason: '' },
  close: { label: 'Cerrar por inactividad', help: 'Cierra el ciclo en ONE y en WhatsApp. Si el cliente vuelve, se abre un ciclo nuevo.', reason: 'Ciclo antiguo sin actividad' },
};

const dates = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'short',
});

function fmt(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(+date) ? value : dates.format(date);
}

function targetOf(item: Item, action: Action, picked: string) {
  if (action === 'one') return item.one;
  if (action === 'other') return item.other;
  if (action === 'pick') return picked;
  if (!item.one || !item.other) return item.one || item.other;
  return Date.parse(item.assignedWa ?? '') > Date.parse(item.assigned ?? '') ? item.other : item.one;
}

/** Por qué un caso no entra en la acción elegida; null si se puede aplicar. */
function blockedBy(item: Item, action: Action, picked: string, many: boolean) {
  if (item.payment && action === 'close') return 'Tiene un pago reportado';
  if (item.payment && many) return 'Con pago reportado, se decide uno por uno';
  if (action === 'close') return null;
  if (!item.linked) return 'Vínculo incompatible con WhatsApp';
  const to = targetOf(item, action, picked);
  if (!to) return action === 'pick' ? 'Falta elegir el asesor' : 'Sin asesor en ese lado';
  return item.eligible.includes(to) ? null : 'Asesor sin habilitación en el programa';
}

const tally = (values: string[]) => Object.entries(values.reduce<Record<string, number>>((acc, value) => {
  acc[value] = (acc[value] ?? 0) + 1;
  return acc;
}, {})).sort((a, b) => b[1] - a[1]);

const message = (cause: unknown) => cause instanceof ApiRequestError || cause instanceof Error ? cause.message : 'No se pudo guardar';

/** Coordinador → Conflictos: asesor distinto entre ONE y WhatsApp, y fichas repetidas de una misma persona. */
export function CrmEducacionConflictsPanel() {
  const toast = useToast();
  const [owners, setOwners] = useState<Item[]>();
  const [duplicates, setDuplicates] = useState<CrmEducationDuplicate[]>();
  const [error, setError] = useState('');
  const [kind, setKind] = useState<'all' | Kind>('all');
  const [motive, setMotive] = useState('all');
  const [age, setAge] = useState('0');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [deciding, setDeciding] = useState<Item[]>([]);
  const [action, setAction] = useState<Action>('one');
  const [picked, setPicked] = useState('');
  const [reason, setReason] = useState('');
  const [comparing, setComparing] = useState<CrmEducationDuplicate>();
  const [batch, setBatch] = useState<{ items: CrmEducationDuplicate[]; merge: boolean }>();
  const [progress, setProgress] = useState<number | null>(null);
  const [failures, setFailures] = useState<string[]>([]);
  const stop = useRef(false);
  const [reload, setReload] = useState(0);
  // La lista consulta mali-whatsapp: como máximo cada 30 s.
  const live = useLiveRefresh(30_000);
  const lastLive = useRef(live);
  const inDecision = deciding.length > 0 || Boolean(comparing) || Boolean(batch) || progress !== null;

  useEffect(() => {
    const quiet = live !== lastLive.current;
    lastLive.current = live;
    // Aviso en vivo con una decisión en curso: se espera a que termine.
    if (quiet && inDecision) return;
    let alive = true;
    if (!quiet) {
      setError('');
      setOwners(undefined);
      setDuplicates(undefined);
      setChecked(new Set());
    }
    // Por separado: sin mali-whatsapp no hay conflictos de asesores, pero las fichas repetidas sí se pueden resolver.
    void Promise.allSettled([api.listCrmEducationOwnerReview(), api.listCrmEducationDuplicates()]).then(([one, two]) => {
      if (!alive) return;
      if (one.status === 'fulfilled') setOwners(one.value);
      if (two.status === 'fulfilled') setDuplicates(two.value);
      if (!quiet) setError([
        one.status === 'rejected' ? `Asesores distintos: ${message(one.reason)}` : '',
        two.status === 'rejected' ? `Fichas repetidas: ${message(two.reason)}` : '',
      ].filter(Boolean).join(' · '));
      else if (one.status === 'fulfilled' && two.status === 'fulfilled') setError('');
    });
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- inDecision solo frena el aviso en vivo
  }, [reload, live]);

  const loaded = Boolean(owners || duplicates);
  const found = useMemo(() => {
    const limit = Date.now() - Number(age) * 86_400_000;
    return toRows(owners ?? [], duplicates ?? []).filter(row =>
      (age === '0' || !row.activity || Date.parse(row.activity) <= limit) && matchesSearch(row.search, query));
  }, [owners, duplicates, age, query]);
  const ofKind = kind === 'all' ? found : found.filter(row => row.kind === kind);
  const motives = kind === 'all' ? [] : tally(ofKind.flatMap(row => row.motives));
  const visible = motive === 'all' ? ofKind : ofKind.filter(row => row.motives.includes(motive));
  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  const current = Math.min(page, pages);
  const shown = visible.slice((current - 1) * pageSize, current * pageSize);
  const chosen = visible.filter(row => checked.has(row.id));
  const chosenOwners = chosen.flatMap(row => row.kind === 'owner' ? [row.item] : []);
  const chosenDuplicates = chosen.flatMap(row => row.kind === 'duplicate' ? [row.item] : []);
  const shownChecked = shown.filter(row => checked.has(row.id)).length;

  /** Cambiar el filtro quita las marcas: no se acciona sobre algo que ya no se ve. */
  function filter(change: () => void) {
    change();
    setPage(1);
    setChecked(new Set());
  }

  function mark(ids: string[], value: boolean) {
    setChecked(before => {
      const next = new Set(before);
      for (const id of ids) if (value) next.add(id); else next.delete(id);
      return next;
    });
  }

  function open(rows: Item[], next: Action) {
    setDeciding(rows);
    setAction(next);
    setPicked('');
    setReason(ACTIONS[next].reason);
  }

  const many = deciding.length > 1;
  const ready = deciding.filter(item => !blockedBy(item, action, picked, many));
  const blocked = tally(deciding.flatMap(item => blockedBy(item, action, picked, many) ?? []));
  const result = action === 'close' ? [] : tally(ready.map(item => targetOf(item, action, picked)));
  const recent = action === 'close'
    ? ready.filter(item => Date.now() - Date.parse(item.last_activity) < 30 * 86_400_000).length : 0;
  const busy = progress !== null;

  /** Uno a uno: cada caso se revalida en el servidor y queda en su historial. */
  async function run<T>(items: T[], label: (item: T) => string, save: (item: T) => Promise<unknown>) {
    stop.current = false;
    const failed: string[] = [];
    let done = 0;
    for (const item of items) {
      if (stop.current) break;
      setProgress(done + failed.length);
      try {
        await save(item);
        done += 1;
      } catch (cause) {
        failed.push(`${label(item)}: ${message(cause)}`);
      }
    }
    setProgress(null);
    setFailures(failed);
    setDeciding([]);
    setBatch(undefined);
    setReload(value => value + 1);
    if (done) toast.success(`${done} ${done === 1 ? 'conflicto resuelto' : 'conflictos resueltos'}`);
  }

  const apply = () => run(ready, item => `#${item.cycle}`, item => action === 'close'
    ? api.patchCrmEducationOpportunity(item.id, { stage_slug: 'inactividad', close: true, note: reason.trim() })
    : api.resolveCrmEducationOwnerReview(item.id, { advisor_email: targetOf(item, action, picked), version: item.version, reason: reason.trim() }));

  return <div className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h3 className="text-lg font-semibold">Conflictos</h3>
        <p className="text-sm text-muted-foreground">
          Ciclos con un asesor distinto en ONE y en WhatsApp, y personas con dos fichas. Decide uno por uno o marca varios y resuélvelos juntos.
        </p>
      </div>
      <Button type="button" variant="outline" onClick={() => setReload(value => value + 1)}>Actualizar</Button>
    </div>

    {loaded && <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input type="search" className="w-full sm:w-80" aria-label="Buscar conflicto" value={query}
          placeholder="Nombre, DNI, teléfono, correo, curso o asesor"
          onChange={event => filter(() => { setQuery(event.target.value); setMotive('all'); })} />
        {(['all', 'owner', 'duplicate'] as const).map(id => <Button key={id} type="button" size="sm" variant={kind === id ? 'default' : 'outline'}
          aria-pressed={kind === id} onClick={() => filter(() => { setKind(id); setMotive('all'); })}>
          {id === 'all' ? 'Todos' : KINDS[id]} ({id === 'all' ? found.length : found.filter(row => row.kind === id).length})</Button>)}
        <Select value={age} onValueChange={value => filter(() => { setAge(value); setMotive('all'); })}>
          <SelectTrigger aria-label="Antigüedad" className="ml-auto w-60"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="0">Con cualquier actividad</SelectItem>
            {[7, 15, 30, 60].map(days => <SelectItem key={days} value={String(days)}>Sin actividad hace {days} días o más</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {motives.length > 0 && <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">Motivo:</span>
        {[['all', ofKind.length] as [string, number], ...motives].map(([id, count]) => (
          <Button key={id} type="button" size="sm" variant={motive === id ? 'secondary' : 'ghost'} aria-pressed={motive === id}
            onClick={() => filter(() => setMotive(id))}>{id === 'all' ? 'Todos' : id} ({count})</Button>
        ))}
      </div>}
    </div>}

    {chosen.length > 0 && <div className="sticky top-0 z-10 space-y-2 rounded-lg border bg-card p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-2 text-sm font-medium">{chosen.length} {chosen.length === 1 ? 'marcado' : 'marcados'} de {visible.length}</span>
        {chosen.length < visible.length && <Button type="button" size="sm" variant="outline"
          onClick={() => mark(visible.map(row => row.id), true)}>Marcar los {visible.length} del filtro</Button>}
        <Button type="button" size="sm" variant="ghost" onClick={() => setChecked(new Set())}>Quitar marcas</Button>
      </div>
      {chosenOwners.length > 0 && <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">{KINDS.owner} ({chosenOwners.length}):</span>
        <Button type="button" size="sm" onClick={() => open(chosenOwners, 'one')}>Conservar el de ONE</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => open(chosenOwners, 'latest')}>Dejar al último asignado</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => open(chosenOwners, 'pick')}>Elegir otro asesor</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => open(chosenOwners, 'close')}>Cerrar ciclos</Button>
      </div>}
      {chosenDuplicates.length > 0 && <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">{KINDS.duplicate} ({chosenDuplicates.length}):</span>
        <Button type="button" size="sm" onClick={() => setBatch({ items: chosenDuplicates, merge: true })}>Unir fichas</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setBatch({ items: chosenDuplicates, merge: false })}>Son personas distintas</Button>
      </div>}
    </div>}

    {failures.length > 0 && <AlertBanner variant="error">
      {failures.length} sin resolver. Siguen en la lista si el conflicto continúa.
      <ul className="mt-1 max-h-40 list-disc overflow-y-auto pl-5">{failures.map(text => <li key={text}>{text}</li>)}</ul>
    </AlertBanner>}
    {error && <AlertBanner variant="error">{error}</AlertBanner>}
    {!error && !loaded && <TableShellSkeleton rows={6} />}
    {loaded && !visible.length && <EmptyState title="Sin conflictos en este filtro" />}
    {visible.length > 0 && <div className="overflow-x-auto rounded-lg border">
      <table className="min-w-full text-sm">
        <thead className="bg-muted/40 text-left text-muted-foreground">
          <tr>
            <th className="px-3 py-2">
              <Checkbox aria-label="Marcar esta página"
                checked={shownChecked === shown.length ? true : shownChecked ? 'indeterminate' : false}
                onCheckedChange={value => mark(shown.map(row => row.id), value === true)} />
            </th>
            <th className="px-3 py-2 font-medium">Conflicto</th>
            <th className="px-3 py-2 font-medium">En ONE / Ficha 1</th>
            <th className="px-3 py-2 font-medium">En WhatsApp / Ficha 2</th>
            <th className="px-3 py-2 font-medium"><span className="sr-only">Acción</span></th>
          </tr>
        </thead>
        <tbody>
          {shown.map(row => {
            const name = row.kind === 'owner' ? `#${row.item.cycle}` : row.item.persons[0].name;
            return <tr key={row.id} className="border-t">
              <td className="px-3 py-2 align-top">
                <Checkbox aria-label={`Marcar ${name}`} checked={checked.has(row.id)} onCheckedChange={value => mark([row.id], value === true)} />
              </td>
              <td className="space-y-1 px-3 py-2 align-top">
                <Badge variant={row.kind === 'owner' ? 'outline' : 'secondary'}>{KINDS[row.kind]}</Badge>
                <div>{row.motives.join(' · ')}</div>
                {row.kind === 'owner' && <>
                  <div className="font-medium">{row.item.name || 'Sin nombre'}</div>
                  <div className="text-muted-foreground">#{row.item.cycle} · {row.item.program.toUpperCase()} · {stages[row.item.stage] || row.item.stage}</div>
                  <ChatLinks conversations={row.item.conversations} />
                </>}
                <div className="text-muted-foreground">Última actividad: {fmt(row.activity)}</div>
              </td>
              {row.kind === 'owner' ? <>
                <td className="px-3 py-2 align-top">
                  <div className="font-medium">{row.item.one || 'Sin asesor'}</div>
                  <div className="text-muted-foreground">Asignado: {fmt(row.item.assigned)}</div>
                  <div className="text-muted-foreground">Último toque: {row.item.touch?.by || '—'} · {fmt(row.item.touch?.at)}</div>
                </td>
                <td className="px-3 py-2 align-top">
                  <div className="font-medium">{row.item.other || 'Sin asesor'}</div>
                  <div className="text-muted-foreground">Asignado: {fmt(row.item.assignedWa)}</div>
                  <div className="text-muted-foreground">Toma: {row.item.claimant || '—'} · {fmt(row.item.claim)}</div>
                  <div className="text-muted-foreground">Último envío: {row.item.sender || '—'} · {fmt(row.item.reply)}</div>
                </td>
              </> : row.item.persons.map(person => <td key={person.id} className="px-3 py-2 align-top">
                <div className="font-medium">{person.name}</div>
                <div className="break-words text-muted-foreground">{personData(person)}</div>
                <ul className="my-1 space-y-0.5">{person.cycles.filter(cycle => !cycle.closed).map(cycle => <li key={cycle.id}>{cycleText(cycle)}</li>)}</ul>
                <ChatLinks conversations={person.conversations} />
              </td>)}
              <td className="px-3 py-2 align-top">
                <Button type="button" size="sm" variant="outline" aria-label={`Decidir ${name}`}
                  onClick={() => row.kind === 'owner' ? open([row.item], row.item.one ? 'one' : 'other') : setComparing(row.item)}>Decidir</Button>
              </td>
            </tr>;
          })}
        </tbody>
      </table>
      {pages > 1 && <Pagination className="border-t p-3" page={current} totalPages={pages} onPageChange={setPage} />}
    </div>}

    {comparing && <DuplicateDialog item={comparing} onClose={() => setComparing(undefined)}
      onResolved={() => { setComparing(undefined); setReload(value => value + 1); }} />}
    {batch && <DuplicatesBatchDialog {...batch} progress={progress} onClose={() => setBatch(undefined)} onStop={() => { stop.current = true; }}
      onRun={run} />}
    <Dialog open={deciding.length > 0} onOpenChange={value => { if (!value && !busy) setDeciding([]); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{many ? `Resolver ${deciding.length} conflictos` : `Resolver el ciclo #${deciding[0]?.cycle}`}</DialogTitle>
          <DialogDescription>
            {many ? 'La misma decisión se aplica a todos los marcados.'
              : `ONE: ${deciding[0]?.one || 'sin asesor'} · WhatsApp: ${deciding[0]?.other || 'sin asesor'} · ${deciding[0]?.reason}`}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="owner-action">Qué hacer</Label>
            <Select value={action} disabled={busy} onValueChange={value => {
              setAction(value as Action);
              setReason(ACTIONS[value as Action].reason);
            }}>
              <SelectTrigger id="owner-action"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(ACTIONS).map(([id, item]) => <SelectItem key={id} value={id}>{item.label}</SelectItem>)}</SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{ACTIONS[action].help}</p>
          </div>
          {action === 'pick' && <div className="grid gap-1.5">
            <Label htmlFor="owner-advisor">Asesor</Label>
            <Select value={picked} disabled={busy} onValueChange={setPicked}>
              <SelectTrigger id="owner-advisor"><SelectValue placeholder="Elegir asesor" /></SelectTrigger>
              <SelectContent>{[...new Set(deciding.flatMap(item => item.eligible))].sort().map(email =>
                <SelectItem key={email} value={email}>{email}</SelectItem>)}</SelectContent>
            </Select>
          </div>}
          <div className="grid gap-1.5">
            <Label htmlFor="owner-reason">Motivo</Label>
            <Input id="owner-reason" value={reason} disabled={busy} maxLength={500} onChange={event => setReason(event.target.value)}
              placeholder="Queda en el historial del ciclo" />
          </div>
          <div className="space-y-1 rounded-md border bg-muted/20 p-3 text-sm" role="status">
            <p className="font-medium">{busy ? `Resolviendo ${progress + 1} de ${ready.length}…`
              : action === 'close' ? `Se ${ready.length === 1 ? 'cerrará 1 ciclo' : `cerrarán ${ready.length} ciclos`}`
                : `Se ${ready.length === 1 ? 'resolverá 1 conflicto' : `resolverán ${ready.length} conflictos`}`}</p>
            {result.length > 0 && <p className="break-words text-muted-foreground">Quedan con: {result.map(([email, count]) => `${email} (${count})`).join(', ')}</p>}
            {recent > 0 && <p className="text-amber-700 dark:text-amber-400">
              Ojo: {recent} {recent === 1 ? 'tuvo' : 'tuvieron'} actividad en los últimos 30 días. Usa el filtro de antigüedad para dejar solo los antiguos.</p>}
            {blocked.length > 0 && <p className="text-amber-700 dark:text-amber-400">
              Fuera de esta acción: {blocked.map(([text, count]) => `${text} (${count})`).join(', ')}</p>}
          </div>
        </div>
        <DialogFooter>
          {busy ? <Button type="button" variant="outline" onClick={() => { stop.current = true; }}>Detener</Button>
            : <Button type="button" variant="outline" onClick={() => setDeciding([])}>Cancelar</Button>}
          <Button type="button" variant={action === 'close' ? 'destructive' : 'default'}
            disabled={busy || !ready.length || !reason.trim()} onClick={() => void apply()}>
            {action === 'close' ? 'Cerrar' : 'Resolver'} {many ? ready.length : ''}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}

function DuplicatesBatchDialog({ items, merge, progress, onClose, onStop, onRun }: {
  items: CrmEducationDuplicate[]; merge: boolean; progress: number | null; onClose: () => void; onStop: () => void;
  onRun: (items: CrmEducationDuplicate[], label: (item: CrmEducationDuplicate) => string, save: (item: CrmEducationDuplicate) => Promise<unknown>) => Promise<void>;
}) {
  const confirm = useConfirm();
  const busy = progress !== null;
  const plans = items.map(item => ({ item, plan: mergePlan(item) }));
  const ready = merge ? plans.filter(row => !row.plan.blocked).map(row => row.item) : items;
  const blocked = merge ? tally(plans.flatMap(row => row.plan.blocked ?? [])) : [];
  const onlyMail = merge ? ready.filter(item => item.shared.join() === 'correo').length : 0;

  async function apply() {
    if (merge && !await confirm({ title: `¿Unir ${ready.length} ${ready.length === 1 ? 'par' : 'pares'} de fichas?`,
      description: mergeBatchSummary(ready), confirmLabel: 'Sí, unir', variant: 'destructive' })) return;
    const merged = new Set<string>();
    return onRun(ready, item => item.persons.map(person => person.name).join(' y '), async item => {
      const [a, b] = item.persons;
      if (!merge) return api.distinctCrmEducationPersons(a.id, b.id);
      const plan = mergePlan(item);
      if (plan.blocked !== undefined) throw new Error(plan.blocked);
      // Tres fichas de la misma persona: al unir dos, la tercera se decide con los datos ya juntos.
      if (merged.has(a.id) || merged.has(b.id)) throw new Error('Una de las dos se acaba de unir con otra ficha. Revísala de nuevo');
      await api.mergeCrmEducationPersons(plan.keep.id, { person_id: plan.other.id, close_cycle_ids: [], advisors: plan.advisors });
      merged.add(a.id).add(b.id);
    });
  }

  return <Dialog open onOpenChange={value => { if (!value && !busy) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{merge ? 'Unir fichas' : 'Son personas distintas'}</DialogTitle>
        <DialogDescription>
          {merge ? 'En cada par queda la ficha más antigua y sigue el asesor del ciclo más reciente. No se cierra ningún ciclo: si es la misma compra, decide ese caso uno por uno. No se puede separar después desde aquí.'
            : 'Cada par queda como dos personas y no se vuelve a avisar.'}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-2 text-sm">
        <p className="font-medium" role="status">{busy ? `Resolviendo ${progress + 1} de ${ready.length}…` : `${ready.length} ${ready.length === 1 ? 'par' : 'pares'}`}</p>
        {onlyMail > 0 && <p className="text-amber-700 dark:text-amber-400">
          Ojo: {onlyMail} solo {onlyMail === 1 ? 'comparte' : 'comparten'} el correo. Puede ser una pareja o un familiar.</p>}
        {blocked.length > 0 && <p className="text-amber-700 dark:text-amber-400">
          Fuera de esta acción: {blocked.map(([text, count]) => `${text} (${count})`).join(', ')}</p>}
        <ul className="max-h-60 divide-y overflow-y-auto rounded-md border">{ready.map(item => <li key={item.id} className="p-2">
          {item.persons[0].name} {merge ? '←' : '·'} {item.persons[1].name}
          <span className="block text-muted-foreground">Mismo {item.shared.join(' y ')}</span>
        </li>)}</ul>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={busy ? onStop : onClose}>{busy ? 'Detener' : 'Cancelar'}</Button>
        <Button type="button" disabled={busy || !ready.length} onClick={() => void apply()}>{merge ? 'Unir' : 'Marcar como distintas'} {ready.length}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
