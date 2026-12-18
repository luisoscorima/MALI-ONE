import { useEffect, useRef, useState } from 'react';
import { useLiveRefresh } from '@/lib/crm-educacion-live';
import { AlertBanner, EmptyState, TableShellSkeleton } from '@/components/feedback';
import { useToast } from '@/contexts/toast-context';
import { api, type CrmEducationDuplicate, type CrmEducationFamily } from '@/lib/api';
import { stages } from './crm-educacion-cola-panel';
import {
  Badge, Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Label,
} from '@/components/ui';

const day = (iso: string) => new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeZone: 'America/Lima' }).format(new Date(iso));
type Person = CrmEducationDuplicate['persons'][number];
type Cycle = Person['cycles'][number];

const cycleText = (cycle: Cycle) => [
  cycle.wa_cycle_id ? `#${cycle.wa_cycle_id}` : null, cycle.category.toUpperCase(), stages[cycle.stage_slug] || cycle.stage_slug,
  cycle.interest, cycle.advisor_email ?? 'Sin asesor', day(cycle.created_at),
].filter(Boolean).join(' · ');

const personData = (person: Person) =>
  [...person.phones, person.email, person.document_id ? `Doc. ${person.document_id}` : null].filter(Boolean).join(' · ') || 'Sin datos de contacto';

/** Aviso en la ficha y al reportar un pago: este cliente parece tener otra ficha. */
export function DuplicateNotice({ duplicates }: { duplicates?: CrmEducationFamily['duplicates'] }) {
  if (!duplicates?.length) return null;
  return <AlertBanner variant="info">
    Este cliente parece tener otra ficha: {duplicates.map(row => [row.name, ...new Set(row.open_cycles.map(cycle =>
      `${cycle.category.toUpperCase()} con ${cycle.advisor_email ?? 'nadie aún'}`))].join(', ')).join('; ')}.
    {' '}Coordinación lo resuelve en «Fichas repetidas».
  </AlertBanner>;
}

/** Coordinador → Fichas repetidas: la misma persona que entró por otra línea, formulario o número. */
export function CrmEducacionDuplicatesPanel() {
  const [items, setItems] = useState<CrmEducationDuplicate[]>();
  const [error, setError] = useState('');
  const [deciding, setDeciding] = useState<CrmEducationDuplicate>();
  const [reload, setReload] = useState(0);
  const live = useLiveRefresh(30_000);
  const loaded = useRef(false);

  useEffect(() => {
    let alive = true;
    void api.listCrmEducationDuplicates()
      .then(rows => { if (alive) { setItems(rows); setError(''); loaded.current = true; } })
      .catch(cause => { if (alive && !loaded.current) setError(cause instanceof Error ? cause.message : 'No se pudo cargar la lista'); });
    return () => { alive = false; };
  }, [reload, live]);

  return <div className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h3 className="text-lg font-semibold">Fichas repetidas{items ? ` (${items.length})` : ''}</h3>
        <p className="text-sm text-muted-foreground">
          Dos fichas con el mismo teléfono, correo o documento. Decide si son la misma persona o dos distintas, por ejemplo una pareja que comparte correo.
        </p>
      </div>
      <Button type="button" variant="outline" onClick={() => setReload(value => value + 1)}>Actualizar</Button>
    </div>
    {error && <AlertBanner variant="error">{error}</AlertBanner>}
    {!error && !items && <TableShellSkeleton rows={6} />}
    {items && !items.length && <EmptyState title="No hay fichas repetidas" />}
    <ul className="space-y-3">{items?.map(item => <li key={item.id} className="space-y-3 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex flex-wrap gap-2">{item.shared.map(text => <Badge key={text} variant="secondary">Mismo {text}</Badge>)}</span>
        <Button type="button" size="sm" variant="outline" onClick={() => setDeciding(item)}>Decidir</Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">{item.persons.map(person => <div key={person.id}>
        <p className="font-medium">{person.name}</p>
        <p className="break-words text-muted-foreground">{personData(person)}</p>
        <ul className="mt-1 space-y-0.5">{person.cycles.filter(cycle => !cycle.closed).map(cycle => <li key={cycle.id}>{cycleText(cycle)}</li>)}</ul>
      </div>)}</div>
    </li>)}</ul>
    {deciding && <DuplicateDialog item={deciding} onClose={() => setDeciding(undefined)}
      onResolved={() => { setDeciding(undefined); setReload(value => value + 1); }} />}
  </div>;
}

export function DuplicateDialog({ item, onClose, onResolved }: {
  item: CrmEducationDuplicate; onClose: () => void; onResolved: () => void;
}) {
  const toast = useToast();
  const [keepId, setKeepId] = useState(item.persons[0].id);
  const [closing, setClosing] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const keep = item.persons.find(person => person.id === keepId)!;
  const other = item.persons.find(person => person.id !== keepId)!;
  const open = item.persons.flatMap(person => person.cycles).filter(cycle => !cycle.closed);
  const staying = open.filter(cycle => !closing.has(cycle.id));
  // Un solo asesor por programa: si hay más de uno, lo elige el coordinador entre quienes pueden atender todos los ciclos.
  const programs = [...new Set(staying.map(cycle => cycle.category))].flatMap(category => {
    const cycles = staying.filter(cycle => cycle.category === category);
    const owners = [...new Set(cycles.flatMap(cycle => cycle.advisor_email?.toLowerCase() ?? []))];
    const eligible = cycles[0].eligible.filter(email => cycles.every(cycle => cycle.eligible.includes(email)));
    const settled = owners.length === 0
      || (owners.length === 1 && (cycles.every(cycle => cycle.advisor_email) || eligible.includes(owners[0])));
    return settled ? [] : [{ category, owners, eligible: [...eligible].sort((a, b) => Number(owners.includes(b)) - Number(owners.includes(a))) }];
  });
  const ready = programs.every(row => row.eligible.includes(picked[row.category]));

  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    setProblem('');
    try {
      await action();
      toast.success(message);
      onResolved();
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : 'No se pudo guardar');
    } finally {
      setBusy(false);
    }
  }

  return <Dialog open onOpenChange={value => { if (!value && !busy) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>¿Son la misma persona?</DialogTitle>
        <DialogDescription>
          Si lo son, todos sus ciclos, alumnos, pagos, números y chats quedan en una sola ficha. No se puede separar después desde aquí.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4 text-sm">
        <fieldset className="space-y-2" disabled={busy}>
          <legend className="font-medium">Ficha que queda (su nombre y datos mandan)</legend>
          {item.persons.map(person => <label key={person.id} className="flex items-start gap-2 rounded-md border p-2">
            <input type="radio" name="keep" className="mt-1" checked={keepId === person.id} onChange={() => setKeepId(person.id)} />
            <span className="min-w-0"><span className="font-medium">{person.name}</span>
              <span className="block break-words text-muted-foreground">{personData(person)} · desde {day(person.created_at)}</span></span>
          </label>)}
        </fieldset>
        {open.length > 0 && <fieldset className="space-y-2" disabled={busy}>
          <legend className="font-medium">Ciclos abiertos: marca los que son la misma compra para cerrarlos como duplicados</legend>
          {open.map(cycle => {
            const last = !closing.has(cycle.id) && staying.filter(row => row.category === cycle.category).length === 1;
            return <label key={cycle.id} className="flex items-start gap-2">
              <Checkbox checked={closing.has(cycle.id)} disabled={busy || cycle.payment || last} onCheckedChange={value => setClosing(current => {
                const next = new Set(current);
                if (value === true) next.add(cycle.id); else next.delete(cycle.id);
                return next;
              })} />
              <span>{cycleText(cycle)}{cycle.payment ? ' · tiene un pago: no se cierra' : ''}</span>
            </label>;
          })}
        </fieldset>}
        {programs.map(row => <Label key={row.category} className="grid gap-1">Asesor que se queda con {row.category.toUpperCase()}
          <select className="h-9 rounded-md border bg-background px-3 text-sm" disabled={busy} value={picked[row.category] ?? ''}
            onChange={event => setPicked(current => ({ ...current, [row.category]: event.target.value }))}>
            <option value="">Elige…</option>
            {row.eligible.map(email => <option key={email} value={email}>{email}{row.owners.includes(email) ? ' (ya lo atiende)' : ''}</option>)}
          </select>
        </Label>)}
        {problem && <AlertBanner variant="error">{problem}</AlertBanner>}
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>Cancelar</Button>
        {item.shared.length > 0 && <Button type="button" variant="outline" disabled={busy}
          onClick={() => void run(() => api.distinctCrmEducationPersons(keep.id, other.id), 'Quedan como dos personas.')}>Son personas distintas</Button>}
        <Button type="button" disabled={busy || !ready} onClick={() => void run(() => api.mergeCrmEducationPersons(keep.id, {
          person_id: other.id, close_cycle_ids: [...closing],
          advisors: programs.map(row => ({ category: row.category, email: picked[row.category] })),
        }), 'Las dos fichas ahora son una.')}>{busy ? 'Uniendo…' : 'Unir en una ficha'}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
