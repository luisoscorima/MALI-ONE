import { useEffect, useState } from 'react';
import { AlertBanner, EmptyState, TableShellSkeleton } from '@/components/feedback';
import { useToast } from '@/contexts/toast-context';
import {
  api, CRM_EDUCATION_PAYMENT_METHODS, type CrmEducationPendingPayment, type CrmEducationSaleOptions,
} from '@/lib/api';
import {
  Badge, Button, Card, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui';
import { TreasuryStatusBadge } from './treasury-status';

const PROVIDER_LABELS: Record<string, string> = { niubiz: 'Niubiz', paycash: 'PagoEfectivo', mercadopago: 'Mercado Pago' };
const METHOD_LABELS = Object.fromEntries(CRM_EDUCATION_PAYMENT_METHODS);
const MODALITIES: [string, string][] = [['presencial', 'Presencial'], ['virtual', 'Virtual'], ['hibrida', 'Híbrida']];
const SIN_OPERACION = 'sin_operacion';

const money = (amount: number, currency = 'PEN') =>
  new Intl.NumberFormat('es-PE', { style: 'currency', currency }).format(amount);
const when = (iso: string | null) => iso
  ? new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Lima' }).format(new Date(iso))
  : '—';
const fullName = (person: { name: string | null; last_name: string | null } | null) =>
  [person?.name, person?.last_name].filter(Boolean).join(' ') || 'Sin nombre';
const same = (a?: string | null, b?: string | null) =>
  Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());

/** Vista Caja: pago + datos + N° de comprobante = Venta exitosa; Observar lo devuelve al asesor. */
export function CrmEducacionCajaPanel() {
  const [items, setItems] = useState<CrmEducationPendingPayment[]>();
  const [options, setOptions] = useState<CrmEducationSaleOptions>();
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    void Promise.all([api.listCrmEducationPendingPayments(), api.getCrmEducationSaleOptions()])
      .then(([data, catalog]) => { if (!cancelled) { setItems(data.items); setOptions(catalog); } })
      .catch(cause => { if (!cancelled) setError(cause instanceof Error ? cause.message : 'No se pudo cargar la lista de Caja.'); });
    return () => { cancelled = true; };
  }, [reload]);

  const refresh = () => setReload(value => value + 1);
  return <section className="space-y-3" aria-labelledby="caja-title">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 id="caja-title" className="text-2xl font-semibold tracking-tight">Caja · pagos por validar</h2>
        <p className="text-sm text-muted-foreground">
          Revisa el importe y los datos del participante, emite el comprobante y regístralo. Validar cierra el ciclo como Venta exitosa; Observar lo devuelve al asesor.
        </p>
      </div>
      <Button type="button" variant="outline" onClick={refresh}>Actualizar</Button>
    </div>
    {error ? <AlertBanner variant="error">{error} <Button type="button" variant="ghost" onClick={refresh}>Reintentar</Button></AlertBanner>
      : !items || !options ? <TableShellSkeleton rows={4} cols={4} density="compact" />
        : !items.length ? <EmptyState title="Sin pagos por validar" description="Cuando un asesor reporte un pago, aparecerá aquí." />
          : <ul className="space-y-3">{items.map(item => <li key={item.opportunity_id}>
            <PendingCard item={item} options={options} onDone={refresh} />
          </li>)}</ul>}
  </section>;
}

function Choice({ label, options, value, onChange, disabled }: {
  label: string; options: [string, string][]; value: string; onChange: (value: string) => void; disabled?: boolean;
}) {
  return <Label className="grid gap-1">{label}
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger aria-label={label} className="min-w-48"><SelectValue placeholder="Elige…" /></SelectTrigger>
      <SelectContent>{options.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}</SelectContent>
    </Select>
  </Label>;
}

/** Prellena lo vendido: lo que ya registró Caja o el interés del ciclo si coincide con el catálogo. */
function initialItem(item: CrmEducationPendingPayment, options: CrmEducationSaleOptions, ep: boolean) {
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

function PendingCard({ item, options, onDone }: {
  item: CrmEducationPendingPayment; options: CrmEducationSaleOptions; onDone: () => void;
}) {
  const toast = useToast();
  const ep = item.category === 'ep';
  const reportedWithout = Boolean(item.reported_method);
  const usable = item.candidates.filter(hit => hit.settlement_kind !== 'negative' && hit.settlement_kind !== 'unknown' && hit.available > 0.009);
  const [choice, setChoice] = useState(usable[0]?.provider_payment_id ?? (reportedWithout ? SIN_OPERACION : ''));
  const selected = usable.find(hit => hit.provider_payment_id === choice) ?? null;
  const suggested = item.family_share?.amount ?? (selected ? Math.min(item.balance, selected.available) : item.balance);
  const [amount, setAmount] = useState(suggested > 0 ? suggested.toFixed(2) : '');
  const [sold, setSold] = useState(() => initialItem(item, options, ep));
  const [receipt, setReceipt] = useState('');
  const [paidAt, setPaidAt] = useState('');
  const [observing, setObserving] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const missing = item.missing_fields;
  const withoutTreasury = choice === SIN_OPERACION;

  function pick(id: string) {
    setChoice(id);
    const hit = usable.find(row => row.provider_payment_id === id);
    const next = hit ? Math.min(item.balance, hit.available) : item.balance;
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
      provider: selected ? selected.provider : SIN_OPERACION,
      provider_payment_id: selected?.provider_payment_id,
      amount_applied: Number(amount),
      receipt_number: receipt.trim(),
      paid_at: withoutTreasury && paidAt ? new Date(paidAt).toISOString() : undefined,
      item: ep
        ? { catalog_ref: sold.catalogRef, version: sold.version || undefined, modality: sold.modality || undefined }
        : { catalog_ref: sold.catalogRef, schedule: sold.schedule || undefined, sede: sold.sede || undefined },
    }), item.closed ? 'Pago validado.' : 'Pago validado. El ciclo quedó como Venta exitosa.');
  };

  const setSoldField = (key: keyof typeof sold) => (value: string) => setSold(current => ({ ...current, [key]: value }));

  return <Card className="gap-3 p-4" aria-label={`Pago de ${fullName(item.person)}`}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <p className="font-medium">{fullName(item.person)}{item.person.phone ? ` · ${item.person.phone}` : ''}</p>
        <p className="text-sm text-muted-foreground">
          Participante: {item.beneficiary ? fullName(item.beneficiary) : 'el mismo contacto'}
          {(item.beneficiary ?? item.person).document_id ? ` · Doc. ${(item.beneficiary ?? item.person).document_id}` : ''}
          {(item.beneficiary?.email ?? item.person.email) ? ` · ${item.beneficiary?.email ?? item.person.email}` : ''}
        </p>
        <p className="text-sm text-muted-foreground">
          {[item.interest_course, item.interest_sede].filter(Boolean).join(' · ') || 'Interés sin definir'}
          {item.advisor_email ? ` · Asesor ${item.advisor_email}` : ''} · Reportado {when(item.reported_at)}
        </p>
      </div>
      {item.closed && <Badge variant="secondary">Cuota de una venta ya ganada</Badge>}
    </div>

    <dl className="grid grid-cols-3 gap-2 text-sm">
      <div><dt className="text-xs text-muted-foreground">Acordado</dt><dd>{money(item.amount_agreed, item.currency)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Validado</dt><dd>{money(item.amount_applied, item.currency)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Saldo</dt><dd>{money(item.balance, item.currency)}</dd></div>
    </dl>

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
        && <p className="text-sm text-muted-foreground">Ese código todavía no aparece en Treasury.</p>}
      {item.candidates.map(hit => {
        const disabled = !usable.includes(hit);
        return <label key={hit.provider_payment_id}
          className={`flex items-start gap-2 rounded-md border p-2 text-sm ${disabled ? 'opacity-60' : ''}`}>
          <input type="radio" name={`op-${item.opportunity_id}`} disabled={disabled || busy}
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
        <input type="radio" name={`op-${item.opportunity_id}`} disabled={busy}
          checked={withoutTreasury} onChange={() => pick(SIN_OPERACION)} />
        Validar sin operación de Treasury
      </label>}
      {!usable.length && !reportedWithout && <p className="text-sm text-muted-foreground">
        Se reportó con código: espera a que la operación aparezca en Treasury u obsérvalo.
      </p>}
    </fieldset>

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
              schedule: current.schedule || options.cursos.find(row => `curso:${row.id}` === value)?.horario || '',
            }))} />
          <Label className="grid gap-1">Horario<Input value={sold.schedule} onChange={event => setSoldField('schedule')(event.target.value)} disabled={busy} /></Label>
          <Choice label="Sede" options={options.sedes.map(row => [row.nombre, row.nombre])} value={sold.sede} onChange={setSoldField('sede')} disabled={busy} />
        </>}
      </div>
    </fieldset>

    {observing ? <div className="flex flex-wrap items-end gap-2">
      <Label className="grid min-w-64 flex-1 gap-1">Observación para el asesor
        <Input value={note} onChange={event => setNote(event.target.value)} autoFocus />
      </Label>
      <Button type="button" variant="outline" disabled={busy} onClick={() => setObserving(false)}>Cancelar</Button>
      <Button type="button" disabled={busy || !note.trim()} onClick={() => void run(
        () => api.observeCrmEducationPayment({ opportunity_id: item.opportunity_id, note: note.trim() }),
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
  </Card>;
}
