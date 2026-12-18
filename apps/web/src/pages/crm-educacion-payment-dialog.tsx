import { Fragment, useEffect, useMemo, useState } from 'react';
import { DOCUMENT_TYPES, GENDERS, RECEIPT_TYPES, type ReceiptType } from '@mali-one/shared';
import { Check } from 'lucide-react';
import { AlertBanner } from '@/components/feedback';
import { useToast } from '@/contexts/toast-context';
import {
  api, CRM_EDUCATION_PAYMENT_METHODS, type CrmEducationFamily, type CrmEducationPaymentMethod, type CrmEducationSaleOptions, type EducacionSigeOferta,
} from '@/lib/api';
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Textarea,
} from '@/components/ui';
import { Choice, EpFields, SoldFields, initialItem, type Sold } from './crm-educacion-caja-panel';
import { StudentEditor } from './crm-educacion-payment-participant';
import { TreasuryStatusBadge } from './treasury-status';

type Detail = Awaited<ReturnType<typeof api.getCrmEducationCycleDetail>>;
type Observed = NonNullable<NonNullable<Detail['sale']>['observed_reports']>[number];
/** Un alumno del pago: su ciclo y lo que compra. */
type Share = {
  cycleId: string; participantId: string; name: string; document: string; label: string;
  purchase: Pick<Parameters<typeof api.reportCrmEducationPayment>[1], 'item' | 'lines'>;
};
type Hit = Awaited<ReturnType<typeof api.lookupCrmEducationPayment>>['hits'][number];

const STEPS = ['Alumno', 'Qué compra', 'Pago', 'Resumen'] as const;
const PROVIDERS: [string, string][] = [['all', 'Todas las fuentes'], ['niubiz', 'Niubiz'], ['paycash', 'PagoEfectivo'], ['mercadopago', 'Mercado Pago']];
const same = (a?: string | null, b?: string | null) => Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());
const fullName = (p?: { name: string | null; last_name: string | null } | null) => [p?.name, p?.last_name].filter(Boolean).join(' ') || 'Sin nombre';
const cents = (value: string) => Math.round(Number(value) * 100);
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

/** Elegir quién más entra en el pago: un ciclo abierto de la familia, o abrir el de otro alumno. */
function AddStudent({ contactId, category, used, busy, onPick, onCreate, onCancel }: {
  contactId: string; category: string; used: Share[]; busy: boolean;
  onPick: (cycleId: string) => void;
  onCreate: (body: Parameters<typeof api.additionalFamilyCycle>[1]) => void;
  onCancel: () => void;
}) {
  const toast = useToast();
  const [family, setFamily] = useState<CrmEducationFamily>();
  const [draft, setDraft] = useState<{ name: string; last_name: string; document_id: string }>();
  useEffect(() => {
    let active = true;
    api.getCrmEducationFamily(contactId).then(data => { if (active) setFamily(data); })
      .catch(() => { if (active) { setFamily({ family_id: null, members: [], cycles: [] }); toast.error('No se pudo cargar la familia.'); } });
    return () => { active = false; };
  }, [contactId]);
  if (!family) return <p role="status" className="text-sm text-muted-foreground">Cargando alumnos…</p>;
  const open = family.cycles.filter(cycle => !cycle.closed_at && family.members.some(member => member.id === cycle.contact.id));
  const available = open.filter(cycle => !cycle.payment_pending && !used.some(share => share.cycleId === cycle.id)
    && !cycle.payments.some(pay => pay.status === 'observed'));
  const others = family.members.filter(member => !open.some(cycle => cycle.participant.id === member.id));
  return <fieldset className="space-y-2" disabled={busy}>
    <legend className="text-sm font-medium">¿Qué otro alumno paga con esta operación?</legend>
    <div className="grid gap-2 sm:grid-cols-3">
      {available.map(cycle => <OptionCard key={cycle.id} active={false} disabled={busy} onClick={() => onPick(cycle.id)}>
        <span className="block font-medium">{cycle.participant.name ?? 'Sin nombre'}</span>
        <span className="block text-xs text-muted-foreground">Ciclo abierto · {cycle.interest_course || 'Curso por definir'}</span>
      </OptionCard>)}
      {others.map(member => <OptionCard key={member.id} active={false} disabled={busy}
        onClick={() => onCreate({ category, member_id: member.id })}>
        <span className="block font-medium">{fullName(member)}</span>
        <span className="block text-xs text-muted-foreground">Se abre su ciclo</span>
      </OptionCard>)}
      <OptionCard active={Boolean(draft)} disabled={busy} onClick={() => setDraft({ name: '', last_name: '', document_id: '' })}>
        <span className="block font-medium">+ Nuevo alumno</span>
        <span className="block text-xs text-muted-foreground">Se crea su ficha y su ciclo</span>
      </OptionCard>
    </div>
    {draft && <div className="flex flex-wrap items-end gap-2 rounded-lg border p-3">
      <Label className="grid gap-1">Nombres<Input value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></Label>
      <Label className="grid gap-1">Apellidos<Input value={draft.last_name} onChange={event => setDraft({ ...draft, last_name: event.target.value })} /></Label>
      <Label className="grid gap-1">N° de documento
        <Input value={draft.document_id} maxLength={12} onChange={event => setDraft({ ...draft, document_id: event.target.value })} /></Label>
      <Button type="button" disabled={busy || !draft.name.trim() || !draft.last_name.trim() || !draft.document_id.trim()}
        onClick={() => onCreate({ category, beneficiary: draft })}>Crear y seguir</Button>
    </div>}
    <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onCancel}>No agregar otro alumno</Button>
  </fieldset>;
}

/**
 * Reportar pago en cuatro pasos: alumno, qué compra, pago y resumen.
 * Un pago puede cubrir a varios alumnos: cada uno va en su ciclo; operación y comprobante se llenan una vez.
 * Cursos de Arte se eligen de las ofertas de SIGE; Extensión Profesional, de lo encendido «En CRM».
 */
export function PaymentDialog({ open, onOpenChange, opportunityId, category: mainCategory, detail: main, correction, canChooseStudent, onChanged, onReported }: {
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
  /** Alumnos ya completados y el ciclo que se está llenando (null = eligiendo a quién agregar). */
  const [saved, setSaved] = useState<Share[]>([]);
  const [activeId, setActiveId] = useState<string | null>(opportunityId);
  const [other, setOther] = useState<Detail>();
  const [created, setCreated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [options, setOptions] = useState<CrmEducationSaleOptions>();
  const [line, setLine] = useState<'ca' | 'ep' | ''>('');
  const [sold, setSold] = useState<Sold>({ catalogRef: '', version: '', modality: '', schedule: '', sede: '' });
  const [sedeId, setSedeId] = useState('');
  const [offers, setOffers] = useState<EducacionSigeOferta[]>();
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  /** Períodos marcados: se pueden elegir varios. */
  const [periodosSel, setPeriodosSel] = useState<string[]>([]);
  const [cursoId, setCursoId] = useState('');
  /** Carrito: horarios de SIGE de una misma sede pagados juntos. */
  const [cart, setCart] = useState<EducacionSigeOferta[]>([]);
  /** Importe y precio total por ciclo. */
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [prices, setPrices] = useState<Record<string, string>>({});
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

  const detail = activeId === opportunityId ? main : activeId && other?.id === activeId ? other : null;
  const category = detail && detail !== main ? detail.category : mainCategory;
  const student = detail && (detail.beneficiary ?? detail.person);
  // Al abrir: todo limpio y, si es una corrección, con lo que se reportó.
  useEffect(() => {
    if (!open) return;
    let active = true;
    setStep(0); setSaved([]); setActiveId(opportunityId); setOther(undefined); setCreated(false);
    setOffers(undefined); setPeriodosSel([]); setCursoId(''); setCart([]);
    setAmounts(correction ? { [opportunityId]: String(correction.amount) } : {}); setPrices({});
    setCode(correction?.code ?? ''); setProvider('all'); setHits([]); setSelectedCode(null);
    setWithoutMethod(correction?.method ?? ''); setProof('');
    setReceipt('boleta'); setRuc(''); setRazon(''); setNote('');
    void api.getCrmEducationSaleOptions().then(data => {
      if (!active) return;
      setOptions(data);
      const previous = correction?.item;
      const ep = mainCategory === 'ep' || Boolean(previous?.catalogRef && data.ep?.some(row => row.ref === previous.catalogRef));
      setLine(ep ? 'ep' : mainCategory === 'ca' || previous ? 'ca' : '');
      setSold(initialItem({
        interest_course: main.interest_course, interest_sede: main.interest_sede,
        item: previous ? { ...previous, catalog_ref: previous.catalogRef, label: '' } : null,
      }, data, ep));
      setSedeId(data.sedes.find(row => same(row.nombre, previous?.sede ?? main.interest_sede) || same(row.slug, main.interest_sede))?.id ?? '');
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
      setSyncedAt(data.syncedAt);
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
  const epItem = options?.ep?.find(row => row.ref === sold.catalogRef);
  const manualCa = line === 'ca' && offers !== undefined && offers.length === 0;

  const paymentTxn = selectedCode || code.trim();
  const selectedHit = withoutMethod ? undefined : hits.find(hit => hit.transactionCode === selectedCode);
  const blocked = selectedHit?.settlementKind === 'negative';
  const studentReady = Boolean(detail && !detail.missing_fields?.length);
  const buyReady = line === 'ep' ? Boolean(sold.catalogRef && sold.version && sold.modality)
    : line === 'ca' ? Boolean(cart.length || (manualCa && sold.catalogRef && sold.schedule && sold.sede)) : false;
  const soldLabel = line === 'ep'
    ? `${epItem?.ref.startsWith('programa:') ? epItem.grupos[0] : epItem?.nombre ?? '—'} · ${epItem?.linea === 'ACL' ? 'inicio' : 'versión'} ${sold.version} · ${sold.modality}`
    : cart.length ? cart.map(row => `${row.curso} · ${row.sede} · ${scheduleOf(row)}`).join('\n')
      : `${options?.cursos.find(row => `curso:${row.id}` === sold.catalogRef)?.nombre ?? '—'} · ${sold.sede} · ${sold.schedule}`;
  const current: Share | null = detail && student && studentReady && buyReady ? {
    cycleId: detail.id, participantId: student.id, name: fullName(student), label: soldLabel,
    document: `${student.document_type ? DOCUMENT_TYPES[student.document_type] : 'Doc.'} ${student.document_id}${student.gender ? ` · ${GENDERS[student.gender]}` : ''}`,
    purchase: line === 'ca' && cart.length ? { lines: cart.map(row => ({ offer_id: row.id })) } : {
      item: { catalog_ref: sold.catalogRef, ...(line === 'ep' ? { version: sold.version, modality: sold.modality }
        : { schedule: sold.schedule, sede: sold.sede }) },
    },
  } : null;
  const shares = current ? [...saved, current] : saved;
  const several = shares.length > 1;
  const total = shares.reduce((sum, share) => sum + cents(amounts[share.cycleId] ?? ''), 0) / 100;
  // Caja exige que el reparto sume lo mismo que la operación.
  const mismatch = several && selectedHit && Math.abs(Number(selectedHit.amount) - total) > 0.009;
  const payReady = shares.every(share => {
    const price = cents(prices[share.cycleId] ?? '');
    return cents(amounts[share.cycleId] ?? '') > 0 && (!price || price >= cents(amounts[share.cycleId]));
  }) && paymentTxn.length >= 4 && !blocked && !mismatch
    && (receipt === 'boleta' || (/^(10|15|17|20)\d{9}$/.test(ruc) && razon.trim().length > 0));
  // Sin nadie a medio llenar, bastan los alumnos ya agregados.
  const listed = activeId === null && saved.length > 0;
  const ready = [studentReady || listed, buyReady || listed, payReady, true];
  const canAdd = canChooseStudent && !correction && !main.closed_at
    && !main.sale?.pending_reports?.length && !main.sale?.observed_reports?.length;

  function close() {
    onOpenChange(false);
    if (created) onReported();
  }

  function addAnother() {
    if (current) setSaved([...saved, current]);
    setActiveId(null);
    setStep(0);
  }

  /** Empieza a llenar otro ciclo; la sede elegida se conserva para no repetirla. */
  async function fill(id: string) {
    const next = id === opportunityId ? main : await api.getCrmEducationCycleDetail(id);
    const ep = next.category === 'ep';
    setOther(next);
    setActiveId(id);
    setCart([]); setCursoId('');
    setLine(ep ? 'ep' : next.category === 'ca' ? 'ca' : '');
    if (options) setSold(initialItem({ interest_course: next.interest_course, interest_sede: next.interest_sede, item: null }, options, ep));
    const wanted = options?.sedes.find(row => same(row.nombre, next.interest_sede) || same(row.slug, next.interest_sede))?.id;
    if (wanted) setSedeId(wanted);
    setStep(0);
  }

  async function attempt(action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo agregar al alumno.');
    } finally {
      setBusy(false);
    }
  }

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
      const priceOf = (share: Share) => Number(prices[share.cycleId]) > 0 ? Number(prices[share.cycleId]) : undefined;
      const common = {
        ...(withoutMethod ? { without_treasury_method: withoutMethod } : {}),
        proof_image: proof ? proof.slice(proof.indexOf(',') + 1) : undefined,
        receipt_type: receipt,
        ...(receipt === 'factura' ? { invoice_ruc: ruc, invoice_name: razon.trim() } : {}),
        caja_note: note.trim() || undefined,
      };
      if (several) await api.reportFamilyPayment(main.person.id, {
        ...common, code: paymentTxn, total,
        shares: shares.map(share => ({
          cycleId: share.cycleId, participantId: share.participantId, amount: Number(amounts[share.cycleId]),
          price_total: priceOf(share), ...share.purchase,
        })),
      });
      else await api.reportCrmEducationPayment(shares[0].cycleId, {
        ...common, ...shares[0].purchase, correctedFromId: correction?.id, participantId: shares[0].participantId,
        amount_agreed: Number(amounts[shares[0].cycleId]), price_total: priceOf(shares[0]), transaction_code: paymentTxn,
      });
      toast.success(several ? `Pago de ${shares.length} alumnos reportado. Caja lo validará.` : 'Pago reportado. Caja lo validará.');
      onOpenChange(false);
      onReported();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo reportar el pago.');
    } finally {
      setBusy(false);
    }
  }

  return <Dialog open={open} onOpenChange={next => { if (!next) close(); }}>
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

      {step < 2 && saved.length > 0 && <div className="space-y-1 rounded-lg border p-3 text-sm">
        <p className="font-medium">Alumnos en este pago</p>
        <ul className="space-y-1">
          {saved.map(share => <li key={share.cycleId} className="flex items-start justify-between gap-2">
            <span className="whitespace-pre-line"><span className="font-medium">{share.name}</span>{'\n'}{share.label}</span>
            <Button type="button" size="sm" variant="ghost" aria-label={`Quitar a ${share.name}`} disabled={busy}
              onClick={() => setSaved(rows => rows.filter(row => row.cycleId !== share.cycleId))}>Quitar</Button>
          </li>)}
        </ul>
      </div>}
      {step === 0 && activeId === null && <AddStudent contactId={main.person.id} category={mainCategory} used={saved} busy={busy}
        onPick={id => void attempt(() => fill(id))}
        onCreate={body => void attempt(async () => {
          const { opportunity } = await api.additionalFamilyCycle(main.person.id, body);
          setCreated(true);
          await fill(opportunity.id);
        })}
        onCancel={() => { if (saved.length) setStep(2); else void attempt(() => fill(opportunityId)); }} />}
      {step === 0 && detail && <div className="space-y-3">
        <StudentEditor key={detail.id} detail={detail} disabled={busy} canChoose={canChooseStudent}
          onChanged={detail === main ? onChanged : () => void attempt(async () => setOther(await api.getCrmEducationCycleDetail(detail.id)))} />
        {canAdd && !saved.length && studentReady && <p className="text-sm text-muted-foreground">
          ¿El mismo pago incluye a otro alumno? Elige primero qué compra este y luego agrega al siguiente.
        </p>}
        {saved.length > 0 && <Button type="button" variant="ghost" size="sm" disabled={busy}
          onClick={() => { setActiveId(null); setStep(2); }}>No agregar a {fullName(student)}</Button>}
        {!studentReady && <p className="text-sm text-muted-foreground">
          Guarda los datos obligatorios del alumno (tipo de documento, documento, nombres, apellidos, celular, correo y género) para seguir.
        </p>}
      </div>}

      {step === 1 && detail && <div className="space-y-3">
        {several || saved.length > 0 ? <p className="text-sm font-medium">Qué compra {fullName(student)}</p> : null}
        {category !== 'ca' && category !== 'ep' && <div className="flex flex-wrap gap-2" role="group" aria-label="Línea">
          <OptionCard active={line === 'ca'} onClick={() => setLine('ca')}>Cursos de Arte</OptionCard>
          <OptionCard active={line === 'ep'} onClick={() => setLine('ep')}>Extensión Profesional</OptionCard>
        </div>}
        {line === 'ep' && options && <div className="flex flex-wrap items-end gap-2">
          <EpFields {...{ options, sold, setSold, busy }} onlyCrm />
        </div>}
        {line === 'ca' && options && <>
          <Choice label="Sede" options={options.sedes.map(row => [row.id, row.nombre])} value={sedeId} onChange={setSedeId} disabled={busy} />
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
          {cursos.length > 0 && <Choice label="Curso" options={cursos} value={cursoId} onChange={setCursoId} disabled={busy} />}
          {sedeId && offers === undefined && <p role="status" className="text-sm text-muted-foreground">Cargando horarios…</p>}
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
            {syncedAt && <p className="text-xs text-muted-foreground">
              Vacantes según SIGE al {new Date(syncedAt).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Lima' })}</p>}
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
            <AlertBanner variant="info">No hay horarios vigentes para esta sede en la copia de SIGE. Escribe el curso y el horario.</AlertBanner>
            <SoldFields ep={false} options={options} sold={sold} setSold={setSold} busy={busy} />
          </>}
        </>}
      </div>}
      {step === 1 && canAdd && shares.length > 0 && (current || activeId === null) && <Button type="button" variant="outline" disabled={busy}
        onClick={addAnother}>+ Agregar otro alumno a este pago</Button>}

      {step === 2 && <div className="space-y-3">
        {shares.map(share => <fieldset key={share.cycleId} className={several ? 'rounded-lg border p-3' : undefined}>
          {several && <legend className="px-1 text-sm font-medium">{share.name}</legend>}
          <div className="flex flex-wrap items-end gap-2">
            <Label className="grid gap-1">{several ? 'Importe de este alumno' : 'Importe de este pago'}
              <Input type="number" min="0.01" step="0.01" value={amounts[share.cycleId] ?? ''}
                onChange={event => setAmounts({ ...amounts, [share.cycleId]: event.target.value })} />
            </Label>
            <Label className="grid gap-1">Precio total (si paga en partes)
              <Input type="number" min={amounts[share.cycleId] || '0.01'} step="0.01" value={prices[share.cycleId] ?? ''}
                onChange={event => setPrices({ ...prices, [share.cycleId]: event.target.value })} />
            </Label>
          </div>
        </fieldset>)}
        {several && <p className="text-sm font-medium" aria-live="polite">Total del pago: {money(total)}</p>}
        {mismatch && <AlertBanner variant="error">
          La operación es de {money(Number(selectedHit!.amount))} y el reparto suma {money(total)}. Deben ser iguales para que Caja lo valide.
        </AlertBanner>}
        <div className="flex flex-wrap items-end gap-2">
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
        {shares.map((share, index) => <Fragment key={share.cycleId}>
          <dt className="text-muted-foreground">{several ? `Alumno ${index + 1}` : 'Alumno'}</dt>
          <dd>{share.name} · {share.document}</dd>
          <dt className="text-muted-foreground">{(share.purchase.lines?.length ?? 0) > 1 ? `Qué compra (${share.purchase.lines!.length} cursos)` : 'Qué compra'}</dt>
          <dd className="whitespace-pre-line">{share.label}</dd>
          <dt className="text-muted-foreground">Importe</dt>
          <dd>{money(Number(amounts[share.cycleId]))}{Number(prices[share.cycleId]) > 0 ? ` de ${money(Number(prices[share.cycleId]))}` : ''}</dd>
        </Fragment>)}
        {several && <><dt className="text-muted-foreground">Total</dt><dd className="font-medium">{money(total)}</dd></>}
        <dt className="text-muted-foreground">Operación</dt>
        <dd>{paymentTxn}{withoutMethod ? ` · ${CRM_EDUCATION_PAYMENT_METHODS.find(([id]) => id === withoutMethod)?.[1]} (no está en Tesorería)` : ''}</dd>
        <dt className="text-muted-foreground">Comprobante</dt>
        <dd>{RECEIPT_TYPES[receipt]}{receipt === 'factura' ? ` · RUC ${ruc} · ${razon}` : ''}</dd>
        {note.trim() && <><dt className="text-muted-foreground">Para Caja</dt><dd className="whitespace-pre-wrap">{note.trim()}</dd></>}
        {proof && <><dt className="text-muted-foreground">Imagen</dt><dd>Adjunta</dd></>}
      </dl>}

      <DialogFooter>
        {step > 0 && <Button type="button" variant="outline" disabled={busy} onClick={() => setStep(step - 1)}>Atrás</Button>}
        {step < 3 ? <Button type="button" disabled={busy || !ready[step]} onClick={() => setStep(activeId === null && step === 0 ? 2 : step + 1)}>Siguiente</Button>
          : <Button type="button" disabled={busy || !ready.every(Boolean)} onClick={() => void submit()}>
            {busy ? 'Enviando…' : correction ? 'Reenviar a Caja' : 'Enviar a Caja'}
          </Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
