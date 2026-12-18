/** DNI, carné de extranjería o pasaporte: letras y números, sin exigir el formato de DNI. */
export const DOCUMENT_PATTERN = /^[A-Za-z0-9]{8,12}$/;

type SalePerson = {
  name: string | null;
  lastName: string | null;
  documentId: string | null;
  phone: string | null;
  email: string | null;
};

type ReportPerson = { documentType: string | null; gender: string | null };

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

/**
 * Lo que se exige al reportar: además, tipo de documento y género del participante.
 * Caja valida con missingSaleData para no bloquear pagos reportados antes de esta regla.
 */
export function missingReportData(
  contact: SalePerson & ReportPerson, participant?: (SalePerson & ReportPerson) | null,
): string[] {
  const person = participant ?? contact;
  return [
    ...missingSaleData(contact, participant),
    ...(person.documentType ? [] : ['tipo de documento']),
    ...(person.gender ? [] : ['género']),
  ];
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

/** Documento según su tipo: DNI de 8 dígitos; CE y pasaporte, 8 a 12 letras o números. null = correcto o incompleto. */
export function documentProblem(type: string | null | undefined, id: string | null | undefined): string | null {
  if (!type || !id) return null;
  if (type === 'dni') return /^\d{8}$/.test(id) ? null : 'El DNI tiene 8 dígitos';
  return DOCUMENT_PATTERN.test(id) ? null : 'El documento tiene de 8 a 12 letras o números';
}

/** Factura: RUC de 11 dígitos (10, 15, 17 o 20) y razón social. La boleta no pide nada más. */
export function invoiceProblem(type: string | null | undefined, ruc: string | null | undefined, name: string | null | undefined) {
  if (type !== 'factura') return null;
  if (!/^(10|15|17|20)\d{9}$/.test(ruc ?? '')) return 'El RUC tiene 11 dígitos y empieza con 10, 15, 17 o 20';
  return name?.trim() ? null : 'Indica la razón social';
}

/**
 * Lugar de la persona: un distrito de Lima Metropolitana implica el departamento Lima; otro departamento borra el distrito.
 * undefined = no cambia. Los valores ya vienen validados contra las listas cerradas.
 */
export function personPlace(district: string | null | undefined, department: string | null | undefined) {
  if (district) {
    if (department && department !== 'Lima') throw new Error('Un distrito de Lima Metropolitana va con el departamento Lima');
    return { district, department: 'Lima' };
  }
  // Sin distrito nuevo: un departamento distinto de Lima (o vacío) no puede conservar un distrito de Lima.
  return { district: district === undefined && department !== undefined && department !== 'Lima' ? null : district, department };
}

/** Reparte un importe en partes iguales con céntimos exactos (el resto va al primero). */
export function cartShares(total: number, count: number) {
  const cents = Math.round(total * 100);
  const base = Math.floor(cents / count);
  return Array.from({ length: count }, (_, index) => (base + (index === 0 ? cents - base * count : 0)) / 100);
}
