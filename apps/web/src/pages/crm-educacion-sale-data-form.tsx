import { useState } from 'react';
import { DOCUMENT_TYPES, GENDERS, LIMA_DISTRICTS, MIN_PARTICIPANT_AGE_YEARS, PERU_DEPARTMENTS, type DocumentType, type Gender } from '@mali-one/shared';
import { useToast } from '@/contexts/toast-context';
import { useConfirm } from '@/hooks/use-confirm';
import { api, ApiRequestError, type CrmEducationSalePerson } from '@/lib/api';
import { Button, Input, Label } from '@/components/ui';

const OTHER_PLACE = '__otro';
/** Lo que falta para reportar el pago se marca en rojo (campo obligatorio vacío o inválido). */
const MARK = 'invalid:border-destructive';

type NewParticipant = NonNullable<Parameters<typeof api.setCrmEducationParticipant>[1]['person']>;

/** Crea el alumno del ciclo. Si su documento ya tiene ficha, pregunta antes de usarla; null = el asesor no quiso. */
export function useCreateParticipant() {
  const confirm = useConfirm();
  return async (opportunityId: string, person: NewParticipant) => {
    try {
      const { participant_id } = await api.setCrmEducationParticipant(opportunityId, { person });
      return { id: participant_id, existing: false };
    } catch (cause) {
      if (!(cause instanceof ApiRequestError) || cause.code !== 'document_exists') throw cause;
      const ok = await confirm({
        title: 'Ese documento ya tiene ficha', description: cause.message, confirmLabel: 'Usar esa ficha', cancelLabel: 'Corregir documento',
      });
      if (!ok) return null;
      const { participant_id } = await api.setCrmEducationParticipant(opportunityId, { person: { ...person, use_existing: true } });
      return { id: participant_id, existing: true };
    }
  };
}

/** Datos del participante que Caja necesita para boletear. Celular y correo pueden ser del contacto. */
export function SaleDataForm({ participant, isContact, missing, disabled, onSaved, createFor }: {
  participant: CrmEducationSalePerson;
  /** El participante es el mismo contacto. */
  isContact: boolean;
  missing: string[];
  disabled?: boolean;
  onSaved: () => void;
  /** Alumno nuevo (participant sin id): se crea como participante de este ciclo y luego se guardan sus datos. */
  createFor?: string;
}) {
  const toast = useToast();
  const createParticipant = useCreateParticipant();
  const saved = participant.district ?? '';
  const savedDepartment = participant.department ?? '';
  // Sin distrito pero con departamento: vive fuera de Lima Metropolitana.
  const savedPlace = saved || (savedDepartment ? OTHER_PLACE : '');
  const [draft, setDraft] = useState({
    phone: '',
    name: participant.name ?? '',
    last_name: participant.last_name ?? '',
    document_type: participant.document_type ?? '',
    document_id: participant.document_id ?? '',
    gender: participant.gender ?? '',
    address: participant.address ?? '',
    email: participant.email ?? '',
    birth_date: participant.birth_date ?? '',
    district: savedPlace,
    // Con distrito de Lima el departamento es implícito: al pasar a «Otro» hay que elegirlo.
    department: saved ? '' : savedDepartment,
  });
  const [busy, setBusy] = useState(false);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
  const youngest = `${Number(today.slice(0, 4)) - MIN_PARTICIPANT_AGE_YEARS}${today.slice(4)}`;
  const field = (key: keyof typeof draft) => ({
    value: draft[key],
    disabled: disabled || busy,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setDraft(current => ({ ...current, [key]: event.target.value })),
  });

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const other = draft.district === OTHER_PLACE;
    // Un distrito antiguo fuera de la lista se conserva mientras no cambien el lugar.
    const unchanged = draft.district === savedPlace && (!other || draft.department === savedDepartment);
    setBusy(true);
    let created = false;
    try {
      let id = participant.id;
      if (!id && createFor) {
        const result = await createParticipant(createFor, {
          name: draft.name.trim(), last_name: draft.last_name.trim() || undefined, document_id: draft.document_id.trim() || undefined,
          document_type: (draft.document_type || undefined) as DocumentType | undefined,
          gender: (draft.gender || undefined) as Gender | undefined,
        });
        if (!result) return;
        // La ficha que ya existía no se pisa con lo escrito aquí: se muestra para revisarla.
        if (result.existing) {
          toast.success('Alumno elegido. Revisa sus datos.');
          onSaved();
          return;
        }
        id = result.id;
        created = true;
      }
      await api.patchCrmEducationPerson(id, {
        phone: draft.phone.trim() || undefined,
        name: draft.name.trim() || undefined,
        last_name: draft.last_name.trim() || undefined,
        document_id: draft.document_id.trim() || undefined,
        document_type: (draft.document_type || undefined) as DocumentType | undefined,
        gender: (draft.gender || undefined) as Gender | undefined,
        address: draft.address.trim() || null,
        email: draft.email.trim() || undefined,
        birth_date: draft.birth_date || null,
        // El departamento de un distrito de Lima lo pone la API.
        ...(unchanged ? {} : other ? { district: null, department: draft.department }
          : draft.district ? { district: draft.district } : { district: null, department: null }),
      });
      toast.success('Datos del alumno guardados.');
      onSaved();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudieron guardar los datos.');
      // Ya es el alumno del ciclo: recargar para corregir sus datos desde la ficha.
      if (created) onSaved();
    } finally {
      setBusy(false);
    }
  }

  return <form className="space-y-3 rounded-lg border p-3" onSubmit={event => void save(event)} aria-label="Datos para la venta">
    <div>
      <h5 className="font-medium">Datos del alumno {isContact ? '(el mismo cliente)' : ''}</h5>
      <p className="text-xs text-muted-foreground">Caja los necesita para emitir el comprobante: completa lo marcado en rojo.{isContact ? '' : ' Celular y correo pueden ser del contacto.'}</p>
    </div>
    <div className="grid gap-2 sm:grid-cols-3">
      <Label className="grid gap-1">Tipo de documento
        <select className={`h-9 rounded-md border bg-transparent px-3 text-sm ${MARK}`} required {...field('document_type')}>
          <option value="">Elige…</option>
          {Object.entries(DOCUMENT_TYPES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </Label>
      <Label className="grid gap-1">Documento<Input className={MARK} {...field('document_id')} required maxLength={12} pattern="[A-Za-z0-9]{8,12}"
        inputMode={draft.document_type === 'dni' ? 'numeric' : undefined} /></Label>
      <Label className="grid gap-1">Nombres<Input className={MARK} {...field('name')} required /></Label>
      <Label className="grid gap-1">Apellidos<Input className={MARK} {...field('last_name')} required /></Label>
      {participant.phone ? <div className="grid gap-1 text-sm font-medium">Celular
        <span className="flex h-9 items-center font-normal text-muted-foreground">{participant.phone}</span></div>
        : <Label className="grid gap-1">Celular{isContact ? '' : ' (o el del cliente)'}
          <Input type="tel" className={MARK} {...field('phone')} maxLength={16} required={missing.includes('celular')} />
        </Label>}
      <Label className="grid gap-1">Correo<Input type="email" className={MARK} {...field('email')} required={missing.includes('correo')} /></Label>
      <Label className="grid gap-1">Género
        <select className={`h-9 rounded-md border bg-transparent px-3 text-sm ${MARK}`} required {...field('gender')}>
          <option value="">Elige…</option>
          {Object.entries(GENDERS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </Label>
      <Label className="grid gap-1">Dirección (opcional)<Input {...field('address')} maxLength={200} /></Label>
      <Label className="grid gap-1">Fecha de nacimiento (opcional, desde {MIN_PARTICIPANT_AGE_YEARS} años)
        <Input type="date" min="1900-01-01" max={youngest} {...field('birth_date')} /></Label>
      <Label className="grid gap-1">Distrito (opcional)
        <select className="h-9 rounded-md border bg-transparent px-3 text-sm" {...field('district')}>
          <option value="">Sin distrito</option>
          {saved && !(LIMA_DISTRICTS as readonly string[]).includes(saved)
            && <option value={saved}>{saved} (fuera de la lista)</option>}
          {LIMA_DISTRICTS.map(name => <option key={name}>{name}</option>)}
          <option value={OTHER_PLACE}>Otro (fuera de Lima Metropolitana)</option>
        </select>
      </Label>
      {draft.district === OTHER_PLACE && <Label className="grid gap-1">Departamento
        <select className={`h-9 rounded-md border bg-transparent px-3 text-sm ${MARK}`} required {...field('department')}>
          <option value="">Elige…</option>
          {PERU_DEPARTMENTS.map(name => <option key={name}>{name}</option>)}
        </select>
      </Label>}
    </div>
    <Button type="submit" variant="outline" disabled={disabled || busy}>{busy ? 'Guardando…' : participant.id ? 'Guardar datos' : 'Crear alumno'}</Button>
  </form>;
}
