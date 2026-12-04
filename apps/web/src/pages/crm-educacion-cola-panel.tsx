import { useEffect, useState } from 'react';
import { EmptyState, TableShellSkeleton } from '@/components/feedback';
import { useToast } from '@/contexts/toast-context';
import { api, type EducationCategoryScope } from '@/lib/api';
import {
  Badge, Button, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Tabs, TabsContent, TabsList, TabsTrigger,
} from '@/components/ui';

type QueueItem = Awaited<ReturnType<typeof api.listCrmEducationQueue>>['items'][number];
type CycleDetail = Awaited<ReturnType<typeof api.getCrmEducationCycleDetail>>;

function formatWhen(value: string | null | undefined) {
  if (!value) return '—';
  return new Date(value).toLocaleString('es-PE', { timeZone: 'America/Lima' });
}

export function CrmEducacionColaPanel({
  categoria,
}: {
  categoria: EducationCategoryScope;
}) {
  return (
    <Tabs defaultValue="mine" className="space-y-4">
      <TabsList aria-label="Vistas de CRM Educación">
        <TabsTrigger value="mine">Mi trabajo</TabsTrigger>
        <TabsTrigger value="team">Equipo</TabsTrigger>
      </TabsList>
      <TabsContent value="mine">
        <Tabs defaultValue="pending" className="space-y-4">
          <TabsList aria-label="Mi trabajo">
            <TabsTrigger value="pending">Pendientes</TabsTrigger>
            <TabsTrigger value="cycles">Mis ciclos</TabsTrigger>
          </TabsList>
          <TabsContent value="pending"><CycleList categoria={categoria} initialView="my_pending" /></TabsContent>
          <TabsContent value="cycles"><CycleList categoria={categoria} initialView="my_cycles" /></TabsContent>
        </Tabs>
      </TabsContent>
      <TabsContent value="team">
        <Tabs defaultValue="queue" className="space-y-4">
          <TabsList aria-label="Equipo">
            <TabsTrigger value="queue">Cola y asignación</TabsTrigger>
            <TabsTrigger value="follow-up">Seguimiento</TabsTrigger>
            <TabsTrigger value="shifts">Turnos</TabsTrigger>
          </TabsList>
          <TabsContent value="queue"><CycleList categoria={categoria} initialView="unassigned" /></TabsContent>
          <TabsContent value="follow-up"><CycleList categoria={categoria} initialView="all_open" /></TabsContent>
          <TabsContent value="shifts"><TeamShifts /></TabsContent>
        </Tabs>
      </TabsContent>
    </Tabs>
  );
}

const weekdays = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

function TeamShifts() {
  const [shifts, setShifts] = useState<Awaited<ReturnType<typeof api.listCrmEducationShifts>>>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    void api.listCrmEducationShifts()
      .then((data) => { if (active) setShifts(data); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, []);
  if (error) return <p role="alert">No se pudieron cargar los turnos.</p>;
  if (!shifts) return <TableShellSkeleton rows={4} cols={3} density="compact" />;
  if (!shifts.length) return <EmptyState title="Sin turnos programados" />;
  return (
    <ul className="divide-y rounded-md border">
      {shifts.map((shift) => (
        <li key={shift.id} className="flex flex-wrap gap-x-4 gap-y-1 p-3 text-sm">
          <span className="font-medium">{weekdays[shift.weekday]}</span>
          <span>{shift.startTime} a {shift.endTime}</span>
          <span className="text-muted-foreground">{shift.advisorEmail}</span>
        </li>
      ))}
    </ul>
  );
}

type QueueView = 'unassigned' | 'all_open' | 'overdue' | 'my_pending' | 'my_cycles';

function CycleList({ categoria, initialView }: {
  categoria: EducationCategoryScope;
  initialView: QueueView;
}) {
  const toast = useToast();
  const [view, setView] = useState<QueueView>(initialView);
  const [canAssign, setCanAssign] = useState(false);
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<QueueItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CycleDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [assignEmail, setAssignEmail] = useState('');
  const [txnCode, setTxnCode] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const data = await api.listCrmEducationQueue({
        categoria: categoria === 'all' ? undefined : categoria,
        view,
        limit: 50,
      });
      setRows(data.items);
      setCanAssign(data.can_assign);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo cargar la cola');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoria, view]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    void api.getCrmEducationCycleDetail(selectedId)
      .then((data) => {
        if (!cancelled) setDetail(data);
      })
      .catch((error) => {
        if (!cancelled) toast.error(error instanceof Error ? error.message : 'No se pudo abrir ficha');
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => { cancelled = true; };
  }, [selectedId, toast]);

  async function assign() {
    if (!selectedId || !assignEmail.trim()) return;
    setBusy(true);
    try {
      await api.assignCrmEducationOpportunity(selectedId, {
        advisor_email: assignEmail.trim(),
        reason: 'Asignación desde cola',
      });
      toast.success('Asignado');
      setAssignEmail('');
      await load();
      setDetail(await api.getCrmEducationCycleDetail(selectedId));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Solo el coordinador puede asignar');
    } finally {
      setBusy(false);
    }
  }

  async function firstContact(outcome: 'no_exchange' | 'conversation') {
    if (!selectedId) return;
    setBusy(true);
    try {
      await api.firstContactCrmEducationOpportunity(selectedId, {
        outcome,
        channel: 'whatsapp',
      });
      toast.success(outcome === 'conversation' ? 'En conversación' : 'Esperando respuesta');
      setDetail(await api.getCrmEducationCycleDetail(selectedId));
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo registrar');
    } finally {
      setBusy(false);
    }
  }

  async function reportPayment() {
    if (!selectedId || !txnCode.trim()) return;
    setBusy(true);
    try {
      await api.reportCrmEducationPayment(selectedId, {
        transaction_code: txnCode.trim(),
        amount_agreed: amount ? Number(amount) : undefined,
        modality: 'pago_unico',
      });
      toast.success('Pago reportado');
      setTxnCode('');
      setAmount('');
      setDetail(await api.getCrmEducationCycleDetail(selectedId));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo reportar el pago');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        {initialView === 'all_open' && <div className="space-y-1">
          <Label>Vista</Label>
          <Select value={view} onValueChange={(v) => setView(v as typeof view)}>
            <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all_open">Abiertos</SelectItem>
              <SelectItem value="overdue">Vencidos</SelectItem>
            </SelectContent>
          </Select>
        </div>}
        <Button type="button" variant="outline" onClick={() => void load()}>Actualizar</Button>
      </div>

      {loading ? <TableShellSkeleton rows={6} cols={5} density="compact" /> : rows.length === 0
        ? <EmptyState title="Cola vacía" description="No hay ciclos para esta vista." />
        : (
          <div className="grid gap-4 lg:grid-cols-2">
            <ul className="space-y-2">
              {rows.map((row) => {
                const name = `${row.person.name ?? ''} ${row.person.last_name ?? ''}`.trim();
                const selected = selectedId === row.id;
                return (
                  <li key={row.id}>
                    <button
                      type="button"
                      disabled={!row.can_open}
                      className={`w-full rounded-md border px-3 py-2 text-left text-sm ${
                        selected ? 'border-foreground bg-muted/30' : 'border-border'
                      }`}
                      onClick={() => setSelectedId(row.id)}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{name || 'Sin nombre'}</span>
                        <Badge variant="secondary" className="text-[10px]">{row.stage_slug}</Badge>
                        <Badge variant="outline" className="text-[10px]">{row.category}</Badge>
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        Titular: {row.advisor_email || '—'} · Próxima: {row.next_action_type || '—'}
                        {' · '}{formatWhen(row.next_action_at)}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {row.interest_course || row.source_label || row.channel}
                        {typeof row.total_attempts === 'number' ? ` · Intentos ${row.total_attempts}` : ''}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="rounded-md border border-border p-3 text-sm">
              {!selectedId ? (
                <p className="text-muted-foreground">Selecciona un ciclo para ver la ficha.</p>
              ) : detailLoading || !detail ? (
                <p className="text-muted-foreground">Cargando ficha…</p>
              ) : (
                <div className="space-y-3">
                  <div>
                    <div className="text-xs text-muted-foreground">Contacto</div>
                    <div className="font-medium">
                      {String((detail.person as { name?: string } | undefined)?.name ?? '')}
                      {' '}
                      {String((detail.person as { last_name?: string } | undefined)?.last_name ?? '')}
                    </div>
                    <div className="font-mono text-xs">
                      {String((detail.person as { phone?: string } | undefined)?.phone ?? '—')}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>Etapa: <strong>{String(detail.stage_slug ?? '')}</strong></div>
                    <div>Titular: {String(detail.advisor_email ?? '—')}</div>
                    <div>Intentos msg: {String(detail.total_message_attempts ?? 0)}</div>
                    <div>Intentos call: {String(detail.total_call_attempts ?? 0)}</div>
                    <div>Próxima: {String(detail.next_action_type ?? '—')}</div>
                    <div>{formatWhen(detail.next_action_at as string | null)}</div>
                  </div>
                  {detail.beneficiary ? (
                    <p className="text-xs text-muted-foreground">
                      Beneficiario:{' '}
                      {String((detail.beneficiary as { name?: string }).name ?? '')}
                      {' '}
                      {String((detail.beneficiary as { last_name?: string }).last_name ?? '')}
                    </p>
                  ) : null}

                  {canAssign && <div className="space-y-2 rounded-md border border-dashed p-2">
                    <Label className="text-xs">Asignar (coordinador)</Label>
                    <div className="flex flex-wrap gap-2">
                      <Input
                        value={assignEmail}
                        onChange={(e) => setAssignEmail(e.target.value)}
                        placeholder="asesor@mali.pe"
                        className="w-56"
                      />
                      <Button type="button" size="sm" disabled={busy} onClick={() => void assign()}>
                        Asignar
                      </Button>
                    </div>
                  </div>}

                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void firstContact('no_exchange')}>
                      Intento sin intercambio
                    </Button>
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void firstContact('conversation')}>
                      Conversación efectiva
                    </Button>
                  </div>

                  <div className="space-y-2 rounded-md border border-dashed p-2">
                    <Label className="text-xs">Reportar pago</Label>
                    <div className="flex flex-wrap gap-2">
                      <Input
                        value={txnCode}
                        onChange={(e) => setTxnCode(e.target.value)}
                        placeholder="Código transferencia"
                        className="w-44"
                      />
                      <Input
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        placeholder="Monto"
                        className="w-28"
                      />
                      <Button type="button" size="sm" disabled={busy} onClick={() => void reportPayment()}>
                        Reportar
                      </Button>
                    </div>
                    {detail.sale ? (
                      <p className="text-xs text-muted-foreground">
                        Venta {String((detail.sale as { payment_status?: string }).payment_status)} ·
                        saldo {String((detail.sale as { balance?: number }).balance ?? '—')}
                      </p>
                    ) : null}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
    </div>
  );
}
