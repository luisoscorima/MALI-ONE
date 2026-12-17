import { useState } from 'react';
import { LIMA_DISTRICTS, MIN_PARTICIPANT_AGE_YEARS, PERU_DEPARTMENTS } from '@mali-one/shared';
import { AlertBanner } from '@/components/feedback';
import { useToast } from '@/contexts/toast-context';
import { api, type CrmEducationSalePerson } from '@/lib/api';
import { Button, Input, Label } from '@/components/ui';

const OTHER_PLACE = '__otro';

/** Datos del participante que Caja necesita para boletear. Celular y correo pueden ser del contacto. */
export function SaleDataForm({ participant, isContact, missing, disabled, onSaved }: {
  participant: CrmEducationSalePerson;
  /** El participante es el mismo contacto. */
  isContact: boolean;
  missing: string[];
  disabled?: boolean;
  onSaved: () => void;
}) {
  const toast = useToast();
  const saved = participant.district ?? '';
  const savedDepartment = participant.department ?? '';
  // Sin distrito pero con departamento: vive fuera de Lima Metropolitana.
  const savedPlace = saved || (savedDepartment ? OTHER_PLACE : '');
  const [draft, setDraft] = useState({
    phone: '',
    name: participant.name ?? '',
    last_name: participant.last_name ?? '',
    document_id: participant.document_id ?? '',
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
    try {
      await api.patchCrmEducationPerson(participant.id, {
        phone: draft.phone.trim() || undefined,
        name: draft.name.trim() || undefined,
        last_name: draft.last_name.trim() || undefined,
        document_id: draft.document_id.trim() || undefined,
        email: draft.email.trim() || undefined,
        birth_date: draft.birth_date || null,
        // El departamento de un distrito de Lima lo pone la API.
        ...(unchanged ? {} : other ? { district: null, department: draft.department }
          : draft.district ? { district: draft.district } : { district: null, department: null }),
      });
      toast.success('Datos del participante guardados.');
      onSaved();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudieron guardar los datos.');
    } finally {
      setBusy(false);
    }
  }

  return <form className="space-y-3 rounded-lg border p-3" onSubmit={event => void save(event)} aria-label="Datos para la venta">
    <div>
      <h5 className="font-medium">Datos para la venta {isContact ? '' : '· participante'}</h5>
      <p className="text-xs text-muted-foreground">Caja los necesita para emitir el comprobante.{isContact ? '' : ' Celular y correo pueden ser del contacto.'}</p>
    </div>
    {missing.length > 0 && <AlertBanner variant="info">Faltan para reportar el pago: {missing.join(', ')}.</AlertBanner>}
    <div className="grid gap-2 sm:grid-cols-3">
      <Label className="grid gap-1">Nombres<Input {...field('name')} /></Label>
      <Label className="grid gap-1">Apellidos<Input {...field('last_name')} /></Label>
      <Label className="grid gap-1">Documento (DNI, CE, pasaporte)<Input {...field('document_id')} maxLength={12} /></Label>
      {missing.includes('celular') && <Label className="grid gap-1">Celular del participante
        <Input type="tel" {...field('phone')} maxLength={16} />
      </Label>}
      <Label className="grid gap-1">Correo<Input type="email" {...field('email')} /></Label>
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
        <select className="h-9 rounded-md border bg-transparent px-3 text-sm" required {...field('department')}>
          <option value="">Elige…</option>
          {PERU_DEPARTMENTS.map(name => <option key={name}>{name}</option>)}
        </select>
      </Label>}
    </div>
    <Button type="submit" variant="outline" disabled={disabled || busy}>{busy ? 'Guardando…' : 'Guardar datos'}</Button>
  </form>;
}
