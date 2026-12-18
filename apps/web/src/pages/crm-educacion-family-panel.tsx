import { type ReactNode, useEffect, useState } from 'react';
import { UsersRound } from 'lucide-react';
import { AlertBanner } from '@/components/feedback';
import { useToast } from '@/contexts/toast-context';
import { api, type CrmEducationDuplicate, type CrmEducationFamily, type CrmEducationFamilyMember } from '@/lib/api';
import { Badge, Button, Input, Label } from '@/components/ui';
import { DuplicateDialog, DuplicateNotice } from './crm-educacion-duplicates-panel';

const NEW = '__nuevo__';
const fullName = (row: { name: string | null; last_name?: string | null } | null | undefined) =>
  [row?.name, row?.last_name].filter(Boolean).join(' ') || 'Sin nombre';
const day = (iso: string) => new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeZone: 'America/Lima' }).format(new Date(iso));
const money = (amount: number) => new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' }).format(amount);

const PAY_STATUS: Record<string, string> = { pending: 'En Caja', observed: 'Observado por Caja', confirmed: 'Validado' };

/**
 * Familia del cliente: quiénes son (aunque escriban desde otros números) y los pagos de cada alumno.
 * Con `adding` muestra solo el formulario para abrir otro ciclo (otro curso o alumno).
 */
export function FamilyPanel({ opportunityId, contactId, adding, canEdit, canMerge, stageLabel, onChanged }: {
  opportunityId: string;
  contactId: string;
  adding: boolean;
  canEdit: boolean;
  /** Coordinación: puede unir dos fichas de la misma persona. */
  canMerge: boolean;
  stageLabel: (slug: string) => string;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [family, setFamily] = useState<CrmEducationFamily>();
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState('');
  const [draft, setDraft] = useState({ name: '', last_name: '', document_id: '' });
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<CrmEducationFamilyMember[]>();
  const [course, setCourse] = useState('');
  const [sede, setSede] = useState('');
  const [joining, setJoining] = useState(false);
  const [merging, setMerging] = useState<CrmEducationDuplicate>();

  useEffect(() => {
    let cancelled = false;
    setError(null);
    api.getCrmEducationFamily(contactId)
      .then(data => { if (!cancelled) setFamily(data); })
      .catch(cause => { if (!cancelled) setError(cause instanceof Error ? cause.message : 'No se pudo cargar la familia.'); });
    return () => { cancelled = true; };
  }, [contactId, reload]);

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

  async function openMerge(otherId: string) {
    try {
      setMerging((await api.listCrmEducationDuplicates({ person_id: contactId, other_id: otherId }))[0]);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudieron comparar las fichas');
    }
  }

  if (error) return <AlertBanner variant="error">{error}</AlertBanner>;
  if (!family) return <p role="status" className="text-sm text-muted-foreground">Cargando familia…</p>;

  const members = family.members;
  const memberIds = new Set(members.map(member => member.id));
  const contact = members.find(member => member.id === contactId);
  const others = members.filter(member => member.id !== contactId);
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
            member.document_id ? `Doc. ${member.document_id}` : null, member.email, ...member.other_emails ?? []].filter(Boolean).join(' · ') || 'Sin datos de contacto'}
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
      <Label className="grid min-w-64 flex-1 gap-1">Unir a alguien (teléfono, DNI, correo o nombre)
        <Input value={query} onChange={event => setQuery(event.target.value)} placeholder="+51 987 654 321, 45678912 o Ana Pérez" />
      </Label>
      <Button type="submit" variant="outline" disabled={query.trim().length < 3}>Buscar</Button>
    </form>
    {found && (found.length ? <ul className="space-y-1">
      {found.map(person => <li key={person.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm">
        <span>{fullName(person)}<span className="block text-muted-foreground">
          {[person.phone, person.document_id ? `Doc. ${person.document_id}` : null].filter(Boolean).join(' · ')}
        </span></span>
        <span className="flex flex-wrap gap-2">
        {canMerge && person.id !== contactId && <Button type="button" size="sm" variant="outline" disabled={busy}
          onClick={() => void openMerge(person.id)}>Es la misma persona</Button>}
        {memberIds.has(person.id) ? <Badge variant="secondary">Ya es de la familia</Badge>
          : <Button type="button" size="sm" disabled={busy} onClick={() => void run(async () => {
            await api.joinCrmEducationFamily(contactId, person.id);
            setFound(undefined);
            setQuery('');
            setJoining(false);
          }, `${fullName(person)} se unió a la familia.`)}>Unir a la familia</Button>}
        </span>
      </li>)}
    </ul> : <p className="text-sm text-muted-foreground">Nadie coincide.</p>)}
  </div>;
  const byParticipant = members
    .map(member => ({ member, cycles: family.cycles.filter(cycle => cycle.participant.id === member.id) }))
    .filter(group => group.cycles.length);

  const active = family.cycles.find(c => c.id === opportunityId);
  const addCycle = () => run(async () => {
    await api.additionalFamilyCycle(contactId, {
      category: active!.category, interest_course: course.trim(), interest_sede: sede.trim() || undefined,
      ...(choice === NEW ? { beneficiary: draft } : { member_id: choice }),
    });
  }, 'Ciclo creado. Los demás ciclos no cambian.');
  if (adding) return <form className="space-y-4" onSubmit={event => { event.preventDefault(); void addCycle(); }}>
    <fieldset className="space-y-2" disabled={!canEdit || busy}>
      <legend className="text-sm font-medium">¿Quién estudia?</legend>
      {[contact ?? { id: contactId, name: null, last_name: null, document_id: null }, ...others].map(member => (
        <label key={member.id} className="flex items-center gap-2 text-sm">
          <input type="radio" name="participant" required checked={choice === member.id} onChange={() => setChoice(member.id)} />
          {fullName(member)}{member.id === contactId ? ' (el mismo cliente)' : ''}
          {member.document_id ? <span className="text-muted-foreground">· Doc. {member.document_id}</span> : null}
        </label>
      ))}
      <label className="flex items-center gap-2 text-sm">
        <input type="radio" name="participant" required checked={choice === NEW} onChange={() => setChoice(NEW)} /> Otra persona
      </label>
      {choice === NEW && <div className="grid gap-2 rounded-md border p-3 sm:grid-cols-3">
        <Label className="grid gap-1">Nombres<Input required value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></Label>
        <Label className="grid gap-1">Apellidos<Input value={draft.last_name} onChange={event => setDraft({ ...draft, last_name: event.target.value })} /></Label>
        <Label className="grid gap-1">DNI u otro documento
          <Input value={draft.document_id} maxLength={12} onChange={event => setDraft({ ...draft, document_id: event.target.value })} />
        </Label>
      </div>}
    </fieldset>
    <div className="grid gap-3 sm:grid-cols-2">
      <Label className="grid gap-1">Curso ({active?.category.toUpperCase()})<Input required value={course} onChange={e => setCourse(e.target.value)} /></Label>
      <Label className="grid gap-1">Sede (opcional)<Input value={sede} onChange={e => setSede(e.target.value)} /></Label>
    </div>
    <Button type="submit" disabled={!canEdit || !active || busy || !choice || !course.trim() || (choice === NEW && !draft.name.trim())}>Crear ciclo</Button>
  </form>;

  return <div className="space-y-6">
    <DuplicateNotice duplicates={family.duplicates} />
    {canMerge && family.duplicates?.map(row => <Button key={row.id} type="button" size="sm" variant="outline"
      onClick={() => void openMerge(row.id)}>Comparar con {row.name}</Button>)}
    {merging && <DuplicateDialog item={merging} onClose={() => setMerging(undefined)} onResolved={() => {
      setMerging(undefined);
      setFound(undefined);
      setReload(value => value + 1);
      onChanged();
    }} />}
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
  </div>;
}
