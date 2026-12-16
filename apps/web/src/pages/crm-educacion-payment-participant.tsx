import { useEffect, useState } from 'react';
import { useToast } from '@/contexts/toast-context';
import { api, type CrmEducationFamily } from '@/lib/api';
import { Button, Input, Label } from '@/components/ui';

const NEW = '__nuevo__';
const nameOf = (row: { name: string | null; last_name?: string | null } | null | undefined) =>
  [row?.name, row?.last_name].filter(Boolean).join(' ') || 'Sin nombre';

/**
 * Elegir o crear el participante dentro del formulario de pago (sin ir a Familia).
 * Reutiliza PUT .../participant.
 */
export function PaymentParticipantPicker({
  opportunityId, contactId, participantId, disabled, onChanged,
}: {
  opportunityId: string;
  contactId: string;
  /** null = el participante es el mismo contacto. */
  participantId: string | null;
  disabled?: boolean;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [family, setFamily] = useState<CrmEducationFamily>();
  const [choice, setChoice] = useState(participantId ?? contactId);
  const [draft, setDraft] = useState({ name: '', last_name: '', document_id: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void api.getCrmEducationFamily(contactId).then(data => {
      if (!cancelled) setFamily(data);
    }).catch(() => {
      if (!cancelled) setFamily({ family_id: null, members: [], cycles: [] });
    });
    return () => { cancelled = true; };
  }, [contactId, participantId]);

  useEffect(() => setChoice(participantId ?? contactId), [participantId, contactId]);

  const current = participantId ?? contactId;
  const members = family?.members.length
    ? family.members
    : [{ id: contactId, name: null, last_name: null, document_id: null, phone: null, titular: true, family_role: null, is_contact: true, other_phones: [], conversations: [] }];
  const dirty = choice !== current || (choice === NEW && draft.name.trim().length > 0);

  async function apply() {
    setBusy(true);
    try {
      await api.setCrmEducationParticipant(opportunityId, choice === NEW
        ? { person: { name: draft.name.trim(), last_name: draft.last_name.trim() || undefined, document_id: draft.document_id.trim() || undefined } }
        : choice === contactId ? { same_as_contact: true } : { person_id: choice });
      toast.success('Participante actualizado.');
      setDraft({ name: '', last_name: '', document_id: '' });
      onChanged();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo guardar el participante.');
    } finally {
      setBusy(false);
    }
  }

  return <fieldset className="space-y-2 rounded-lg border p-3" disabled={disabled || busy}>
    <legend className="px-1 text-sm font-medium">Participante del pago</legend>
    <p className="text-xs text-muted-foreground">Mismo contacto u otra persona. Puedes crearla aquí sin salir del pago.</p>
    {members.map(member => (
      <label key={member.id} className="flex items-center gap-2 text-sm">
        <input type="radio" name="payment-participant" checked={choice === member.id}
          onChange={() => setChoice(member.id)} />
        {nameOf(member)}{member.id === contactId ? ' (el mismo contacto)' : ''}
        {member.document_id ? <span className="text-muted-foreground">· Doc. {member.document_id}</span> : null}
      </label>
    ))}
    <label className="flex items-center gap-2 text-sm">
      <input type="radio" name="payment-participant" checked={choice === NEW} onChange={() => setChoice(NEW)} />
      Otra persona (crear)
    </label>
    {choice === NEW && <div className="flex flex-wrap items-end gap-2 rounded-md border p-2">
      <Label className="grid gap-1">Nombres
        <Input value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></Label>
      <Label className="grid gap-1">Apellidos
        <Input value={draft.last_name} onChange={e => setDraft({ ...draft, last_name: e.target.value })} /></Label>
      <Label className="grid gap-1">Documento
        <Input value={draft.document_id} maxLength={12}
          onChange={e => setDraft({ ...draft, document_id: e.target.value })} /></Label>
    </div>}
    {dirty && <Button type="button" size="sm" variant="outline" disabled={busy || (choice === NEW && !draft.name.trim())}
      onClick={() => void apply()}>
      {busy ? 'Guardando…' : 'Usar este participante'}
    </Button>}
  </fieldset>;
}
