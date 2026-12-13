import * as XLSX from 'xlsx';

/** Columnas de la plantilla → campo que espera la API. */
const COLUMNS: Record<string, string> = {
  telefono: 'phone', nombre: 'name', apellido: 'last_name', correo: 'email',
  categoria: 'category', curso: 'course', sede: 'sede', fuente: 'source',
};

export function downloadLeadsTemplate() {
  const ws = XLSX.utils.json_to_sheet([{
    telefono: '51987654321', nombre: 'Ana', apellido: 'Pérez', correo: 'ana@correo.com',
    categoria: 'CA', curso: 'Fotografía', sede: 'Lima', fuente: 'Impresos',
  }]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Leads');
  XLSX.writeFile(wb, 'plantilla-leads-educacion.xlsx');
}

const plain = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/** Lee la primera hoja (Excel o CSV). Las columnas que no son de la plantilla se ignoran. */
export async function readLeadsFile(file: File): Promise<Array<Record<string, string>>> {
  const book = XLSX.read(await file.arrayBuffer());
  const sheet = book.Sheets[book.SheetNames[0]];
  if (!sheet) return [];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: false });
  return rows.map(row => {
    const out: Record<string, string> = {};
    for (const [header, value] of Object.entries(row)) {
      const field = COLUMNS[plain(header)];
      if (field) out[field] = String(value ?? '').trim();
    }
    return out;
  }).filter(row => Object.values(row).some(Boolean));
}
