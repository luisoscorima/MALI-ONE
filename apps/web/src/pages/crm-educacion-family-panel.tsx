import { type ReactNode, useEffect, useState } from 'react';
import { Plus, UserRoundPlus, UsersRound } from 'lucide-react';
import { AlertBanner } from '@/components/feedback';
import { useToast } from '@/contexts/toast-context';
import { api, type CrmEducationFamily, type CrmEducationFamilyMember } from '@/lib/api';
import { Badge, Button, Input, Label } from '@/components/ui';

const NEW = '__nuevo__';
const fullName = (row: { name: string | null; last_name?: string | null } | null | undefined) =>
  [row?.name, row?.last_name].filter(Boolean).join(' ') || 'Sin nombre';
const day = (iso: string) => new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeZone: 'America/Lima' }).format(new Date(iso));
const money = (amount: number) => new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' }).format(amount);

const PAY_STATUS: Record<string, string> = { pending: 'En Caja', observed: 'Observado por Caja', confirmed: 'Validado' };

/**
 * Familia del contacto: quién participa en este ciclo, quiénes son de la familia (aunque escriban desde
 * otros números) y el historial de cada participante con quién lo matriculó, pagos y comprobantes.
 */
export function FamilyPanel({ opportunityId, contactId, participantId, canEdit, stageLabel, onChanged }: {
  opportunityId: string;
  contactId: string;
  /** null = el participante es el mismo contacto. */
  participantId: string | null;
  canEdit: boolean;
  stageLabel: (slug: string) => string;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [family, setFamily] = useState<CrmEducationFamily>();
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState(participantId ?? contactId);
  const [draft, setDraft] = useState({ name: '', last_name: '', document_id: '' });
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<CrmEducationFamilyMember[]>();
  const [extra, setExtra] = useState(false);
  const [course, setCourse] = useState('');
  const [sede, setSede] = useState('');
  const [paying, setPaying] = useState(false);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [code, setCode] = useState('');
  const [total, setTotal] = useState('');
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    api.getCrmEducationFamily(contactId)
      .then(data => { if (!cancelled) setFamily(data); })
      .catch(cause => { if (!cancelled) setError(cause instanceof Error ? cause.message : 'No se pudo cargar la familia.'); });
    return () => { cancelled = true; };
  }, [contactId, reload]);
  useEffect(() => setChoice(participantId ?? contactId), [participantId, contactId]);

  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    try {
      await action();
      toast.success(message);
      setReload(value => value + 1);
      onChanged();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo guardar');
    } finally {
      setBusy(false);
    }
  }

  async function search() {
    try {
      setFound(await api.searchCrmEducationPersons(query.trim()));
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo buscar');
    }
  }

  if (error) return <AlertBanner variant="error">{error}</AlertBanner>;
  if (!family) return <p role="status" className="text-sm text-muted-foreground">Cargando familia…</p>;

  const members = family.members;
  const memberIds = new Set(members.map(member => member.id));
  const contact = members.find(member => member.id === contactId);
  const others = members.filter(member => member.id !== contactId);
  const current = participantId ?? contactId;
  // Sin familia: la persona pregunta para sí misma (o aún no trajo a nadie). La ficha se queda simple.
  const solo = members.length === 1;
  const titular = members.find(member => member.titular) ?? members[0];
  const contacts = [titular, ...members.filter(member => member.is_contact && member.id !== titular.id)];
  const participants = members.filter(member => !member.is_contact && member.id !== titular.id);
  const memberRow = (member: CrmEducationFamily['members'][number], extra?: ReactNode) =>
    <li key={member.id} className="flex flex-wrap items-start justify-between gap-2 rounded-md border p-2 text-sm">
      <span className="space-y-1">
        <span className="flex flex-wrap items-center gap-2">
          {fullName(member)}
          {member.titular && <Badge>Titular</Badge>}
          {member.id === contactId && <Badge variant="secondary">Contacto de este ciclo</Badge>}
        </span>
        <span className="block text-muted-foreground">
          {[member.phone, ...member.other_phones.map(phone => `${phone} (otro número)`),
            member.document_id ? `Doc. ${member.document_id}` : null, member.email].filter(Boolean).join(' · ') || 'Sin datos de contacto'}
        </span>
        {extra}
      </span>
      <select className="rounded-md border bg-background p-2 text-sm" aria-label={'Parentesco de ' + fullName(member)}
        value={member.family_role ?? ''} disabled={!canEdit || busy}
        onChange={event => {
          const role = event.target.value;
          void run(() => api.saveFamilyRole(contactId, member.id, role), 'Parentesco actualizado.');
        }}>
        <option value="">Sin parentesco indicado</option>
        {['Madre', 'Padre', 'Hijo', 'Hija', 'Apoderado', 'Otro'].map(role => <option key={role}>{role}</option>)}
      </select>
      <Button type="button" size="sm" variant="ghost" disabled={busy}
        onClick={() => void run(() => api.leaveCrmEducationFamily(member.id), `${fullName(member)} ya no está en esta familia.`)}>Quitar</Button>
    </li>;
  const joinForm = <div className="space-y-2">
    <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); void search(); }}>
      <Label className="grid min-w-64 flex-1 gap-1">Unir a alguien (teléfono, DNI o nombre)
        <Input value={query} onChange={event => setQuery(event.target.value)} placeholder="+51 987 654 321, 45678912 o Ana Pérez" />
      </Label>
      <Button type="submit" variant="outline" disabled={query.trim().length < 3}>Buscar</Button>
    </form>
    {found && (found.length ? <ul className="space-y-1">
      {found.map(person => <li key={person.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm">
        <span>{fullName(person)}<span className="block text-muted-foreground">
          {[person.phone, person.document_id ? `Doc. ${person.document_id}` : null].filter(Boolean).join(' · ')}
        </span></span>
        {memberIds.has(person.id) ? <Badge variant="secondary">Ya es de la familia</Badge>
          : <Button type="button" size="sm" disabled={busy} onClick={() => void run(async () => {
            await api.joinCrmEducationFamily(contactId, person.id);
            setFound(undefined);
            setQuery('');
            setJoining(false);
          }, `${fullName(person)} se unió a la familia.`)}>Unir a la familia</Button>}
      </li>)}
    </ul> : <p className="text-sm text-muted-foreground">Nadie coincide.</p>)}
  </div>;
  const byParticipant = members
    .map(member => ({ member, cycles: family.cycles.filter(cycle => cycle.participant.id === member.id) }))
    .filter(group => group.cycles.length);

  const active = family.cycles.find(c => c.id === opportunityId);
  const available = family.cycles.filter(c => !c.closed_at && !c.payment_pending &&
    memberIds.has(c.contact.id) && memberIds.has(c.participant.id));
  const paid = (cycle: typeof available[number]) => cycle.payments.reduce((n, p) => n + p.amount, 0);
  const agreedTotal = available.reduce((n, c) => n + (c.amount_agreed ?? 0), 0);
  const paidTotal = available.reduce((n, c) => n + paid(c), 0);
  const shares = available.filter(c => Number(amounts[c.id]) > 0).map(c => ({
    cycleId: c.id, participantId: c.participant.id, amount: Number(amounts[c.id]),
  }));
  const difference = Math.round(Number(total) * 100) - shares.reduce((n, s) => n + Math.round(s.amount * 100), 0);
  const addCycle = () => run(async () => {
    await api.additionalFamilyCycle(contactId, {
      category: active!.category, interest_course: course.trim(), interest_sede: sede.trim() || undefined,
      ...(choice === NEW ? { beneficiary: draft } : { member_id: choice }),
    });
    setExtra(false);
    setChoice(current);
    setDraft({ name: '', last_name: '', document_id: '' });
    setCourse('');
    setSede('');
  }, 'Ciclo creado. El participante original se conserva.');
  const saveParticipant = () => run(() => api.setCrmEducationParticipant(opportunityId,
    choice === NEW
      ? { person: { name: draft.name.trim(), last_name: draft.last_name.trim() || undefined, document_id: draft.document_id.trim() || undefined } }
      : choice === contactId ? { same_as_contact: true } : { person_id: choice },
  ), 'Participante guardado. Quedó en la familia del contacto.');

  return <div className="space-y-6">
    <section className="space-y-3" aria-labelledby="participant-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 id="participant-title" className="font-semibold">{extra ? 'Nuevo ciclo · ' + active?.category.toUpperCase() : 'Participante de este ciclo'}</h4>
        {canEdit && <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant={choice === NEW ? 'secondary' : 'outline'} disabled={busy}
            onClick={() => setChoice(choice === NEW ? current : NEW)}>
            <UserRoundPlus aria-hidden="true" /> Otra persona
          </Button>
          {active && <Button type="button" size="sm" variant={extra ? 'secondary' : 'outline'} disabled={busy} onClick={() => {
            setChoice(extra ? current : NEW);
            setExtra(!extra);
          }}>
            <Plus aria-hidden="true" /> {extra ? 'Cancelar' : 'Otro ciclo'}
          </Button>}
        </div>}
      </div>
      <fieldset className="space-y-2" disabled={!canEdit || busy}>
        <legend className="sr-only">Participante</legend>
        {[contact ?? { id: contactId, name: null, last_name: null, document_id: null }, ...others].map(member => (
          <label key={member.id} className="flex items-center gap-2 text-sm">
            <input type="radio" name="participant" checked={choice === member.id} onChange={() => setChoice(member.id)} />
            {fullName(member)}{member.id === contactId ? ' (el mismo contacto)' : ''}
            {member.document_id ? <span className="text-muted-foreground">· Doc. {member.document_id}</span> : null}
          </label>
        ))}
        {choice === NEW && <div className="flex flex-wrap items-end gap-2 rounded-md border p-3">
          <Label className="grid gap-1">Nombres<Input value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></Label>
          <Label className="grid gap-1">Apellidos<Input value={draft.last_name} onChange={event => setDraft({ ...draft, last_name: event.target.value })} /></Label>
          <Label className="grid gap-1">DNI u otro documento
            <Input value={draft.document_id} maxLength={12} onChange={event => setDraft({ ...draft, document_id: event.target.value })} />
          </Label>
        </div>}
      </fieldset>
      {extra && <div className="flex flex-wrap gap-3">
        <Label>Curso<Input value={course} onChange={e => setCourse(e.target.value)} /></Label>
        <Label>Sede (opcional)<Input value={sede} onChange={e => setSede(e.target.value)} /></Label>
        <Button type="button" disabled={busy || !course.trim() || (choice === NEW && !draft.name.trim())}
          onClick={() => void addCycle()}>Crear ciclo</Button>
      </div>}
      {canEdit && !extra && <Button type="button" disabled={busy || choice === current || (choice === NEW && !draft.name.trim())}
        onClick={() => void saveParticipant()}>Guardar participante</Button>}
      {!canEdit && <p className="text-sm text-muted-foreground">El participante se cambia mientras el ciclo esté abierto y en ONE.</p>}
    </section>

    {solo ? <section className="space-y-2">
      <p className="text-sm text-muted-foreground">Sin familia registrada aún.</p>
      {!joining ? <Button type="button" variant="outline" size="sm" onClick={() => setJoining(true)}>
        <UsersRound aria-hidden="true" /> Unir a familia
      </Button> : joinForm}
    </section> : <>
      <section className="space-y-3" aria-labelledby="contacts-title">
        <h4 id="contacts-title" className="font-semibold">Familia de {fullName(titular)}</h4>
        <ul className="space-y-2">{contacts.map(member => memberRow(member,
          member.conversations.length > 0 && <span className="flex flex-wrap gap-2">
            {member.conversations.map(item => <a key={item.url} href={item.url} target="_blank" rel="noreferrer"
              className="text-primary underline-offset-4 hover:underline">
              {item.kind === 'whatsapp' ? 'WhatsApp' : 'Prospectia'} · {day(item.date)}
            </a>)}
          </span>))}</ul>
      </section>
      <section className="space-y-3" aria-labelledby="participants-title">
        <h4 id="participants-title" className="font-semibold">Participantes</h4>
        {participants.length ? <ul className="space-y-2">{participants.map(member => memberRow(member))}</ul>
          : <p className="text-sm text-muted-foreground">Los participantes son los mismos contactos.</p>}
        {joinForm}
      </section>
    </>}
    <section className="space-y-3" aria-labelledby="history-title">
      <h4 id="history-title" className="font-semibold">Pagos por alumno</h4>
      {!byParticipant.length && <p className="text-sm text-muted-foreground">Aún no hay ciclos de esta familia.</p>}
      {byParticipant.map(({ member, cycles }) => <div key={member.id} className="space-y-2">
        <p className="text-sm font-medium">{fullName(member)}{member.document_id ? ` · Doc. ${member.document_id}` : ''}</p>
        <ol className="space-y-2">
          {cycles.map(cycle => <li key={cycle.id} className={`rounded-md border p-2 text-sm ${cycle.id === opportunityId ? 'border-primary' : ''}`}>
            <p className="font-medium">
              {day(cycle.created_at)} · {[cycle.sold ?? cycle.interest_course, cycle.interest_sede].filter(Boolean).join(' · ') || 'Curso por definir'}
              {cycle.id !== opportunityId && <a className="ml-2 text-primary underline" href={'?ciclo=' + encodeURIComponent(cycle.id)}>Ver ficha</a>}
              {cycle.id === opportunityId ? ' (este ciclo)' : ''}
            </p>
            <p className="text-muted-foreground">
              Escribió {cycle.contact.name ?? 'sin nombre'} · {stageLabel(cycle.stage_slug)}
              {cycle.advisor_email ? ` · Asesor ${cycle.advisor_email}` : ''}
            </p>
            {cycle.payments.length > 0 && <ul className="mt-1 space-y-0.5 text-muted-foreground">
              {cycle.payments.map((pay, index) => <li key={index}>
                {day(pay.paid_at)} · {money(pay.amount)} · {PAY_STATUS[pay.status ?? 'confirmed'] ?? pay.status}
                {pay.receipt_number ? ` · ${pay.receipt_type === 'factura' ? 'Factura' : 'Boleta'} ${pay.receipt_number}` : ''}
                {pay.courses?.length ? ` · ${pay.courses.join(' + ')}` : ''}
              </li>)}
              {cycle.amount_agreed != null && <li>Precio acordado {money(cycle.amount_agreed)}</li>}
            </ul>}
          </li>)}
        </ol>
      </div>)}
    </section>

    {!solo && <>
    {canEdit && available.length >= 2 && <section className="space-y-3 rounded-lg border p-4">
      <p className="text-sm">Ciclos abiertos disponibles · Acordado {money(agreedTotal)} · Validado {money(paidTotal)} · Saldo {money(agreedTotal - paidTotal)}</p>
      <Button type="button" variant="outline" disabled={busy} onClick={() => setPaying(!paying)}>
        {paying ? 'Cerrar reparto' : 'Reportar pago familiar'}
      </Button>
      {paying && <form className="space-y-3" onSubmit={event => {
        event.preventDefault();
        void run(async () => {
          await api.reportFamilyPayment(contactId, { code, total: Number(total), shares });
          setPaying(false);
          setAmounts({});
          setCode('');
          setTotal('');
        }, 'Reparto enviado a Caja para validación.');
      }}>
        <p className="text-sm">Completa al menos dos ciclos. Deja en blanco los demás. El importe cubre el saldo del ciclo o fija su precio si aún no se acordó.</p>
        <div className="flex flex-wrap gap-3">
          <Label>Operación<Input required minLength={4} value={code} onChange={e => setCode(e.target.value)} /></Label>
          <Label>Depósito total (S/)<Input required type="number" min="0.01" step="0.01" value={total} onChange={e => setTotal(e.target.value)} /></Label>
        </div>
        {available.map(c => <Label key={c.id} className="flex items-center justify-between gap-2">
          {c.participant.name} · {c.interest_course || 'Por definir'} · {c.category.toUpperCase()} · {day(c.created_at)}
          {c.amount_agreed != null && ' · Saldo ' + money(c.amount_agreed - paid(c))}
          <Input className="w-32" type="number" min="0.01" step="0.01" placeholder="S/" value={amounts[c.id] ?? ''}
            onChange={e => setAmounts({ ...amounts, [c.id]: e.target.value })} />
        </Label>)}
        <p aria-live="polite">{difference < 0 ? 'Exceso ' : 'Por repartir '}{money(Math.abs(difference) / 100)}</p>
        <Button disabled={busy || shares.length < 2 || difference !== 0 || code.trim().length < 4} type="submit">Enviar reparto a Caja</Button>
      </form>}
    </section>}
    </>}
  </div>;
}
