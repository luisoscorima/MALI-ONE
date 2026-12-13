/** DNI, carné de extranjería o pasaporte: letras y números, sin exigir el formato de DNI. */
export const DOCUMENT_PATTERN = /^[A-Za-z0-9]{8,12}$/;

type SalePerson = {
  name: string | null;
  lastName: string | null;
  documentId: string | null;
  phone: string | null;
  email: string | null;
};

/**
 * Datos obligatorios para reportar y validar un pago (lo que Caja necesita para boletear).
 * Son del participante; celular y correo pueden ser del contacto (p. ej. un menor).
 */
export function missingSaleData(contact: SalePerson, participant?: SalePerson | null): string[] {
  const person = participant ?? contact;
  const missing: string[] = [];
  if (!person.name?.trim()) missing.push('nombre');
  if (!person.lastName?.trim()) missing.push('apellido');
  if (!DOCUMENT_PATTERN.test(person.documentId?.trim() ?? '')) missing.push('documento');
  if (!(person.phone?.trim() || contact.phone?.trim())) missing.push('celular');
  if (!(person.email?.trim() || contact.email?.trim())?.includes('@')) missing.push('correo');
  return missing;
}

/** Medio de pago cuando la operación no está en Treasury. */
export const PAYMENT_METHODS_WITHOUT_TREASURY = {
  transferencia: 'Transferencia',
  efectivo: 'Efectivo',
  credito: 'Crédito',
  otro: 'Otro',
} as const;
export type PaymentMethodWithoutTreasury = keyof typeof PAYMENT_METHODS_WITHOUT_TREASURY;
