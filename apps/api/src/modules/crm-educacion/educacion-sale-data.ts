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
  if (!person.email?.includes('@') && !contact.email?.includes('@')) missing.push('correo');
  return missing;
}

/** Medio de pago cuando la operación no está en Treasury. Todos exigen N° de operación. */
export const PAYMENT_METHODS_WITHOUT_TREASURY = {
  efectivo: 'Efectivo',
  tarjeta: 'Tarjeta',
  enlace_niubiz: 'Enlace Niubiz',
  transferencia_ibk: 'Transferencia IBK',
  transferencia_bcp_ah: 'Transferencia BCP AH',
  transferencia_bcp_cte: 'Transferencia BCP CTE',
  dscto_planilla: 'Dscto Planilla',
  beca: 'Beca',
  yape: 'Yape',
  plin: 'Plin',
  plataforma_pago_efectivo: 'Plataforma Pago Efectivo',
  mercado_pago: 'Mercado Pago',
} as const;
export type PaymentMethodWithoutTreasury = keyof typeof PAYMENT_METHODS_WITHOUT_TREASURY;
