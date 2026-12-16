import { useState } from 'react';
import { AlertBanner } from '@/components/feedback';
import { useToast } from '@/contexts/toast-context';
import { api, type CrmEducationSalePerson } from '@/lib/api';
import { Button, Input, Label } from '@/components/ui';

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
  const [draft, setDraft] = useState({
    phone: '',
    name: participant.name ?? '',
    last_name: participant.last_name ?? '',
    document_id: participant.document_id ?? '',
    email: participant.email ?? '',
    birth_date: participant.birth_date ?? '',
    district: participant.district ?? '',
  });
  const [busy, setBusy] = useState(false);
  const field = (key: keyof typeof draft) => ({
    value: draft[key],
    disabled: disabled || busy,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => setDraft(current => ({ ...current, [key]: event.target.value })),
  });

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api.patchCrmEducationPerson(participant.id, {
        phone: draft.phone.trim() || undefined,
        name: draft.name.trim() || undefined,
        last_name: draft.last_name.trim() || undefined,
        document_id: draft.document_id.trim() || undefined,
        email: draft.email.trim() || undefined,
        birth_date: draft.birth_date || null,
        district: draft.district.trim() || null,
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
      <Label className="grid gap-1">Fecha de nacimiento (opcional)<Input type="date" min="1900-01-01" max={new Date().toISOString().slice(0, 10)} {...field('birth_date')} /></Label>
      <Label className="grid gap-1">Distrito (opcional)<Input {...field('district')} /></Label>
    </div>
    <Button type="submit" variant="outline" disabled={disabled || busy}>{busy ? 'Guardando…' : 'Guardar datos'}</Button>
  </form>;
}
