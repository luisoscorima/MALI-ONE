/** Identificador técnico del widget (CRM attr `source`, columna Sheet). */
export const EDUCACION_LEAD_SOURCE = 'educacion_lead_widget';

/** Canal de negocio por defecto (CRM attr `fuente`, columna Sheet). */
export const EDUCACION_LEAD_FUENTE = 'Web MALI Educación';

const PERSON_NAME_LOCALE = 'es-PE';

/** "  luis   gustavo " → "Luis Gustavo" (cada palabra en Title Case). */
export function normalizePersonName(raw: string): string {
  const collapsed = String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!collapsed) return '';
  return collapsed
    .split(' ')
    .filter(Boolean)
    .map((word) => {
      const lower = word.toLocaleLowerCase(PERSON_NAME_LOCALE);
      if (!lower) return '';
      return lower.charAt(0).toLocaleUpperCase(PERSON_NAME_LOCALE) + lower.slice(1);
    })
    .join(' ');
}

/** Los 43 distritos de Lima Metropolitana: lista cerrada para el distrito de la persona (no son sedes). */
export const LIMA_DISTRICTS = [
  'Ancón', 'Ate', 'Barranco', 'Breña', 'Carabayllo', 'Chaclacayo', 'Chorrillos', 'Cieneguilla', 'Comas',
  'El Agustino', 'Independencia', 'Jesús María', 'La Molina', 'La Victoria', 'Lima', 'Lince', 'Los Olivos',
  'Lurigancho', 'Lurín', 'Magdalena del Mar', 'Miraflores', 'Pachacámac', 'Pucusana', 'Pueblo Libre',
  'Puente Piedra', 'Punta Hermosa', 'Punta Negra', 'Rímac', 'San Bartolo', 'San Borja', 'San Isidro',
  'San Juan de Lurigancho', 'San Juan de Miraflores', 'San Luis', 'San Martín de Porres', 'San Miguel',
  'Santa Anita', 'Santa María del Mar', 'Santa Rosa', 'Santiago de Surco', 'Surquillo', 'Villa El Salvador',
  'Villa María del Triunfo',
] as const;

/** Departamentos del Perú (con Callao): lista cerrada para el departamento de la persona. */
export const PERU_DEPARTMENTS = [
  'Amazonas', 'Áncash', 'Apurímac', 'Arequipa', 'Ayacucho', 'Cajamarca', 'Callao', 'Cusco', 'Huancavelica',
  'Huánuco', 'Ica', 'Junín', 'La Libertad', 'Lambayeque', 'Lima', 'Loreto', 'Madre de Dios', 'Moquegua', 'Pasco',
  'Piura', 'Puno', 'San Martín', 'Tacna', 'Tumbes', 'Ucayali',
] as const;

/** Edad mínima de un participante: 3 años. */
export const MIN_PARTICIPANT_AGE_YEARS = 3;

/** Tipo de documento del alumno (lo pide Caja para boletear). */
export const DOCUMENT_TYPES = { dni: 'DNI', ce: 'Carné de extranjería', pasaporte: 'Pasaporte' } as const;
export type DocumentType = keyof typeof DOCUMENT_TYPES;
export const GENDERS = { femenino: 'Femenino', masculino: 'Masculino', otro: 'Otro' } as const;
export type Gender = keyof typeof GENDERS;
/** Comprobante que emite Caja por cada pago. */
export const RECEIPT_TYPES = { boleta: 'Boleta', factura: 'Factura' } as const;
export type ReceiptType = keyof typeof RECEIPT_TYPES;
