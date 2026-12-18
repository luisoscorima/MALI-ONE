import { useState } from 'react';
import { AlertBanner } from '@/components/feedback';
import { useConfirm } from '@/hooks/use-confirm';
import { useToast } from '@/contexts/toast-context';
import { api, type CrmEducationDuplicate, type CrmEducationFamily } from '@/lib/api';
import { advisorChoices, mergeSummary } from '@/lib/crm-educacion-duplicates';
import { stages } from './crm-educacion-cola-panel';
import {
  Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Label,
} from '@/components/ui';

const day = (iso: string) => new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeZone: 'America/Lima' }).format(new Date(iso));
type Person = CrmEducationDuplicate['persons'][number];
type Cycle = Person['cycles'][number];

export const cycleText = (cycle: Cycle) => [
  cycle.wa_cycle_id ? `#${cycle.wa_cycle_id}` : null, cycle.category.toUpperCase(), stages[cycle.stage_slug] || cycle.stage_slug,
  cycle.interest, cycle.advisor_email ?? 'Sin asesor', day(cycle.created_at),
].filter(Boolean).join(' · ');

export const personData = (person: Person) =>
  [...person.phones, person.email, person.document_id ? `Doc. ${person.document_id}` : null].filter(Boolean).join(' · ') || 'Sin datos de contacto';

/** Enlaces a los chats de una persona; se abren en otra pestaña. */
export function ChatLinks({ conversations }: { conversations: CrmEducationFamily['members'][number]['conversations'] }) {
  if (!conversations.length) return null;
  return <span className="flex flex-wrap gap-x-3 gap-y-1">
    {conversations.map(item => <a key={item.url} href={item.url} target="_blank" rel="noreferrer"
      className="text-primary underline underline-offset-4">
      Chat de {item.kind === 'whatsapp' ? 'WhatsApp' : 'Prospectia'} · {day(item.date)}
    </a>)}
  </span>;
}

/** Aviso en la ficha y al reportar un pago: este cliente parece tener otra ficha. */
export function DuplicateNotice({ duplicates }: { duplicates?: CrmEducationFamily['duplicates'] }) {
  if (!duplicates?.length) return null;
  return <AlertBanner variant="info">
    Este cliente parece tener otra ficha: {duplicates.map(row => [row.name, ...new Set(row.open_cycles.map(cycle =>
      `${cycle.category.toUpperCase()} con ${cycle.advisor_email ?? 'nadie aún'}`))].join(', ')).join('; ')}.
    {' '}Coordinación lo resuelve en «Conflictos».
  </AlertBanner>;
}

export function DuplicateDialog({ item, onClose, onResolved }: {
  item: CrmEducationDuplicate; onClose: () => void; onResolved: () => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [keepId, setKeepId] = useState(item.persons[0].id);
  const [closing, setClosing] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const keep = item.persons.find(person => person.id === keepId)!;
  const other = item.persons.find(person => person.id !== keepId)!;
  const open = item.persons.flatMap(person => person.cycles).filter(cycle => !cycle.closed);
  const staying = open.filter(cycle => !closing.has(cycle.id));
  const programs = advisorChoices(staying);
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

  async function merge() {
    const advisors = programs.map(row => ({ category: row.category, email: picked[row.category] }));
    if (!await confirm({ title: '¿Unir estas dos fichas?', description: mergeSummary(item, keepId, closing, advisors),
      confirmLabel: 'Sí, unir', variant: 'destructive' })) return;
    await run(() => api.mergeCrmEducationPersons(keep.id, { person_id: other.id, close_cycle_ids: [...closing], advisors }),
      'Las dos fichas ahora son una.');
  }

  async function distinct() {
    if (!await confirm({ title: '¿Son personas distintas?', confirmLabel: 'Sí, son distintas',
      description: `${keep.name} y ${other.name} quedan como dos fichas. No se vuelve a avisar de este par y cada una puede reportar sus pagos.` })) return;
    await run(() => api.distinctCrmEducationPersons(keep.id, other.id), 'Quedan como dos personas.');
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
          {item.persons.map(person => <div key={person.id} className="space-y-1 rounded-md border p-2"><label className="flex items-start gap-2">
            <input type="radio" name="keep" className="mt-1" checked={keepId === person.id} onChange={() => setKeepId(person.id)} />
            <span className="min-w-0"><span className="font-medium">{person.name}</span>
              <span className="block break-words text-muted-foreground">{personData(person)} · desde {day(person.created_at)}</span></span>
          </label><ChatLinks conversations={person.conversations} /></div>)}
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
          onClick={() => void distinct()}>Son personas distintas</Button>}
        <Button type="button" disabled={busy || !ready} onClick={() => void merge()}>{busy ? 'Uniendo…' : 'Unir en una ficha'}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
