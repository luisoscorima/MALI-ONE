import { useEffect, useState } from 'react';
import { useToast } from '@/contexts/toast-context';
import { api, type CrmEducationFamily, type CrmEducationSalePerson } from '@/lib/api';
import { DuplicateNotice } from './crm-educacion-duplicates-panel';
import { SaleDataForm } from './crm-educacion-sale-data-form';

const NEW = '__nuevo__';
const EMPTY: CrmEducationSalePerson = {
  id: '', name: null, last_name: null, document_id: null, phone: null, email: null, birth_date: null, district: null, department: null,
};
const nameOf = (row: { name: string | null; last_name?: string | null } | null | undefined) =>
  [row?.name, row?.last_name].filter(Boolean).join(' ') || 'Sin nombre';

/**
 * Elegir o crear el alumno del ciclo, con tarjetas en vez de radios.
 * Reutiliza PUT .../participant.
 */
export function PaymentParticipantPicker({
  opportunityId, contactId, participantId, disabled, onChanged, onCreatingChange,
}: {
  opportunityId: string;
  contactId: string;
  /** null = el participante es el mismo contacto. */
  participantId: string | null;
  disabled?: boolean;
  onChanged: () => void;
  /** Avisa si se está llenando un alumno nuevo (para ocultar el formulario del actual). */
  onCreatingChange?: (creating: boolean) => void;
}) {
  const toast = useToast();
  const [family, setFamily] = useState<CrmEducationFamily>();
  const [choice, setChoice] = useState(participantId ?? contactId);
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
  useEffect(() => onCreatingChange?.(choice === NEW), [choice]);

  const current = participantId ?? contactId;
  const members = family?.members.length
    ? family.members
    : [{ id: contactId, name: null, last_name: null, document_id: null, phone: null, titular: true, family_role: null, is_contact: true, other_phones: [], conversations: [] }];
  async function apply(next: string) {
    setChoice(next);
    if (next === NEW || next === current) return;
    setBusy(true);
    try {
      await api.setCrmEducationParticipant(opportunityId, next === contactId ? { same_as_contact: true } : { person_id: next });
      toast.success('Alumno elegido.');
      onChanged();
    } catch (cause) {
      setChoice(current);
      toast.error(cause instanceof Error ? cause.message : 'No se pudo elegir el alumno.');
    } finally {
      setBusy(false);
    }
  }

  const card = (active: boolean) => `rounded-lg border px-3 py-2 text-left text-sm ${active ? 'border-primary bg-primary/10' : 'hover:bg-muted/50'}`;
  return <fieldset className="space-y-2" disabled={disabled || busy}>
    <legend className="text-sm font-medium">¿Quién estudia?</legend>
    <DuplicateNotice duplicates={family?.duplicates} />
    <div className="grid gap-2 sm:grid-cols-3">
      {members.map(member => (
        <button key={member.id} type="button" aria-pressed={choice === member.id} className={card(choice === member.id)}
          onClick={() => void apply(member.id)}>
          <span className="block font-medium">{nameOf(member)}</span>
          <span className="block text-xs text-muted-foreground">
            {member.id === contactId ? 'El mismo cliente' : 'Alumno del cliente'}{member.document_id ? ` · Doc. ${member.document_id}` : ''}
          </span>
        </button>
      ))}
      <button type="button" aria-pressed={choice === NEW} className={card(choice === NEW)} onClick={() => setChoice(NEW)}>
        <span className="block font-medium">+ Nuevo alumno</span>
        <span className="block text-xs text-muted-foreground">Hijo, familiar u otra persona</span>
      </button>
    </div>
    {/* El alumno nuevo pide los mismos datos que el cliente: son los que Caja usa para boletear. */}
    {choice === NEW && <SaleDataForm participant={EMPTY} isContact={false} missing={[]} disabled={disabled || busy}
      createFor={opportunityId} onSaved={onChanged} />}
  </fieldset>;
}

/** Alumno del ciclo: elegirlo o crearlo y editar sus datos. Se usa en la ficha y en «Reportar pago». */
export function StudentEditor({ detail, disabled, canChoose, onChanged }: {
  detail: Awaited<ReturnType<typeof api.getCrmEducationCycleDetail>>;
  disabled: boolean;
  canChoose: boolean;
  onChanged: () => void;
}) {
  const [creating, setCreating] = useState(false);
  const student = detail.beneficiary ?? detail.person;
  return <>
    <PaymentParticipantPicker opportunityId={detail.id} contactId={detail.person.id}
      participantId={detail.beneficiary?.id ?? null} disabled={disabled || !canChoose} onChanged={onChanged}
      onCreatingChange={setCreating} />
    {!creating && <SaleDataForm key={JSON.stringify(student)} participant={student} isContact={!detail.beneficiary}
      missing={detail.missing_fields ?? []} disabled={disabled} onSaved={onChanged} />}
  </>;
}
