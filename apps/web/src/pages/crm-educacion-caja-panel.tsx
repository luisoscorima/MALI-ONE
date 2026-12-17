import { useEffect, useState } from 'react';
import { Copy } from 'lucide-react';
import { AlertBanner, EmptyState, TableShellSkeleton } from '@/components/feedback';
import { useToast } from '@/contexts/toast-context';
import {
  api, CRM_EDUCATION_PAYMENT_METHODS, type CrmEducationPendingPayment, type CrmEducationSaleOptions,
} from '@/lib/api';
import {
  Badge, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Input, Label, Pagination, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Tabs, TabsContent, TabsList, TabsTrigger,
} from '@/components/ui';
import { TreasuryStatusBadge } from './treasury-status';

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

function Reconciliation({ reload }: { reload: number }) {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Awaited<ReturnType<typeof api.getCrmEducationReconciliation>>>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    setError(false);
    void api.getCrmEducationReconciliation(page).then(data => {
      if (!active) return;
      if (!data.items.length && page > 1) setPage(1);
      else setResult(data);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [page, reload]);
  if (error) return <AlertBanner variant="error">No se pudo comprobar la conciliación. Pulsa Actualizar.</AlertBanner>;
  if (!result?.total) return null;
  return <details className="rounded-lg border p-3 text-sm">
    <summary className="cursor-pointer font-medium">Por resolver ({result.total})</summary>
    <p className="my-2 text-muted-foreground">Pagos y ventas que no cuadran, sin filtros. Abre la ficha para revisarlos antes de validar.</p>
    <ul className="divide-y">
      {result.items.map(item => <li key={item.sale_id || item.opportunity_id} className="py-2">
        <p className="font-medium">{item.reason}</p>
        <p className="break-words text-muted-foreground">{[
          item.person || 'Persona sin identificar', item.amount != null && money(item.amount),
          item.code && 'Operación ' + item.code, item.advisor || 'Sin asesor',
        ].filter(Boolean).join(' · ')}
          {item.opportunity_id && <a className="ml-2 text-primary underline" target="_blank" rel="noreferrer"
            href={'?ciclo=' + encodeURIComponent(item.opportunity_id)}>Abrir ficha</a>}
        </p>
      </li>)}
    </ul>
    <Pagination page={page} totalPages={Math.ceil(result.total / result.limit)} onPageChange={setPage} />
  </details>;
}

/** Vista Caja: tabs + tabla densa; cada pago se valida en un modal. */
export function CrmEducacionCajaPanel() {
  const toast = useToast();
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
  const [options, setOptions] = useState<CrmEducationSaleOptions>();
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setItems(undefined);
    void Promise.all([api.listCrmEducationPendingPayments(tab, { page, limit, q, from, to }), api.getCrmEducationSaleOptions()])
      .then(([data, catalog]) => {
        if (cancelled) return;
        setCounts(data.counts);
        setPage(data.page);
        setItems(data.items);
        setOptions(catalog);
        setOpenId(null);
      })
      .catch(cause => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'No se pudo cargar la lista de Caja.');
      });
    return () => { cancelled = true; };
  }, [reload, tab, page, limit, q, from, to]);

  const refresh = () => setReload(value => value + 1);

  async function copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copiado`);
    } catch {
      toast.error('No se pudo copiar');
    }
  }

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

    <Reconciliation reload={reload} />
    <div className="flex flex-wrap items-end gap-3">
      <Label className="grid min-w-52 flex-1 gap-1">Buscar
        <Input type="search" placeholder="Nombre, DNI o código de operación" value={search} onChange={e => setSearch(e.target.value)} />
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
        <TabsTrigger value="pending">Por boletear ({counts?.pending ?? "…"})</TabsTrigger>
        <TabsTrigger value="confirmed">Boleteados ({counts?.confirmed ?? "…"})</TabsTrigger>
        <TabsTrigger value="observed">Observados ({counts?.observed ?? "…"})</TabsTrigger>
        <TabsTrigger value="all">Todos ({counts?.all ?? "…"})</TabsTrigger>
      </TabsList>
      <TabsContent value={tab} className="mt-3 space-y-2">
        {error ? <AlertBanner variant="error">{error} <Button type="button" variant="ghost" onClick={refresh}>Reintentar</Button></AlertBanner>
          : !items || !options ? <TableShellSkeleton rows={6} cols={9} density="compact" />
            : !items.length ? <EmptyState title="Sin reportes" description="No hay pagos en este filtro." />
              : <div className="overflow-x-auto rounded-md border">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                    <tr>
                      <th className="px-2 py-1.5 font-medium">Contacto</th>
                      <th className="px-2 py-1.5 font-medium">Doc.</th>
                      <th className="px-2 py-1.5 font-medium">Curso</th>
                      <th className="px-2 py-1.5 font-medium">Horario / sede</th>
                      <th className="px-2 py-1.5 font-medium">Importe</th>
                      <th className="px-2 py-1.5 font-medium">Código</th>
                      <th className="px-2 py-1.5 font-medium">Estado</th>
                      <th className="px-2 py-1.5 font-medium">Fecha</th>
                      <th className="px-2 py-1.5 font-medium">Facturación</th>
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
                            <CopyCell label="Nombre" value={fullName(item.person)} onCopy={copy} />
                            {item.person.phone ? <span className="block text-xs text-muted-foreground">{item.person.phone}</span> : null}
                          </td>
                          <td className="px-2 py-1.5"><CopyCell label="Documento" value={doc} onCopy={copy} /></td>
                          <td className="px-2 py-1.5"><CopyCell label="Curso" value={course} onCopy={copy} /></td>
                          <td className="px-2 py-1.5"><CopyCell label="Horario/sede" value={schedule} onCopy={copy} /></td>
                          <td className="px-2 py-1.5"><CopyCell label="Importe" value={money(item.report_amount, item.currency)} onCopy={copy} /></td>
                          <td className="px-2 py-1.5">
                            <CopyCell label="Código" value={code} onCopy={copy} />
                            {item.reported_method ? <span className="block text-xs text-muted-foreground">{METHOD_LABELS[item.reported_method] ?? item.reported_method}</span> : null}
                          </td>
                          <td className="px-2 py-1.5"><Badge variant="secondary">{statusLabel(item.report_status)}</Badge></td>
                          <td className="px-2 py-1.5 text-xs text-muted-foreground whitespace-nowrap">{when(item.reported_at)}
                            {item.billed_at && <span className="block">Boleteado {when(item.billed_at)}</span>}</td>
                          <td className="px-2 py-1.5">
                            <span className="flex gap-1">
                              <Button size="sm" onClick={event => { event.stopPropagation(); setOpenId(item.report_id); }}>
                                {(item.report_status ?? 'pending') === 'pending' ? 'Validar' : 'Ver'}
                              </Button>
                              <Button size="sm" variant="outline" onClick={event => {
                                event.stopPropagation();
                                void copy('Datos de facturación', billingText(item));
                              }}><Copy aria-hidden="true" /> Copiar datos</Button>
                            </span>
                          </td>
                        </tr>;
                    })}
                  </tbody>
                </table>
              </div>}
        {(() => {
          const selected = items?.find(item => item.report_id === openId);
          return <Dialog open={Boolean(selected)} onOpenChange={value => { if (!value) setOpenId(null); }}>
            <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
              <DialogHeader>
                <DialogTitle>{selected ? `${fullName(selected.beneficiary ?? selected.person)} · ${money(selected.report_amount, selected.currency)}` : 'Pago'}</DialogTitle>
                <DialogDescription>{selected ? `${statusLabel(selected.report_status)} · reportado ${when(selected.reported_at)}` : ''}</DialogDescription>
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

function CopyCell({ label, value, onCopy }: {
  label: string; value: string; onCopy: (label: string, value: string) => void;
}) {
  if (!value || value === '—') return <span>—</span>;
  return <button type="button" className="inline-flex max-w-full items-center gap-1 text-left hover:underline"
    title={`Copiar ${label}`}
    onClick={event => { event.stopPropagation(); onCopy(label, value); }}>
    <span className="truncate">{value}</span>
    <Copy className="size-3 shrink-0 text-muted-foreground" aria-hidden />
  </button>;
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
  return <div className="space-y-1 text-sm">
    <p>Participante: {fullName(item.beneficiary ?? item.person)}
      {(item.beneficiary ?? item.person).document_id ? ` · ${(item.beneficiary ?? item.person).document_id}` : ''}
      {item.advisor_email ? ` · Asesor ${item.advisor_email}` : ''}</p>
    {item.receipt_number && <p>Comprobante emitido <strong>{item.receipt_number}</strong></p>}
    {item.observed_note && <p className="text-muted-foreground">Observación: {item.observed_note}</p>}
    <Proof key={item.report_id} item={item} />
    <p className="text-muted-foreground">Acordado {money(item.amount_agreed, item.currency)} · Validado {money(item.amount_applied, item.currency)} · Saldo {money(item.balance, item.currency)}</p>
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
    ? options.programas.find(row => same(row.nombre, item.interest_course))
    : options.cursos.find(row => same(row.nombre, item.interest_course));
  const catalogRef = sold?.catalog_ref ?? (byInterest ? `${ep ? 'programa' : 'curso'}:${byInterest.id}` : '');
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
  const ep = item.category === 'ep';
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



  return <div className="space-y-3">
    <div className="flex flex-wrap items-start justify-between gap-2 text-sm">
      <div>
        <p className="font-medium">Participante: {fullName(item.beneficiary ?? item.person)}
          {(item.beneficiary ?? item.person).document_id ? ` · Doc. ${(item.beneficiary ?? item.person).document_id}` : ''}
        </p>
        <p className="text-muted-foreground">
          {[item.interest_course, item.interest_sede].filter(Boolean).join(' · ') || 'Interés sin definir'}
          {item.advisor_email ? ` · Asesor ${item.advisor_email}` : ''}
        </p>
        <Proof key={item.report_id} item={item} />
      </div>
      {item.closed && <Badge variant="secondary">Cuota de venta ya ganada</Badge>}
    </div>

    <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
      <div><dt className="text-xs text-muted-foreground">Este reporte</dt><dd>{money(item.report_amount, item.currency)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Acordado venta</dt><dd>{money(item.amount_agreed, item.currency)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Validado</dt><dd>{money(item.amount_applied, item.currency)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Saldo</dt><dd>{money(item.balance, item.currency)}</dd></div>
    </dl>

    <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
      <div><dt className="text-xs text-muted-foreground">Emitir</dt>
        <dd className="font-medium">{item.receipt_type === 'factura' ? 'Factura' : 'Boleta'}</dd></div>
      {item.receipt_type === 'factura' && <div className="col-span-2"><dt className="text-xs text-muted-foreground">RUC y razón social</dt>
        <dd>{item.invoice_ruc} · {item.invoice_name}</dd></div>}
      {item.oferta_codigo && <div><dt className="text-xs text-muted-foreground">Código de oferta</dt><dd>{item.oferta_codigo}</dd></div>}
    </dl>
    {item.caja_note && <AlertBanner variant="info">Anotaciones del asesor: {item.caja_note}</AlertBanner>}

    {missing.length > 0 && <AlertBanner variant="error">
      Faltan datos del participante: {missing.join(', ')}. Obsérvalo para que el asesor los complete.
    </AlertBanner>}

    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">
        Operación {item.reported_txn_code ? `reportada: ${item.reported_txn_code}` : 'sin código'}
        {item.reported_method ? ` · ${METHOD_LABELS[item.reported_method] ?? item.reported_method}` : ''}
      </legend>
      {item.family_share && <p className="text-sm font-medium">Pago familiar · Aplicar {money(item.family_share.amount, item.currency)} de {money(item.family_share.total, item.currency)} a este ciclo.</p>}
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

    <SoldFields {...{ ep, options, sold, setSold, busy }} />
    {Boolean(item.extra_items?.length) && <div className="space-y-1 text-sm">
      <p className="font-medium">Otros cursos de este pago ({item.extra_items!.length})</p>
      <ul className="list-disc pl-5 text-muted-foreground">
        {item.extra_items!.map((extra, index) => <li key={index}>
          {[extra.label, extra.schedule, extra.sede, extra.version, extra.modality].filter(Boolean).join(' · ')}
        </li>)}
      </ul>
      <p className="text-xs text-muted-foreground">Se confirman con el curso de arriba. Si algo no cuadra, observa el pago.</p>
    </div>}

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
      <Button type="button" disabled={busy || !canValidate} onClick={validate}>Validar</Button>
      <Button type="button" variant="outline" disabled={busy} onClick={() => setObserving(true)}>Observar</Button>
    </div>}
  </div>;
}


export type Sold = ReturnType<typeof initialItem>;
export function SoldFields({ ep, options, sold, setSold, busy }: {
  ep: boolean; options: CrmEducationSaleOptions; sold: Sold; setSold: React.Dispatch<React.SetStateAction<Sold>>; busy: boolean;
}) {
  const setSoldField = (key: keyof typeof sold) => (value: string) => setSold(current => ({ ...current, [key]: value }));
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Lo vendido</legend>
      <div className="flex flex-wrap items-end gap-2">
        {ep ? <>
          <Choice label="Programa" options={options.programas.map(row => [`programa:${row.id}`, row.nombre])}
            value={sold.catalogRef} onChange={setSoldField('catalogRef')} disabled={busy} />
          <Label className="grid gap-1">Versión<Input value={sold.version} onChange={event => setSoldField('version')(event.target.value)} disabled={busy} /></Label>
          <Choice label="Modalidad" options={MODALITIES} value={sold.modality} onChange={setSoldField('modality')} disabled={busy} />
        </> : <>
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
  const [expanded, setExpanded] = useState(false);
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
  return <div className="grid justify-items-start gap-1">
    <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <img src={image} className={expanded ? 'max-h-[75vh] max-w-full' : 'h-24'} alt="Comprobante de pago" />
      {expanded ? 'Reducir' : 'Ampliar'}
    </button>
    <a className="underline" download={`comprobante-${item.report_id}.${image.slice(11, image.indexOf(';'))}`} href={image}>Descargar</a>
  </div>;
}
