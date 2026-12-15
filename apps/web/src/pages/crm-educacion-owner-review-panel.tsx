import { useEffect, useMemo, useState } from 'react';
import { AlertBanner, EmptyState, TableShellSkeleton } from '@/components/feedback';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/contexts/toast-context';
import { api, ApiRequestError } from '@/lib/api';
import { hasModule } from '@/lib/user-modules';
import { stages } from './crm-educacion-cola-panel';
import {
  Badge, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui';

type Item = Awaited<ReturnType<typeof api.listCrmEducationOwnerReview>>[number];
type Filter = 'review' | 'automatic' | 'all';

const dates = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'short',
});

function fmt(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(+date) ? value : dates.format(date);
}

function canCoordinate(user: ReturnType<typeof useAuth>['user']) {
  if (!user) return false;
  if (user.isSuperAdmin || user.role === 'admin') return true;
  return hasModule(user, 'crm_educacion_coordinator');
}

export function CrmEducacionOwnerReviewPanel() {
  const { user } = useAuth();
  const toast = useToast();
  const allowed = canCoordinate(user);
  const [items, setItems] = useState<Item[]>();
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('review');
  const [selected, setSelected] = useState<Item | null>(null);
  const [advisor, setAdvisor] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [batchPreview, setBatchPreview] = useState<Awaited<ReturnType<typeof api.batchCrmEducationOwnerReview>> | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!allowed) return;
    let alive = true;
    setError('');
    setItems(undefined);
    void api.listCrmEducationOwnerReview()
      .then(rows => { if (alive) setItems(rows); })
      .catch(err => {
        if (!alive) return;
        setError(err instanceof ApiRequestError ? err.message : 'No se pudo cargar la bandeja');
      });
    return () => { alive = false; };
  }, [allowed, reload]);

  const visible = useMemo(() => {
    if (!items) return [];
    if (filter === 'automatic') return items.filter(item => item.automatic);
    if (filter === 'review') return items.filter(item => !item.automatic);
    return items;
  }, [items, filter]);

  const counts = useMemo(() => ({
    all: items?.length ?? 0,
    automatic: items?.filter(item => item.automatic).length ?? 0,
    review: items?.filter(item => !item.automatic).length ?? 0,
  }), [items]);

  if (!allowed) {
    return <AlertBanner variant="error">
      Solo coordinación o administración puede revisar titulares inconsistentes.
    </AlertBanner>;
  }

  async function dryRunBatch() {
    setBusy(true);
    try {
      const result = await api.batchCrmEducationOwnerReview({ dry_run: true });
      setBatchPreview(result);
      toast.success(`Simulación: ${result.total} casos`);
    } catch (err) {
      toast.error(err instanceof ApiRequestError ? err.message : 'No se pudo simular el lote');
    } finally {
      setBusy(false);
    }
  }

  async function resolveSelected() {
    if (!selected || !advisor || !reason.trim()) return;
    setBusy(true);
    try {
      await api.resolveCrmEducationOwnerReview(selected.id, {
        advisor_email: advisor, version: selected.version, reason: reason.trim(),
      });
      toast.success(`Ciclo ${selected.cycle} asignado a ${advisor}`);
      setSelected(null);
      setAdvisor('');
      setReason('');
      setReload(value => value + 1);
    } catch (err) {
      toast.error(err instanceof ApiRequestError ? err.message : 'No se pudo guardar la decisión');
    } finally {
      setBusy(false);
    }
  }

  return <div className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h3 className="text-lg font-semibold">Titulares inconsistentes</h3>
        <p className="text-sm text-muted-foreground">
          ONE y WhatsApp no coinciden. Coordinación decide quién conserva el lead.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={() => setReload(value => value + 1)}>
          Actualizar
        </Button>
        <Button type="button" variant="outline" disabled={busy || !counts.automatic} onClick={() => void dryRunBatch()}>
          Simular lote ({counts.automatic})
        </Button>
      </div>
    </div>

    <div className="flex flex-wrap gap-2">
      {([
        ['review', `A revisión (${counts.review})`],
        ['automatic', `Automáticos (${counts.automatic})`],
        ['all', `Todos (${counts.all})`],
      ] as const).map(([id, label]) => (
        <Button key={id} type="button" size="sm" variant={filter === id ? 'default' : 'outline'}
          onClick={() => setFilter(id)}>{label}</Button>
      ))}
    </div>

    {batchPreview && <p className="text-sm text-muted-foreground">
      Última simulación: {batchPreview.total} listos
      ({batchPreview.one_to_wa} ONE→WhatsApp, {batchPreview.wa_to_one} WhatsApp→ONE).
      Para aplicar el lote usa el endpoint con dry_run=false cuando se autorice.
    </p>}

    {error && <AlertBanner variant="error">{error}</AlertBanner>}
    {!error && !items && <TableShellSkeleton rows={6} />}
    {!error && items && !visible.length && <EmptyState title="Sin inconsistencias en este filtro" />}
    {!error && visible.length > 0 && <div className="overflow-x-auto rounded-lg border">
      <table className="min-w-full text-sm">
        <thead className="bg-muted/40 text-left text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">Ciclo</th>
            <th className="px-3 py-2 font-medium">Persona</th>
            <th className="px-3 py-2 font-medium">ONE</th>
            <th className="px-3 py-2 font-medium">WhatsApp</th>
            <th className="px-3 py-2 font-medium">Motivo</th>
            <th className="px-3 py-2 font-medium">Evidencia</th>
            <th className="px-3 py-2 font-medium" />
          </tr>
        </thead>
        <tbody>
          {visible.map(item => <tr key={item.id} className="border-t">
            <td className="px-3 py-2 align-top">
              <div className="font-medium">#{item.cycle}</div>
              <div className="text-muted-foreground">{item.program.toUpperCase()} · {stages[item.stage] || item.stage}</div>
              {item.automatic && <Badge variant="outline" className="mt-1">Automático</Badge>}
            </td>
            <td className="px-3 py-2 align-top">{item.name || '—'}</td>
            <td className="px-3 py-2 align-top">
              <div>{item.one || 'Sin titular'}</div>
              <div className="text-muted-foreground">{fmt(item.assigned)}</div>
            </td>
            <td className="px-3 py-2 align-top">
              <div>{item.other || 'Sin titular'}</div>
              <div className="text-muted-foreground">{fmt(item.assignedWa)}</div>
            </td>
            <td className="px-3 py-2 align-top">
              {item.reason}
              {item.payment && <div className="text-amber-700 dark:text-amber-400">Pago reportado</div>}
            </td>
            <td className="px-3 py-2 align-top text-muted-foreground">
              <div>Toma: {item.claimant || '—'} · {fmt(item.claim)}</div>
              <div>Último envío: {item.sender || '—'} · {fmt(item.reply)}</div>
              <div>Toque ONE: {item.touch?.by || '—'} · {fmt(item.touch?.at)}</div>
            </td>
            <td className="px-3 py-2 align-top">
              <Button type="button" size="sm" onClick={() => {
                setSelected(item);
                setAdvisor(item.one || item.other || item.eligible[0] || '');
                setReason(item.automatic ? 'Lote sincronizables 15/12/2026' : '');
              }}>Decidir</Button>
            </td>
          </tr>)}
        </tbody>
      </table>
    </div>}

    <Dialog open={Boolean(selected)} onOpenChange={open => { if (!open) setSelected(null); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Quién conserva el lead #{selected?.cycle}</DialogTitle>
          <DialogDescription>
            La decisión se escribe en ONE y se refleja en WhatsApp. Motivo obligatorio.
          </DialogDescription>
        </DialogHeader>
        {selected && <div className="grid gap-3">
          <p className="text-sm text-muted-foreground">
            ONE: {selected.one || 'sin titular'} · WhatsApp: {selected.other || 'sin titular'} · {selected.reason}
          </p>
          <div className="grid gap-1.5">
            <Label htmlFor="owner-advisor">Asesor titular</Label>
            <Select value={advisor} onValueChange={setAdvisor}>
              <SelectTrigger id="owner-advisor"><SelectValue placeholder="Elegir asesor" /></SelectTrigger>
              <SelectContent>
                {[...new Set([selected.one, selected.other, ...selected.eligible].filter(Boolean))].map(email => (
                  <SelectItem key={email} value={email!}>{email}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="owner-reason">Motivo</Label>
            <Input id="owner-reason" value={reason} onChange={event => setReason(event.target.value)}
              placeholder="Ej. Conserva quien tomó el lead" />
          </div>
        </div>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setSelected(null)}>Cancelar</Button>
          <Button type="button" disabled={busy || !advisor || !reason.trim()} onClick={() => void resolveSelected()}>
            Confirmar titular
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
