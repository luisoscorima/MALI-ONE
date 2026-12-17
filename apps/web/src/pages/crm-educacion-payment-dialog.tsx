import { useEffect, useMemo, useState } from 'react';
import { DOCUMENT_TYPES, GENDERS, RECEIPT_TYPES, type ReceiptType } from '@mali-one/shared';
import { Check } from 'lucide-react';
import { AlertBanner } from '@/components/feedback';
import { useToast } from '@/contexts/toast-context';
import {
  api, CRM_EDUCATION_PAYMENT_METHODS, type CrmEducationPaymentMethod, type CrmEducationSaleOptions, type EducacionSigeOferta,
} from '@/lib/api';
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Textarea,
} from '@/components/ui';
import { Choice, MODALITIES, SoldFields, initialItem, type Sold } from './crm-educacion-caja-panel';
import { SaleDataForm } from './crm-educacion-sale-data-form';
import { PaymentParticipantPicker } from './crm-educacion-payment-participant';
import { TreasuryStatusBadge } from './treasury-status';

type Detail = Awaited<ReturnType<typeof api.getCrmEducationCycleDetail>>;
type Observed = NonNullable<NonNullable<Detail['sale']>['observed_reports']>[number];
type Hit = Awaited<ReturnType<typeof api.lookupCrmEducationPayment>>['hits'][number];

const STEPS = ['Alumno', 'Qué compra', 'Pago', 'Resumen'] as const;
const PROVIDERS: [string, string][] = [['all', 'Todas las fuentes'], ['niubiz', 'Niubiz'], ['paycash', 'PagoEfectivo'], ['mercadopago', 'Mercado Pago']];
const same = (a?: string | null, b?: string | null) => Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());
const fullName = (p?: { name: string | null; last_name: string | null } | null) => [p?.name, p?.last_name].filter(Boolean).join(' ') || 'Sin nombre';
const money = (value: number) => `S/ ${value.toFixed(2)}`;
const scheduleOf = (row: EducacionSigeOferta) => [row.edad, row.horario, row.periodo].filter(Boolean).join(' · ');

/** Botón de opción (sin radio): una tarjeta que se marca al elegirla. */
function OptionCard({ active, disabled, onClick, children }: {
  active: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode;
}) {
  return <button type="button" aria-pressed={active} disabled={disabled} onClick={onClick}
    className={`rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
      disabled ? 'cursor-not-allowed opacity-50' : active ? 'border-primary bg-primary/10' : 'hover:bg-muted/50'}`}>
    {children}
  </button>;
}

/**
 * Reportar pago en cuatro pasos: alumno, qué compra, pago y resumen.
 * Cursos de Arte se eligen de las ofertas de SIGE; Extensión Profesional, de lo encendido «En CRM».
 */
export function PaymentDialog({ open, onOpenChange, opportunityId, category, detail, correction, canChooseStudent, onChanged, onReported }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  opportunityId: string;
  category: string;
  detail: Detail;
  /** Pago observado por Caja que se corrige y reenvía. */
  correction?: Observed;
  canChooseStudent: boolean;
  /** Recargar la ficha (cambió el alumno o sus datos). */
  onChanged: () => void;
  onReported: () => void;
}) {
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [options, setOptions] = useState<CrmEducationSaleOptions>();
  const [line, setLine] = useState<'ca' | 'ep' | ''>('');
  const [sold, setSold] = useState<Sold>({ catalogRef: '', version: '', modality: '', schedule: '', sede: '' });
  const [sedeId, setSedeId] = useState('');
  const [offers, setOffers] = useState<EducacionSigeOferta[]>();
  /** Períodos marcados: se pueden elegir varios. */
  const [periodosSel, setPeriodosSel] = useState<string[]>([]);
  const [cursoId, setCursoId] = useState('');
  /** Carrito: horarios de SIGE de una misma sede pagados juntos. */
  const [cart, setCart] = useState<EducacionSigeOferta[]>([]);
  const [amount, setAmount] = useState('');
  const [priceTotal, setPriceTotal] = useState('');
  const [code, setCode] = useState('');
  const [provider, setProvider] = useState('all');
  const [hits, setHits] = useState<Hit[]>([]);
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [withoutMethod, setWithoutMethod] = useState<CrmEducationPaymentMethod | ''>('');
  const [proof, setProof] = useState('');
  const [receipt, setReceipt] = useState<ReceiptType>('boleta');
  const [ruc, setRuc] = useState('');
  const [razon, setRazon] = useState('');
  const [note, setNote] = useState('');
  const [creatingStudent, setCreatingStudent] = useState(false);

  const student = detail.beneficiary ?? detail.person;
  // Al abrir: todo limpio y, si es una corrección, con lo que se reportó.
  useEffect(() => {
    if (!open) return;
    let active = true;
    setStep(0);
    setOffers(undefined); setPeriodosSel([]); setCursoId(''); setCart([]);
    setAmount(correction ? String(correction.amount) : ''); setPriceTotal('');
    setCode(correction?.code ?? ''); setProvider('all'); setHits([]); setSelectedCode(null);
    setWithoutMethod(correction?.method ?? ''); setProof('');
    setReceipt('boleta'); setRuc(''); setRazon(''); setNote('');
    void api.getCrmEducationSaleOptions().then(data => {
      if (!active) return;
      setOptions(data);
      const previous = correction?.item;
      const ep = category === 'ep' || Boolean(previous?.catalogRef && data.ep?.some(row => row.ref === previous.catalogRef));
      setLine(ep ? 'ep' : category === 'ca' || previous ? 'ca' : '');
      setSold(initialItem({
        interest_course: detail.interest_course, interest_sede: detail.interest_sede,
        item: previous ? { ...previous, catalog_ref: previous.catalogRef, label: '' } : null,
      }, data, ep));
      setSedeId(data.sedes.find(row => same(row.nombre, previous?.sede ?? detail.interest_sede) || same(row.slug, detail.interest_sede))?.id ?? '');
    }).catch(() => toast.error('No se pudo cargar el catálogo.'));
    return () => { active = false; };
  }, [open, correction?.id]);

  useEffect(() => {
    if (!open || line !== 'ca' || !sedeId) return;
    let active = true;
    setOffers(undefined); setPeriodosSel([]); setCursoId(''); setCart([]);
    void api.getCrmEducationSaleOffers(sedeId).then(data => {
      if (!active) return;
      const rows = data.items.filter(row => row.cursoId);
      setOffers(rows);
      // Corrección: el carrito vuelve con lo reportado (mismo curso y horario).
      const reported = correction?.items ?? [];
      const prefilled = rows.filter(row => row.libres > 0 && reported.some(item =>
        item.catalogRef === `curso:${row.cursoId}` && item.schedule === scheduleOf(row)));
      setCart(prefilled);
      const first = data.items[0]?.periodo;
      setPeriodosSel([...new Set([...prefilled.map(row => row.periodo), ...(prefilled.length || !first ? [] : [first])])]);
    }).catch(() => { if (active) setOffers([]); });
    return () => { active = false; };
  }, [open, line, sedeId]);

  const periodos = useMemo(() => [...new Set((offers ?? []).map(row => row.periodo))], [offers]);
  const cursos = useMemo(() => {
    const seen = new Map<string, string>();
    for (const row of offers ?? []) if (periodosSel.includes(row.periodo) && row.cursoId) seen.set(row.cursoId, row.curso);
    return [...seen].sort((a, b) => a[1].localeCompare(b[1]));
  }, [offers, periodosSel]);
  const horarios = (offers ?? []).filter(row => periodosSel.includes(row.periodo) && row.cursoId === cursoId);
  const epOptions = (options?.ep ?? []).filter(row => row.crm || row.ref === sold.catalogRef);
  const manualCa = line === 'ca' && offers !== undefined && offers.length === 0;

  const paymentTxn = selectedCode || code.trim();
  const blocked = !withoutMethod && hits.find(hit => hit.transactionCode === selectedCode)?.settlementKind === 'negative';
  const studentReady = !detail.missing_fields?.length && Boolean(student.document_type && student.gender);
  const buyReady = line === 'ep' ? Boolean(sold.catalogRef && sold.version && sold.modality)
    : line === 'ca' ? Boolean(cart.length || (manualCa && sold.catalogRef && sold.schedule && sold.sede)) : false;
  const payReady = Number(amount) > 0 && paymentTxn.length >= 4 && !blocked
    && (receipt === 'boleta' || (/^(10|15|17|20)\d{9}$/.test(ruc) && razon.trim().length > 0));
  const ready = [studentReady, buyReady, payReady, true];
  const soldLabel = line === 'ep'
    ? `${epOptions.find(row => row.ref === sold.catalogRef)?.nombre ?? '—'} · versión ${sold.version} · ${sold.modality}`
    : cart.length ? cart.map(row => `${row.curso} · ${row.sede} · ${scheduleOf(row)}`).join('\n')
      : `${options?.cursos.find(row => `curso:${row.id}` === sold.catalogRef)?.nombre ?? '—'} · ${sold.sede} · ${sold.schedule}`;

  async function lookup() {
    setBusy(true);
    setSelectedCode(null);
    try {
      const data = await api.lookupCrmEducationPayment(code.trim(), provider);
      setHits(data.hits);
      if (!data.hits.length) toast.error('Sin coincidencias. Si no aparece, marca «No la encuentro».');
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Error al buscar');
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    setBusy(true);
    try {
      await api.reportCrmEducationPayment(opportunityId, {
        correctedFromId: correction?.id,
        participantId: student.id,
        ...(line === 'ca' && cart.length ? { lines: cart.map(row => ({ offer_id: row.id })) } : {
          item: { catalog_ref: sold.catalogRef, ...(line === 'ep' ? { version: sold.version, modality: sold.modality }
            : { schedule: sold.schedule, sede: sold.sede }) },
        }),
        amount_agreed: Number(amount),
        price_total: Number(priceTotal) > 0 ? Number(priceTotal) : undefined,
        transaction_code: paymentTxn,
        ...(withoutMethod ? { without_treasury_method: withoutMethod } : {}),
        proof_image: proof ? proof.slice(proof.indexOf(',') + 1) : undefined,
        receipt_type: receipt,
        ...(receipt === 'factura' ? { invoice_ruc: ruc, invoice_name: razon.trim() } : {}),
        caja_note: note.trim() || undefined,
      });
      toast.success('Pago reportado. Caja lo validará.');
      onOpenChange(false);
      onReported();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo reportar el pago.');
    } finally {
      setBusy(false);
    }
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle>{correction ? 'Corregir pago observado' : 'Reportar pago'}</DialogTitle>
        <DialogDescription>Caja valida el pago y emite una boleta o factura por cada pago.</DialogDescription>
      </DialogHeader>
      <ol className="grid grid-cols-4 gap-2" aria-label="Pasos">
        {STEPS.map((label, index) => {
          const reachable = index <= step || ready.slice(0, index).every(Boolean);
          return <li key={label}>
            <button type="button" disabled={!reachable || busy} onClick={() => setStep(index)}
              aria-current={index === step ? 'step' : undefined}
              className={`flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-xs ${
                index === step ? 'border-primary bg-primary/10 font-medium' : 'text-muted-foreground'}`}>
              <span className={`grid size-5 shrink-0 place-items-center rounded-full text-[11px] ${
                index < step && ready[index] ? 'bg-primary text-primary-foreground' : 'border'}`}>
                {index < step && ready[index] ? <Check className="size-3" aria-hidden="true" /> : index + 1}
              </span>
              {label}
            </button>
          </li>;
        })}
      </ol>
      {correction?.note && <AlertBanner variant="info">Caja observó: {correction.note}</AlertBanner>}

      {step === 0 && <div className="space-y-3">
        <PaymentParticipantPicker opportunityId={opportunityId} contactId={detail.person.id}
          participantId={detail.beneficiary?.id ?? null} disabled={busy || !canChooseStudent} onChanged={onChanged}
          onCreatingChange={setCreatingStudent} />
        {!creatingStudent && <SaleDataForm key={JSON.stringify(student)} participant={student} isContact={!detail.beneficiary}
          missing={detail.missing_fields ?? []} disabled={busy} onSaved={onChanged} />}
        {!studentReady && <p className="text-sm text-muted-foreground">
          Guarda los datos obligatorios del alumno (tipo de documento, documento, nombres, apellidos, celular, correo y género) para seguir.
        </p>}
      </div>}

      {step === 1 && <div className="space-y-3">
        {category !== 'ca' && category !== 'ep' && <div className="flex flex-wrap gap-2" role="group" aria-label="Línea">
          <OptionCard active={line === 'ca'} onClick={() => setLine('ca')}>Cursos de Arte</OptionCard>
          <OptionCard active={line === 'ep'} onClick={() => setLine('ep')}>Extensión Profesional</OptionCard>
        </div>}
        {line === 'ep' && options && <div className="flex flex-wrap items-end gap-2">
          <Choice label="Programa o curso" options={epOptions.map(row => [row.ref, row.nombre])} value={sold.catalogRef}
            onChange={value => setSold(current => ({ ...current, catalogRef: value }))} disabled={busy} />
          <Label className="grid gap-1">Versión
            <Input value={sold.version} onChange={event => setSold(current => ({ ...current, version: event.target.value }))} disabled={busy} />
          </Label>
          <Choice label="Modalidad" options={MODALITIES} value={sold.modality}
            onChange={value => setSold(current => ({ ...current, modality: value }))} disabled={busy} />
        </div>}
        {line === 'ca' && options && <>
          <div className="flex flex-wrap items-end gap-2">
            <Choice label="Sede" options={options.sedes.map(row => [row.id, row.nombre])} value={sedeId} onChange={setSedeId} disabled={busy} />
            {cursos.length > 0 && <Choice label="Curso" options={cursos} value={cursoId}
              onChange={setCursoId} disabled={busy} />}
          </div>
          {periodos.length > 0 && <fieldset className="space-y-1">
            <legend className="text-sm font-medium">Períodos (puedes marcar varios)</legend>
            <div className="flex flex-wrap gap-3">
              {periodos.map(item => <label key={item} className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4" checked={periodosSel.includes(item)} disabled={busy}
                  onChange={event => setPeriodosSel(current => event.target.checked
                    ? [...current, item] : current.filter(value => value !== item))} />
                {item}
              </label>)}
            </div>
          </fieldset>}
          {sedeId && offers === undefined && <p role="status" className="text-sm text-muted-foreground">Cargando horarios de SIGE…</p>}
          {cursoId && <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Horario (puedes elegir varios)</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {horarios.map(row => <OptionCard key={row.id} active={cart.some(item => item.id === row.id)} disabled={row.libres <= 0 || busy}
                onClick={() => setCart(current => current.some(item => item.id === row.id)
                  ? current.filter(item => item.id !== row.id) : [...current, row])}>
                <span className="block font-medium">{row.edad ?? 'Todas las edades'}{periodosSel.length > 1 ? ` · ${row.periodo}` : ''}</span>
                <span className="block">{row.horario}</span>
                <span className="block text-xs text-muted-foreground">
                  Del {row.fechaInicio} al {row.fechaFin} · {row.libres > 0 ? `${row.libres} vacantes` : 'Llena'}
                </span>
              </OptionCard>)}
            </div>
          </fieldset>}
          {cart.length > 0 && <div className="space-y-1 rounded-lg border p-3 text-sm">
            <p className="font-medium">En este pago ({cart.length})</p>
            <ul className="space-y-1">
              {cart.map(row => <li key={row.id} className="flex items-center justify-between gap-2">
                <span>{row.curso} · {scheduleOf(row)}</span>
                <Button type="button" size="sm" variant="ghost" aria-label={`Quitar ${row.curso}`} disabled={busy}
                  onClick={() => setCart(current => current.filter(item => item.id !== row.id))}>Quitar</Button>
              </li>)}
            </ul>
            <p className="text-xs text-muted-foreground">Elige otro curso o período para agregarlo. Un pago es de una sola sede.</p>
          </div>}
          {manualCa && <>
            <AlertBanner variant="info">SIGE no tiene horarios vigentes para esta sede. Escribe el curso y el horario.</AlertBanner>
            <SoldFields ep={false} options={options} sold={sold} setSold={setSold} busy={busy} />
          </>}
        </>}
      </div>}

      {step === 2 && <div className="space-y-3">
        <div className="flex flex-wrap items-end gap-2">
          <Label className="grid gap-1">Importe de este pago
            <Input type="number" min="0.01" step="0.01" value={amount} onChange={event => setAmount(event.target.value)} />
          </Label>
          <Label className="grid gap-1">Precio total (si paga en partes)
            <Input type="number" min={amount || '0.01'} step="0.01" value={priceTotal} onChange={event => setPriceTotal(event.target.value)} />
          </Label>
          <Choice label="Comprobante de Caja" options={Object.entries(RECEIPT_TYPES)} value={receipt}
            onChange={value => setReceipt(value as ReceiptType)} disabled={busy} />
        </div>
        {receipt === 'factura' && <div className="flex flex-wrap items-end gap-2">
          <Label className="grid gap-1">RUC
            <Input inputMode="numeric" maxLength={11} value={ruc} onChange={event => setRuc(event.target.value.replace(/\D/g, ''))} />
          </Label>
          <Label className="grid min-w-64 flex-1 gap-1">Razón social
            <Input value={razon} onChange={event => setRazon(event.target.value)} maxLength={200} />
          </Label>
        </div>}
        <fieldset className="space-y-2 rounded-lg border p-3">
          <legend className="px-1 text-sm font-medium">Operación</legend>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Operación en Tesorería">
            <OptionCard active={!withoutMethod} onClick={() => { setWithoutMethod(''); setHits([]); setSelectedCode(null); }}>
              Buscar en Tesorería
            </OptionCard>
            <OptionCard active={Boolean(withoutMethod)} onClick={() => { setWithoutMethod('efectivo'); setHits([]); setSelectedCode(null); }}>
              No la encuentro
            </OptionCard>
          </div>
          {withoutMethod ? <div className="flex flex-wrap items-end gap-2">
            <Choice label="Medio de pago" options={CRM_EDUCATION_PAYMENT_METHODS} value={withoutMethod}
              onChange={value => setWithoutMethod(value as CrmEducationPaymentMethod)} disabled={busy} />
            <Label className="grid gap-1">N° de operación
              <Input value={code} onChange={event => setCode(event.target.value)} />
            </Label>
          </div> : <>
            <div className="flex flex-wrap items-end gap-2">
              <Choice label="Fuente" options={PROVIDERS} value={provider} onChange={setProvider} disabled={busy} />
              <Label className="grid min-w-48 flex-1 gap-1">Código, pedido o CIP
                <Input value={code} placeholder="Al menos 4 caracteres"
                  onChange={event => { setCode(event.target.value); setSelectedCode(null); }}
                  onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void lookup(); } }} />
              </Label>
              <Button type="button" variant="outline" disabled={busy || code.trim().length < 4} onClick={() => void lookup()}>Buscar</Button>
            </div>
            {hits.length > 0 && <div className="max-h-48 space-y-2 overflow-y-auto">
              {hits.map(hit => <OptionCard key={`${hit.provider}-${hit.transactionCode}`} active={selectedCode === hit.transactionCode}
                disabled={hit.settlementKind === 'negative'}
                onClick={() => { setSelectedCode(hit.transactionCode); setCode(hit.transactionCode); }}>
                <span className="flex flex-wrap items-center gap-2 font-medium">{hit.provider} · {hit.transactionCode}
                  <TreasuryStatusBadge status={hit.status} /></span>
                <span className="block text-muted-foreground">
                  {hit.amount} {hit.currency}{hit.customerName ? ` · ${hit.customerName}` : ''}
                </span>
              </OptionCard>)}
            </div>}
          </>}
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <Label className="grid gap-1">Imagen del pago (opcional)
            <Input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={event => {
              const file = event.target.files?.[0];
              if (!file) return setProof('');
              if (file.size > 8 * 1024 * 1024) {
                event.target.value = '';
                toast.error('La imagen supera 8 MB.');
                return setProof('');
              }
              const reader = new FileReader();
              reader.onload = () => setProof(String(reader.result));
              reader.readAsDataURL(file);
            }} />
          </Label>
          <Label className="grid gap-1">Anotaciones para Caja
            <Textarea value={note} maxLength={500} rows={3} onChange={event => setNote(event.target.value)} />
          </Label>
        </div>
        {proof && <img src={proof} alt="Imagen del pago adjunta" className="max-h-48 rounded-md border object-contain" />}
      </div>}

      {step === 3 && <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
        <dt className="text-muted-foreground">Alumno</dt>
        <dd>{fullName(student)} · {student.document_type ? DOCUMENT_TYPES[student.document_type] : 'Doc.'} {student.document_id}
          {student.gender ? ` · ${GENDERS[student.gender]}` : ''}</dd>
        <dt className="text-muted-foreground">{cart.length > 1 ? `Qué compra (${cart.length} cursos)` : 'Qué compra'}</dt>
        <dd className="whitespace-pre-line">{soldLabel}</dd>
        <dt className="text-muted-foreground">Importe</dt>
        <dd>{money(Number(amount))}{Number(priceTotal) > 0 ? ` de ${money(Number(priceTotal))}` : ''}</dd>
        <dt className="text-muted-foreground">Operación</dt>
        <dd>{paymentTxn}{withoutMethod ? ` · ${CRM_EDUCATION_PAYMENT_METHODS.find(([id]) => id === withoutMethod)?.[1]} (no está en Tesorería)` : ''}</dd>
        <dt className="text-muted-foreground">Comprobante</dt>
        <dd>{RECEIPT_TYPES[receipt]}{receipt === 'factura' ? ` · RUC ${ruc} · ${razon}` : ''}</dd>
        {note.trim() && <><dt className="text-muted-foreground">Para Caja</dt><dd className="whitespace-pre-wrap">{note.trim()}</dd></>}
        {proof && <><dt className="text-muted-foreground">Imagen</dt><dd>Adjunta</dd></>}
      </dl>}

      <DialogFooter>
        {step > 0 && <Button type="button" variant="outline" disabled={busy} onClick={() => setStep(step - 1)}>Atrás</Button>}
        {step < 3 ? <Button type="button" disabled={busy || !ready[step]} onClick={() => setStep(step + 1)}>Siguiente</Button>
          : <Button type="button" disabled={busy || !ready.every(Boolean)} onClick={() => void submit()}>
            {busy ? 'Enviando…' : correction ? 'Reenviar a Caja' : 'Enviar a Caja'}
          </Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
