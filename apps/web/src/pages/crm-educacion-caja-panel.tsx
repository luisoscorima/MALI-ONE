import { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveRefresh } from '@/lib/crm-educacion-live';
import { Copy, Download, Eye, Minus, Plus, X } from 'lucide-react';
import { AlertBanner, EmptyState, TableShellSkeleton } from '@/components/feedback';
import { useToast } from '@/contexts/toast-context';
import {
  api, CRM_EDUCATION_PAYMENT_METHODS, type CrmEducationPaymentIssue, type CrmEducationPendingPayment, type CrmEducationSaleOptions,
} from '@/lib/api';
import {
  Badge, Button, Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, Input, Label, Pagination, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Tabs, TabsContent, TabsList, TabsTrigger,
} from '@/components/ui';
import { tones, TreasuryStatusBadge } from './treasury-status';

const PROVIDER_LABELS: Record<string, string> = { niubiz: 'Niubiz', paycash: 'PagoEfectivo', mercadopago: 'Mercado Pago' };
const METHOD_LABELS = Object.fromEntries(CRM_EDUCATION_PAYMENT_METHODS);
export const MODALITIES: [string, string][] = [['presencial', 'Presencial'], ['virtual', 'Virtual'], ['hibrida', 'Híbrida']];
const SIN_OPERACION = 'sin_operacion';
type CajaTab = 'pending' | 'confirmed' | 'observed' | 'all';

const money = (amount: number, currency = 'PEN') =>
  new Intl.NumberFormat('es-PE', { style: 'currency', currency }).format(amount);
const when = (iso: string | null) => iso
  ? new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Lima' }).format(new Date(iso))
  : '—';
const fullName = (person: { name: string | null; last_name: string | null } | null) =>
  [person?.name, person?.last_name].filter(Boolean).join(' ') || 'Sin nombre';
const same = (a?: string | null, b?: string | null) =>
  Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());
const statusLabel = (status?: string) =>
  status === 'corrected' ? 'Corregido' : status === 'discarded' ? 'Descartado' : status === 'confirmed' ? 'Boleteado' : status === 'observed' ? 'Observado' : 'Por boletear';

/** Mismo criterio que el semáforo de la ficha: ámbar espera a Caja, verde listo, rojo volvió al asesor. */
const statusTone = (status?: string) => tones[status === 'confirmed' ? 'success' : status === 'observed' ? 'danger'
  : status === 'corrected' || status === 'discarded' ? 'neutral' : 'warning'];
const StatusBadge = ({ status }: { status?: string }) =>
  <Badge variant="outline" className={statusTone(status).badge}>{statusLabel(status)}</Badge>;
const StatusDot = ({ status }: { status: string }) =>
  <span aria-hidden="true" className={`size-2 rounded-full ${statusTone(status).dot}`} />;

function billingText(item: CrmEducationPendingPayment) {
  const student = item.beneficiary ?? item.person;
  const sold = item.item;
  return [
    ['Comprobante', item.receipt_number], ['Participante', fullName(student)], ['Documento', student.document_id],
    ['Contacto', fullName(item.person)], ['Teléfono', item.person.phone || student.phone],
    ['Correo', student.email || item.person.email], ['Curso o programa', sold?.label || item.interest_course],
    ['Horario', sold?.schedule], ['Sede', sold?.sede || item.interest_sede],
    ['Otros cursos', item.extra_items?.map(extra => [extra.label, extra.schedule].filter(Boolean).join(' · ')).join(' | ')],
    ['Versión', sold?.version], ['Modalidad', sold?.modality], ['Código de oferta', item.oferta_codigo],
    ['Emitir', item.receipt_type === 'factura' ? `Factura · RUC ${item.invoice_ruc} · ${item.invoice_name}` : 'Boleta'],
    ['Importe', money(item.report_amount, item.currency)], ['Operación', item.reported_txn_code],
    ['Medio', item.reported_method && METHOD_LABELS[item.reported_method]], ['Fecha de reporte', when(item.reported_at)],
    ['Fecha de boleteo', item.billed_at && when(item.billed_at)],
  ].filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`).join('\n');
}

/** Vista Caja: tabs + tabla densa; cada pago se valida en un modal. */
export function CrmEducacionCajaPanel() {
  const [tab, setTab] = useState<CajaTab>('pending');
  const [counts, setCounts] = useState<Record<CajaTab, number>>();
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [search, setSearch] = useState('');
  const [q, setQuery] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  useEffect(() => {
    if (q === search.trim()) return;
    const timer = setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [search, q]);
  const [items, setItems] = useState<CrmEducationPendingPayment[]>();
  const [issues, setIssues] = useState<CrmEducationPaymentIssue[]>([]);
  const [options, setOptions] = useState<CrmEducationSaleOptions>();
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const live = useLiveRefresh();
  const lastLive = useRef(live);

  useEffect(() => {
    let cancelled = false;
    // Aviso en vivo: recarga sin vaciar la lista ni cerrar el pago abierto.
    const quiet = live !== lastLive.current;
    lastLive.current = live;
    if (!quiet) {
      setError(null);
      setItems(undefined);
    }
    void Promise.all([api.listCrmEducationPendingPayments(tab, { page, limit, q, from, to }), api.getCrmEducationSaleOptions()])
      .then(([data, catalog]) => {
        if (cancelled) return;
        setCounts(data.counts);
        setPage(data.page);
        setItems(data.items);
        setIssues(data.issues);
        setOptions(catalog);
        if (!quiet) setOpenId(null);
      })
      .catch(cause => {
        if (!cancelled && !quiet) setError(cause instanceof Error ? cause.message : 'No se pudo cargar la lista de Caja.');
      });
    return () => { cancelled = true; };
  }, [reload, tab, page, limit, q, from, to, live]);

  const refresh = () => setReload(value => value + 1);

  return <section className="space-y-3" aria-labelledby="caja-title">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 id="caja-title" className="text-2xl font-semibold tracking-tight">Caja</h2>
        <p className="text-sm text-muted-foreground">
          Reportes del más reciente al más antiguo. Las fechas corresponden a la hora de Lima.
        </p>
      </div>
      <Button type="button" variant="outline" onClick={refresh}>Actualizar</Button>
    </div>

    <div className="flex flex-wrap items-end gap-3">
      <Label className="grid min-w-52 flex-1 gap-1">Buscar
        <Input type="search" placeholder="Nombre, DNI, teléfono, correo, curso u operación" value={search} onChange={e => setSearch(e.target.value)} />
      </Label>
      <Label className="grid gap-1">Desde
        <Input type="date" value={from} max={to || undefined} onChange={e => { setFrom(e.target.value); setPage(1); }} />
      </Label>
      <Label className="grid gap-1">Hasta
        <Input type="date" value={to} min={from || undefined} onChange={e => { setTo(e.target.value); setPage(1); }} />
      </Label>
      <Button variant="ghost" onClick={() => { setSearch(''); setQuery(''); setFrom(''); setTo(''); setPage(1); }}>Limpiar filtros</Button>
    </div>
    <Tabs value={tab} onValueChange={value => { setTab(value as CajaTab); setPage(1); }}>
      <TabsList className="h-auto flex-wrap">
        <TabsTrigger value="pending"><StatusDot status="pending" />Por boletear ({counts?.pending ?? "…"})</TabsTrigger>
        <TabsTrigger value="confirmed"><StatusDot status="confirmed" />Boleteados ({counts?.confirmed ?? "…"})</TabsTrigger>
        <TabsTrigger value="observed"><StatusDot status="observed" />Observados ({counts?.observed ?? "…"})</TabsTrigger>
        <TabsTrigger value="all">Todos ({counts?.all ?? "…"})</TabsTrigger>
      </TabsList>
      <TabsContent value={tab} className="mt-3 space-y-2">
        {error ? <AlertBanner variant="error">{error} <Button type="button" variant="ghost" onClick={refresh}>Reintentar</Button></AlertBanner>
          : !items || !options ? <TableShellSkeleton rows={6} cols={9} density="compact" />
            : !items.length && !issues.length ? <EmptyState title="Sin reportes" description="No hay pagos en este filtro." />
              : <div className="overflow-x-auto rounded-md border">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                    <tr>
                      <th className="px-2 py-1.5 font-medium">Alumno</th>
                      <th className="px-2 py-1.5 font-medium">Doc.</th>
                      <th className="px-2 py-1.5 font-medium">Curso</th>
                      <th className="px-2 py-1.5 font-medium">Horario / sede</th>
                      <th className="px-2 py-1.5 font-medium">Importe</th>
                      <th className="px-2 py-1.5 font-medium">Código</th>
                      <th className="px-2 py-1.5 font-medium">Estado</th>
                      <th className="px-2 py-1.5 font-medium">Fecha</th>
                      <th className="px-2 py-1.5 font-medium"><span className="sr-only">Acción</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map(item => {
                      const student = item.beneficiary ?? item.person;
                      const open = openId === item.report_id;
                      const doc = student.document_id || '—';
                      const course = item.item?.label || item.interest_course || '—';
                      const schedule = [item.item?.schedule, item.item?.sede || item.interest_sede].filter(Boolean).join(' · ') || '—';
                      const code = item.reported_txn_code || '—';
                      return <tr key={item.report_id}
                          className={`cursor-pointer border-b hover:bg-muted/30 ${open ? 'bg-muted/40' : ''}`}
                          onClick={() => setOpenId(item.report_id)}>
                          <td className="px-2 py-1.5">
                            {fullName(item.beneficiary ?? item.person)}
                            <span className="block text-xs text-muted-foreground">{student.phone || item.person.phone}</span>
                          </td>
                          <td className="px-2 py-1.5">{doc}</td>
                          <td className="px-2 py-1.5">{course}</td>
                          <td className="px-2 py-1.5">{schedule}</td>
                          <td className="px-2 py-1.5">{money(item.report_amount, item.currency)}</td>
                          <td className="px-2 py-1.5">
                            {code}
                            {item.reported_method ? <span className="block text-xs text-muted-foreground">{METHOD_LABELS[item.reported_method] ?? item.reported_method}</span> : null}
                          </td>
                          <td className="px-2 py-1.5"><StatusBadge status={item.report_status} /></td>
                          <td className="px-2 py-1.5 text-xs text-muted-foreground whitespace-nowrap">{when(item.reported_at)}
                            {item.billed_at && <span className="block">Boleteado {when(item.billed_at)}</span>}</td>
                          <td className="px-2 py-1.5">
                            <Button size="sm" variant={(item.report_status ?? 'pending') === 'pending' ? 'default' : 'outline'}
                              onClick={event => { event.stopPropagation(); setOpenId(item.report_id); }}>
                              {(item.report_status ?? 'pending') === 'pending' ? 'Validar' : 'Ver'}
                            </Button>
                          </td>
                        </tr>;
                    })}
                    {issues.map(issue => <tr key={issue.sale_id || issue.opportunity_id} className="border-b">
                      <td className="px-2 py-1.5">{issue.person || 'Sin nombre'}</td>
                      <td className="px-2 py-1.5">{issue.document_id || '—'}</td>
                      <td className="px-2 py-1.5" colSpan={2}>{issue.reason}</td>
                      <td className="px-2 py-1.5">{issue.amount == null ? '—' : money(issue.amount)}</td>
                      <td className="px-2 py-1.5">{issue.code || '—'}</td>
                      <td className="px-2 py-1.5"><StatusBadge status="observed" /></td>
                      <td className="px-2 py-1.5 text-xs text-muted-foreground whitespace-nowrap">{when(issue.date)}</td>
                      <td className="px-2 py-1.5 text-xs text-muted-foreground">
                        Lo tiene el asesor
                        {issue.advisor && <span className="block">{issue.advisor}</span>}
                      </td>
                    </tr>)}
                  </tbody>
                </table>
              </div>}
        {(() => {
          const selected = items?.find(item => item.report_id === openId);
          return <Dialog open={Boolean(selected)} onOpenChange={value => { if (!value) setOpenId(null); }}>
            <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
              <DialogHeader>
                <DialogTitle>{selected ? `${fullName(selected.beneficiary ?? selected.person)} · ${money(selected.report_amount, selected.currency)}` : 'Pago'}</DialogTitle>
                <DialogDescription>{selected && <><StatusBadge status={selected.report_status} /> Reportado {when(selected.reported_at)}</>}</DialogDescription>
              </DialogHeader>
              {selected && ((selected.report_status ?? 'pending') === 'pending' && options
                ? <PendingDetail item={selected} options={options} onDone={() => { setOpenId(null); refresh(); }} />
                : <ReadOnlyDetail item={selected} onDone={() => { setOpenId(null); refresh(); }} />)}
            </DialogContent>
          </Dialog>;
        })()}
        {items && counts && <Pagination page={page} pageSize={limit}
          onPageSizeChange={size => { setLimit(size); setPage(1); }}
          summary={counts[tab] ? `${(page - 1) * limit + 1}–${Math.min(page * limit, counts[tab])} de ${counts[tab]}` : 'Sin reportes'}
          totalPages={Math.ceil(counts[tab] / limit)} onPageChange={setPage} />}
      </TabsContent>
    </Tabs>
  </section>;
}

function useCopy() {
  const toast = useToast();
  return async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copiado`);
    } catch {
      toast.error('No se pudo copiar');
    }
  };
}

/** Un dato para boletear con su botón de copiar al lado. */
function CopyField({ label, value, wide, onCopy }: {
  label: string; value?: string | null; wide?: boolean; onCopy: (label: string, value: string) => void;
}) {
  return <div className={`flex items-start justify-between gap-2 rounded-md border bg-muted/20 px-3 py-2 ${wide ? 'sm:col-span-2' : ''}`}>
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-line break-words text-sm font-medium">{value || '—'}</dd>
    </div>
    {value && <Button type="button" size="icon-xs" variant="ghost" className="shrink-0" aria-label={`Copiar ${label}`}
      title={`Copiar ${label}`} onClick={() => onCopy(label, value)}><Copy aria-hidden="true" /></Button>}
  </div>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="space-y-2">
    <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h4>
    <dl className="grid gap-2 sm:grid-cols-2">{children}</dl>
  </section>;
}

/** Lo que Caja copia al sistema de boletas: alumno, comprobante, lo comprado y el pago; el voucher al costado. */
function BillingData({ item }: { item: CrmEducationPendingPayment }) {
  const copy = useCopy();
  const student = item.beneficiary ?? item.person;
  const sold = item.item;
  const factura = item.receipt_type === 'factura';
  const field = (label: string, value?: string | null, wide?: boolean) =>
    <CopyField label={label} value={value} wide={wide} onCopy={copy} />;
  return <div className="grid gap-4 lg:grid-cols-[1fr_15rem]">
    <div className="space-y-4">
      <Section title={`Comprobante a emitir: ${factura ? 'Factura' : 'Boleta'}`}>
        {factura ? <>{field('RUC', item.invoice_ruc)}{field('Razón social', item.invoice_name)}</>
          : field('Emitir', 'Boleta')}
        {field('Código de oferta', item.oferta_codigo)}
        {item.receipt_number && field('Comprobante emitido', item.receipt_number)}
      </Section>
      <Section title="Alumno (para la boleta)">
        {field('Nombres y apellidos', fullName(student), true)}
        {field('Documento', student.document_id)}
        {field('Celular', student.phone || item.person.phone)}
        {field('Correo', student.email || item.person.email, true)}
      </Section>
      {item.beneficiary && <Section title="Cliente que paga">
        {field('Cliente', fullName(item.person))}
        {field('Celular del cliente', item.person.phone)}
      </Section>}
      <Section title="Lo que compró">
        {field(item.category === 'ep' ? 'Programa o curso' : 'Curso', sold?.label || item.interest_course, true)}
        {item.category === 'ep' ? <>{field('Versión', sold?.version)}{field('Modalidad', sold?.modality)}</>
          : <>{field('Horario', sold?.schedule)}{field('Sede', sold?.sede || item.interest_sede)}</>}
        {item.extra_items?.map((extra, index) => <CopyField key={index} wide label={`Otro curso ${index + 2}`} onCopy={copy}
          value={[extra.label, extra.schedule, extra.sede, extra.version, extra.modality].filter(Boolean).join(' · ')} />)}
      </Section>
      <Section title="Pago">
        {field('Importe de este pago', money(item.report_amount, item.currency))}
        {field('Operación', item.reported_txn_code)}
        {field('Medio', item.reported_method ? METHOD_LABELS[item.reported_method] ?? item.reported_method : null)}
        {field('Fecha de reporte', when(item.reported_at))}
        {item.billed_at && field('Fecha de boleteo', when(item.billed_at))}
      </Section>
    </div>
    <aside className="space-y-3 text-sm">
      <div className="space-y-1">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Voucher del cliente</h4>
        <Proof key={item.report_id} item={item} />
        {!item.has_proof && !item.proof_url && <p className="text-muted-foreground">El asesor no adjuntó imagen.</p>}
      </div>
      <dl className="grid grid-cols-2 gap-x-2 gap-y-1 rounded-md border p-2">
        <dt className="text-muted-foreground">Acordado</dt><dd className="text-right">{money(item.amount_agreed, item.currency)}</dd>
        <dt className="text-muted-foreground">Validado</dt><dd className="text-right">{money(item.amount_applied, item.currency)}</dd>
        <dt className="font-medium">Saldo</dt><dd className="text-right font-medium">{money(item.balance, item.currency)}</dd>
      </dl>
      {item.advisor_email && <p className="break-words text-muted-foreground">Asesor: {item.advisor_email}</p>}
      <Button type="button" size="sm" variant="outline" className="w-full"
        onClick={() => void copy('Todos los datos', billingText(item))}><Copy aria-hidden="true" /> Copiar todo</Button>
    </aside>
  </div>;
}

function ReadOnlyDetail({ item, onDone }: { item: CrmEducationPendingPayment; onDone: () => void }) {
  const toast = useToast();
  const [reversing, setReversing] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  async function reverse() {
    setBusy(true);
    try {
      await api.reverseCrmEducationPayment(item.application_id!, reason.trim());
      toast.success('Validación anulada. El pago volvió a «Por boletear».');
      onDone();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo anular');
      setBusy(false);
    }
  }
  return <div className="space-y-4 text-sm">
    {item.observed_note && <AlertBanner variant="info">Observación de Caja: {item.observed_note}</AlertBanner>}
    {item.caja_note && <AlertBanner variant="info">Anotaciones del asesor: {item.caja_note}</AlertBanner>}
    <BillingData item={item} />
    {item.application_id && (reversing ? <form className="flex flex-wrap items-end gap-2 pt-2"
      onSubmit={event => { event.preventDefault(); void reverse(); }}>
      <Label className="grid min-w-64 flex-1 gap-1">Motivo de la anulación
        <Input value={reason} maxLength={500} required onChange={event => setReason(event.target.value)} autoFocus />
      </Label>
      <Button type="button" variant="outline" disabled={busy} onClick={() => setReversing(false)}>Cancelar</Button>
      <Button type="submit" variant="destructive" disabled={busy || !reason.trim()}>Anular validación</Button>
      <p className="basis-full text-muted-foreground">El pago vuelve a «Por boletear». Si era el único validado, la venta se reabre. No anula la boleta emitida.</p>
    </form> : <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => setReversing(true)}>Anular validación</Button>)}
  </div>;
}

export function Choice({ label, options, value, onChange, disabled }: {
  label: string; options: [string, string][]; value: string; onChange: (value: string) => void; disabled?: boolean;
}) {
  return <Label className="grid gap-1">{label}
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger aria-label={label} className="min-w-48"><SelectValue placeholder="Elige…" /></SelectTrigger>
      <SelectContent>{options.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}</SelectContent>
    </Select>
  </Label>;
}

export function initialItem(item: Pick<CrmEducationPendingPayment, 'item' | 'interest_course' | 'interest_sede'>, options: CrmEducationSaleOptions, ep: boolean) {
  const sold = item.item;
  const byInterest = ep
    ? options.ep?.find(row => same(row.ref.startsWith('programa:') ? row.grupos[0] : row.nombre, item.interest_course))?.ref
    : options.cursos.filter(row => same(row.nombre, item.interest_course)).map(row => `curso:${row.id}`)[0];
  const catalogRef = sold?.catalog_ref ?? byInterest ?? '';
  const curso = options.cursos.find(row => `curso:${row.id}` === catalogRef);
  return {
    catalogRef,
    version: sold?.version ?? '',
    modality: sold?.modality ?? '',
    schedule: sold?.schedule ?? curso?.horario ?? '',
    sede: sold?.sede ?? options.sedes.find(row => same(row.nombre, item.interest_sede) || same(row.slug, item.interest_sede))?.nombre ?? '',
  };
}

function PendingDetail({ item, options, onDone }: {
  item: CrmEducationPendingPayment; options: CrmEducationSaleOptions; onDone: () => void;
}) {
  const toast = useToast();
  // Manda lo que se reportó; sin artículo, la línea del ciclo.
  const ep = item.item?.catalog_ref ? Boolean(options.ep?.some(row => row.ref === item.item?.catalog_ref)) : item.category === 'ep';
  const reportedWithout = Boolean(item.reported_method);
  const usable = item.candidates.filter(hit => hit.settlement_kind !== 'negative' && hit.settlement_kind !== 'unknown' && hit.available > 0.009);
  const [choice, setChoice] = useState(usable[0]?.provider_payment_id ?? (reportedWithout ? SIN_OPERACION : ''));
  const selected = usable.find(hit => hit.provider_payment_id === choice) ?? null;
  const suggested = item.family_share?.amount
    ?? (selected ? Math.min(item.report_amount, item.balance, selected.available) : Math.min(item.report_amount, item.balance));
  const [amount, setAmount] = useState(suggested > 0 ? suggested.toFixed(2) : '');
  const [sold, setSold] = useState(() => initialItem(item, options, ep));
  const [receipt, setReceipt] = useState('');
  // Sin Treasury: la fecha de pago parte de la del reporte (hora de Lima, UTC-5); Caja la corrige si hace falta.
  const [paidAt, setPaidAt] = useState(() => item.reported_at
    ? new Date(Date.parse(item.reported_at) - 5 * 3600000).toISOString().slice(0, 16) : '');
  const [observing, setObserving] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const missing = item.missing_fields;
  const withoutTreasury = choice === SIN_OPERACION;

  function pick(id: string) {
    setChoice(id);
    const hit = usable.find(row => row.provider_payment_id === id);
    const next = hit ? Math.min(item.report_amount, item.balance, hit.available) : Math.min(item.report_amount, item.balance);
    if (!item.family_share) setAmount(next > 0 ? next.toFixed(2) : '');
  }

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await action();
      toast.success(success);
      onDone();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo guardar');
    } finally {
      setBusy(false);
    }
  }

  const canValidate = Boolean(item.sale_id) && !missing.length && Boolean(choice) && Number(amount) > 0
    && receipt.trim().length >= 3 && Boolean(sold.catalogRef) && (!withoutTreasury || Boolean(paidAt));

  const validate = () => {
    if (!item.sale_id) return toast.error('Este pago no tiene venta asociada; obsérvalo para que el asesor lo reporte de nuevo.');
    void run(() => api.confirmCrmEducationPayment({
      sale_id: item.sale_id!,
      report_id: item.report_id,
      provider: selected ? selected.provider : SIN_OPERACION,
      provider_payment_id: selected?.provider_payment_id,
      amount_applied: Number(amount),
      receipt_number: receipt.trim(),
      paid_at: withoutTreasury && paidAt ? new Date(paidAt).toISOString() : undefined,
      item: ep
        ? { catalog_ref: sold.catalogRef, version: sold.version || undefined, modality: sold.modality || undefined }
        : { catalog_ref: sold.catalogRef, schedule: sold.schedule || undefined, sede: sold.sede || undefined },
      extra_items: item.extra_items?.map(extra => ({
        catalog_ref: extra.catalog_ref ?? '', version: extra.version, modality: extra.modality, schedule: extra.schedule, sede: extra.sede,
      })),
    }), item.closed ? 'Pago validado.' : 'Pago validado. El ciclo quedó como Venta exitosa.');
  };



  return <div className="space-y-4">
    {missing.length > 0 && <AlertBanner variant="error">
      Faltan datos del alumno: {missing.join(', ')}. Obsérvalo para que el asesor los complete.
    </AlertBanner>}
    {item.caja_note && <AlertBanner variant="info">Anotaciones del asesor: {item.caja_note}</AlertBanner>}
    {item.closed && <Badge variant="secondary">Cuota de venta ya ganada</Badge>}
    <BillingData item={item} />

    <h3 className="border-t pt-4 font-semibold">Validar el pago</h3>
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">
        1. Operación en Tesorería {item.reported_txn_code ? `reportada: ${item.reported_txn_code}` : 'sin código'}
        {item.reported_method ? ` · ${METHOD_LABELS[item.reported_method] ?? item.reported_method}` : ''}
      </legend>
      {item.family_share && <p className="text-sm font-medium">Pago de varios alumnos · Aplicar {money(item.family_share.amount, item.currency)} de {money(item.family_share.total, item.currency)} a este ciclo.</p>}
      {item.without_treasury_note && <p className="text-sm text-muted-foreground">{item.without_treasury_note}</p>}
      {item.candidates.length === 0 && item.reported_txn_code
        && <p className="text-sm text-muted-foreground">Ese código todavía no aparece en Tesorería.</p>}
      {item.candidates.map(hit => {
        const disabled = !usable.includes(hit);
        return <label key={hit.provider_payment_id}
          className={`flex items-start gap-2 rounded-md border p-2 text-sm ${disabled ? 'opacity-60' : ''}`}>
          <input type="radio" name={`op-${item.report_id}`} disabled={disabled || busy}
            checked={choice === hit.provider_payment_id} onChange={() => pick(hit.provider_payment_id)} />
          <span>
            <span className="flex flex-wrap items-center gap-2">
              {PROVIDER_LABELS[hit.provider] ?? hit.provider} · {hit.transaction_code} <TreasuryStatusBadge status={hit.status} />
            </span>
            <span className="block text-muted-foreground">
              {money(hit.amount, hit.currency)} · disponible {money(hit.available, hit.currency)}
              {hit.customer_name ? ` · ${hit.customer_name}` : ''} · {when(hit.transacted_at)}
            </span>
          </span>
        </label>;
      })}
      {reportedWithout && <label className="flex items-center gap-2 rounded-md border p-2 text-sm">
        <input type="radio" name={`op-${item.report_id}`} disabled={busy}
          checked={withoutTreasury} onChange={() => pick(SIN_OPERACION)} />
        Validar sin operación de Tesorería
      </label>}
      {!usable.length && !reportedWithout && <p className="text-sm text-muted-foreground">
        Se reportó con código: espera a que la operación aparezca en Tesorería u obsérvalo.
      </p>}
    </fieldset>

    <SoldFields {...{ ep, options, sold, setSold, busy }} legend="2. Confirma lo vendido (queda en la venta)" />
    {Boolean(item.extra_items?.length) && <div className="space-y-1 text-sm">
      <p className="text-muted-foreground">Los otros {item.extra_items!.length} cursos de este pago se confirman junto con este. Si algo no cuadra, observa el pago.</p>
    </div>}

    {/* Barra fija: el cajero siempre tiene a mano el comprobante y las dos decisiones. */}
    <div className="sticky -bottom-4 -mx-4 -mb-4 border-t bg-popover px-4 py-3">
    {observing ? <div className="flex flex-wrap items-end gap-2">
      <Label className="grid min-w-64 flex-1 gap-1">Observación para el asesor
        <Input value={note} onChange={event => setNote(event.target.value)} autoFocus />
      </Label>
      <Button type="button" variant="outline" disabled={busy} onClick={() => setObserving(false)}>Cancelar</Button>
      <Button type="button" disabled={busy || !note.trim()} onClick={() => void run(
        () => api.observeCrmEducationPayment({ opportunity_id: item.opportunity_id, report_id: item.report_id, note: note.trim() }),
        'Pago observado. Volvió al asesor.',
      )}>Enviar observación</Button>
    </div> : <div className="flex flex-wrap items-end gap-2">
      <Label className="grid gap-1">Importe a validar
        <Input type="number" min="0.01" step="0.01" value={amount} readOnly={Boolean(item.family_share)} onChange={event => setAmount(event.target.value)} />
      </Label>
      {withoutTreasury && <Label className="grid gap-1">Fecha y hora de pago
        <Input type="datetime-local" value={paidAt} onChange={event => setPaidAt(event.target.value)} required />
      </Label>}
      <Label className="grid gap-1">N° de comprobante
        <Input value={receipt} onChange={event => setReceipt(event.target.value)} placeholder="B001-123 o F001-45" maxLength={40} required />
      </Label>
      <div className="ml-auto flex gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={() => setObserving(true)}>Observar</Button>
        <Button type="button" disabled={busy || !canValidate} onClick={validate}>Validar y boletear</Button>
      </div>
    </div>}
    </div>
  </div>;
}


export type Sold = ReturnType<typeof initialItem>;
/** Extensión Profesional: programa (o línea) → curso → versión → modalidad. */
export function EpFields({ options, sold, setSold, busy, onlyCrm }: {
  options: CrmEducationSaleOptions; sold: Sold; setSold: React.Dispatch<React.SetStateAction<Sold>>; busy: boolean;
  /** El asesor solo ofrece lo encendido «En CRM»; Caja ve todo. */
  onlyCrm?: boolean;
}) {
  const [picked, setPicked] = useState('');
  const rows = (options.ep ?? []).filter(row => !onlyCrm || row.crm || row.ref === sold.catalogRef);
  const current = rows.find(row => row.ref === sold.catalogRef);
  const group = picked || current?.grupos[0] || '';
  const set = (key: keyof Sold) => (value: string) => setSold(before => ({ ...before, [key]: value }));
  return <>
    <Choice label="Programa" options={[...new Set(rows.flatMap(row => row.grupos))].map(name => [name, name])} value={group} disabled={busy}
      onChange={value => { setPicked(value); if (!current?.grupos.includes(value)) set('catalogRef')(''); }} />
    <Choice label="Curso" options={rows.filter(row => row.grupos.includes(group)).map(row => [row.ref, row.nombre])}
      value={sold.catalogRef} onChange={set('catalogRef')} disabled={busy || !group} />
    {/* Los Cursos Libres no llevan número de versión: su código usa el mes y año de inicio. */}
    <Label className="grid gap-1">{current?.linea === 'ACL' ? 'Inicio (MMAA)' : 'Versión'}
      <Input value={sold.version} placeholder={current?.linea === 'ACL' ? 'Ej. 0926' : 'Ej. 54'} maxLength={80} disabled={busy}
        onChange={event => set('version')(event.target.value)} /></Label>
    <Choice label="Modalidad" options={MODALITIES} value={sold.modality} onChange={set('modality')} disabled={busy} />
  </>;
}

export function SoldFields({ ep, options, sold, setSold, busy, legend = 'Lo vendido' }: {
  ep: boolean; options: CrmEducationSaleOptions; sold: Sold; setSold: React.Dispatch<React.SetStateAction<Sold>>; busy: boolean;
  legend?: string;
}) {
  const setSoldField = (key: keyof typeof sold) => (value: string) => setSold(current => ({ ...current, [key]: value }));
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap items-end gap-2">
        {ep ? <EpFields {...{ options, sold, setSold, busy }} /> : <>
          <Choice label="Curso" options={options.cursos.map(row => [`curso:${row.id}`, row.nombre])}
            value={sold.catalogRef} disabled={busy}
            onChange={value => setSold(current => ({
              ...current, catalogRef: value,
              schedule: options.cursos.find(row => `curso:${row.id}` === value)?.horario || '',
            }))} />
          <Label className="grid gap-1">Horario<Input value={sold.schedule} onChange={event => setSoldField('schedule')(event.target.value)} disabled={busy} /></Label>
          <Choice label="Sede" options={options.sedes.map(row => [row.nombre, row.nombre])} value={sold.sede} onChange={setSoldField('sede')} disabled={busy} />
        </>}
      </div>
    </fieldset>
  );
}

function Proof({ item }: { item: CrmEducationPendingPayment }) {
  const [image, setImage] = useState('');
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!item.has_proof) return;
    let active = true;
    void api.paymentProof(item.report_id).then(res => { if (active) setImage(res.image); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [item.report_id, item.has_proof]);
  if (!item.has_proof) return item.proof_url ? <a className="underline" href={item.proof_url} target="_blank" rel="noreferrer">Ver comprobante anterior</a> : null;
  if (!image) return <p>{failed ? 'No se pudo abrir el comprobante.' : 'Cargando comprobante…'}</p>;
  const file = `comprobante-${item.report_id}.${image.slice(11, image.indexOf(';'))}`;
  return <div className="relative overflow-hidden rounded-md border bg-muted/20">
    <button type="button" className="block w-full cursor-zoom-in" aria-label="Ver imagen" onClick={() => setOpen(true)}>
      <img src={image} className="mx-auto h-56 object-contain" alt="Comprobante de pago" />
    </button>
    <div className="absolute right-2 bottom-2 flex gap-1">
      <Button type="button" size="icon-sm" variant="secondary" aria-label="Ver imagen" title="Ver imagen" onClick={() => setOpen(true)}>
        <Eye aria-hidden="true" />
      </Button>
      <Button asChild size="icon-sm" variant="secondary">
        <a href={image} download={file} aria-label="Descargar" title="Descargar"><Download aria-hidden="true" /></a>
      </Button>
    </div>
    <ProofLightbox open={open} onOpenChange={setOpen} src={image} file={file} />
  </div>;
}

/** Visor a pantalla completa, como el de las imágenes del chat en mali-whatsapp. */
function ProofLightbox({ open, onOpenChange, src, file }: {
  open: boolean; onOpenChange: (open: boolean) => void; src: string; file: string;
}) {
  const [zoom, setZoom] = useState(1);
  const change = (delta: number) => setZoom(current => Math.min(3, Math.max(1, current + delta)));
  // React registra la rueda como pasiva: hace falta el listener nativo para que no desplace la imagen al hacer zoom.
  const stage = useCallback((node: HTMLDivElement | null) => {
    node?.addEventListener('wheel', event => { event.preventDefault(); change(event.deltaY < 0 ? 0.5 : -0.5); }, { passive: false });
  }, []);
  return <Dialog open={open} onOpenChange={value => { setZoom(1); onOpenChange(value); }}>
    <DialogContent showCloseButton={false} aria-describedby={undefined}
      className="top-0 left-0 block h-dvh w-screen max-w-none translate-x-0 translate-y-0 rounded-none bg-black/85 p-0 ring-0 sm:max-w-none">
      <DialogTitle className="sr-only">Comprobante de pago</DialogTitle>
      <div ref={stage} className="flex size-full overflow-auto" onClick={() => { setZoom(1); onOpenChange(false); }}>
        <img src={src} alt="Comprobante de pago" className="m-auto max-h-[88vh] max-w-[92vw] shrink-0" style={{ zoom }}
          onClick={event => event.stopPropagation()} />
      </div>
      <DialogClose asChild>
        <Button type="button" size="icon" variant="secondary" className="absolute top-3 right-3" aria-label="Cerrar"><X aria-hidden="true" /></Button>
      </DialogClose>
      <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 gap-2">
        <Button type="button" size="icon" variant="secondary" aria-label="Reducir zoom" disabled={zoom <= 1} onClick={() => change(-0.5)}><Minus aria-hidden="true" /></Button>
        <Button type="button" variant="secondary" aria-label={`Restablecer zoom, actual ${zoom * 100}%`} onClick={() => setZoom(1)}>{zoom * 100}%</Button>
        <Button type="button" size="icon" variant="secondary" aria-label="Aumentar zoom" disabled={zoom >= 3} onClick={() => change(0.5)}><Plus aria-hidden="true" /></Button>
        <Button asChild variant="secondary"><a href={src} download={file}><Download aria-hidden="true" /> Descargar</a></Button>
      </div>
    </DialogContent>
  </Dialog>;
}
