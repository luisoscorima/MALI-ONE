import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveRefresh } from '@/lib/crm-educacion-live';
import { matchesSearch } from '@/lib/crm-educacion-search';
import { AlertBanner, EmptyState, TableShellSkeleton } from '@/components/feedback';
import { useToast } from '@/contexts/toast-context';
import { api, ApiRequestError } from '@/lib/api';
import { stages } from './crm-educacion-cola-panel';
import {
  Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui';

type Item = Awaited<ReturnType<typeof api.listCrmEducationOwnerReview>>[number];
type Action = 'one' | 'latest' | 'other' | 'pick' | 'close';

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

export function CrmEducacionOwnerReviewPanel() {
  const toast = useToast();
  const [items, setItems] = useState<Item[]>();
  const [error, setError] = useState('');
  const [motive, setMotive] = useState('all');
  const [age, setAge] = useState('0');
  const [query, setQuery] = useState('');
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [deciding, setDeciding] = useState<Item[]>([]);
  const [action, setAction] = useState<Action>('one');
  const [picked, setPicked] = useState('');
  const [reason, setReason] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [failures, setFailures] = useState<string[]>([]);
  const stop = useRef(false);
  const [reload, setReload] = useState(0);
  // La lista consulta mali-whatsapp: como máximo cada 30 s.
  const live = useLiveRefresh(30_000);
  const lastLive = useRef(live);
  const inDecision = deciding.length > 0 || progress !== null;

  useEffect(() => {
    const quiet = live !== lastLive.current;
    lastLive.current = live;
    // Aviso en vivo con una decisión en curso: se espera a que termine.
    if (quiet && inDecision) return;
    let alive = true;
    if (!quiet) {
      setError('');
      setItems(undefined);
      setChecked(new Set());
    }
    void api.listCrmEducationOwnerReview()
      .then(rows => {
        if (!alive) return;
        setItems(rows);
        // Se conserva la selección de lo que sigue en la lista.
        if (quiet) setChecked(current => new Set(rows.map(row => row.id).filter(id => current.has(id))));
      })
      .catch(err => {
        if (!alive || quiet) return;
        setError(err instanceof ApiRequestError ? err.message : 'No se pudo cargar la lista');
      });
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- inDecision solo frena el aviso en vivo
  }, [reload, live]);

  const aged = useMemo(() => {
    const limit = Date.now() - Number(age) * 86_400_000;
    return (items ?? []).filter(item => (age === '0' || Date.parse(item.last_activity) <= limit)
      && matchesSearch([item.name, `#${item.cycle}`, item.search, item.one, item.other], query));
  }, [items, age, query]);
  const motives = tally(aged.map(item => item.reason));
  const visible = motive === 'all' ? aged : aged.filter(item => item.reason === motive);
  const chosen = visible.filter(item => checked.has(item.id));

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

  async function apply() {
    stop.current = false;
    const failed: string[] = [];
    let done = 0;
    // Uno a uno: cada caso revalida su evidencia en el servidor y queda en el historial del ciclo.
    for (const item of ready) {
      if (stop.current) break;
      setProgress(done + failed.length);
      try {
        if (action === 'close') {
          await api.patchCrmEducationOpportunity(item.id, { stage_slug: 'inactividad', close: true, note: reason.trim() });
        } else {
          await api.resolveCrmEducationOwnerReview(item.id, {
            advisor_email: targetOf(item, action, picked), version: item.version, reason: reason.trim(),
          });
        }
        done += 1;
      } catch (err) {
        failed.push(`#${item.cycle}: ${err instanceof ApiRequestError ? err.message : 'No se pudo guardar'}`);
      }
    }
    setProgress(null);
    setFailures(failed);
    setDeciding([]);
    setReload(value => value + 1);
    if (done) toast.success(`${done} ${done === 1 ? 'conflicto resuelto' : 'conflictos resueltos'}`);
  }

  return <div className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h3 className="text-lg font-semibold">Conflictos de asesores</h3>
        <p className="text-sm text-muted-foreground">
          ONE y WhatsApp tienen un asesor distinto en el mismo ciclo. Decide uno por uno o marca varios y resuélvelos juntos.
        </p>
      </div>
      <Button type="button" variant="outline" onClick={() => setReload(value => value + 1)}>Actualizar</Button>
    </div>

    {items && <div className="flex flex-wrap items-center gap-2">
      <Input type="search" className="w-full sm:w-80" aria-label="Buscar conflicto" value={query}
        placeholder="Nombre, DNI, teléfono, correo, curso o asesor"
        onChange={event => { setQuery(event.target.value); setMotive('all'); }} />
      {[['all', aged.length] as [string, number], ...motives].map(([id, count]) => (
        <Button key={id} type="button" size="sm" variant={motive === id ? 'default' : 'outline'} aria-pressed={motive === id}
          onClick={() => setMotive(id)}>{id === 'all' ? 'Todos' : id} ({count})</Button>
      ))}
      <Select value={age} onValueChange={value => { setAge(value); setMotive('all'); }}>
        <SelectTrigger aria-label="Antigüedad" className="ml-auto w-60"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="0">Con cualquier actividad</SelectItem>
          {[7, 15, 30, 60].map(days => <SelectItem key={days} value={String(days)}>Sin actividad hace {days} días o más</SelectItem>)}
        </SelectContent>
      </Select>
    </div>}

    {chosen.length > 0 && <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3">
      <span className="mr-2 text-sm font-medium">{chosen.length} {chosen.length === 1 ? 'marcado' : 'marcados'}</span>
      <Button type="button" size="sm" onClick={() => open(chosen, 'one')}>Conservar el de ONE</Button>
      <Button type="button" size="sm" variant="outline" onClick={() => open(chosen, 'latest')}>Dejar al último asignado</Button>
      <Button type="button" size="sm" variant="outline" onClick={() => open(chosen, 'close')}>Cerrar ciclos</Button>
      <Button type="button" size="sm" variant="outline" onClick={() => open(chosen, 'pick')}>Elegir otro asesor</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setChecked(new Set())}>Quitar marcas</Button>
    </div>}

    {failures.length > 0 && <AlertBanner variant="error">
      {failures.length} sin resolver. Siguen en la lista si el conflicto continúa.
      <ul className="mt-1 max-h-40 list-disc overflow-y-auto pl-5">{failures.map(text => <li key={text}>{text}</li>)}</ul>
    </AlertBanner>}
    {error && <AlertBanner variant="error">{error}</AlertBanner>}
    {!error && !items && <TableShellSkeleton rows={6} />}
    {!error && items && !visible.length && <EmptyState title="Sin conflictos en este filtro" />}
    {!error && visible.length > 0 && <div className="overflow-x-auto rounded-lg border">
      <table className="min-w-full text-sm">
        <thead className="bg-muted/40 text-left text-muted-foreground">
          <tr>
            <th className="px-3 py-2">
              <Checkbox aria-label="Marcar todos los de este filtro"
                checked={chosen.length === visible.length ? true : chosen.length ? 'indeterminate' : false}
                onCheckedChange={value => setChecked(new Set(value === true ? visible.map(item => item.id) : []))} />
            </th>
            <th className="px-3 py-2 font-medium">Ciclo</th>
            <th className="px-3 py-2 font-medium">Persona</th>
            <th className="px-3 py-2 font-medium">Asesor en ONE</th>
            <th className="px-3 py-2 font-medium">Asesor en WhatsApp</th>
            <th className="px-3 py-2 font-medium">Motivo</th>
            <th className="px-3 py-2 font-medium">Evidencia</th>
            <th className="px-3 py-2 font-medium"><span className="sr-only">Acción</span></th>
          </tr>
        </thead>
        <tbody>
          {visible.map(item => <tr key={item.id} className="border-t">
            <td className="px-3 py-2 align-top">
              <Checkbox aria-label={`Marcar ciclo ${item.cycle}`} checked={checked.has(item.id)}
                onCheckedChange={value => setChecked(current => {
                  const next = new Set(current);
                  if (value === true) next.add(item.id); else next.delete(item.id);
                  return next;
                })} />
            </td>
            <td className="px-3 py-2 align-top">
              <div className="font-medium">#{item.cycle}</div>
              <div className="text-muted-foreground">{item.program.toUpperCase()} · {stages[item.stage] || item.stage}</div>
            </td>
            <td className="px-3 py-2 align-top">{item.name || '—'}</td>
            <td className="px-3 py-2 align-top">
              <div>{item.one || 'Sin asesor'}</div>
              <div className="text-muted-foreground">{fmt(item.assigned)}</div>
            </td>
            <td className="px-3 py-2 align-top">
              <div>{item.other || 'Sin asesor'}</div>
              <div className="text-muted-foreground">{fmt(item.assignedWa)}</div>
            </td>
            <td className="px-3 py-2 align-top">{item.reason}</td>
            <td className="px-3 py-2 align-top text-muted-foreground">
              <div>Última actividad: {fmt(item.last_activity)}</div>
              <div>Toma: {item.claimant || '—'} · {fmt(item.claim)}</div>
              <div>Último envío: {item.sender || '—'} · {fmt(item.reply)}</div>
              <div>Toque ONE: {item.touch?.by || '—'} · {fmt(item.touch?.at)}</div>
            </td>
            <td className="px-3 py-2 align-top">
              <Button type="button" size="sm" variant="outline" onClick={() => open([item], item.one ? 'one' : 'other')}>Decidir</Button>
            </td>
          </tr>)}
        </tbody>
      </table>
    </div>}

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
