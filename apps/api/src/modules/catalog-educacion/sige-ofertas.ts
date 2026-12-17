/** Reglas puras de las ofertas de SIGE (sin base ni red). */

/** SIGE guarda el horario como «5 a 8 años - Básico MAR (15:30-16:50) …»: la edad ya va en su propio campo. */
export function horarioSinEdad(horario: string, edad: string | null): string {
  const text = horario.trim();
  const prefix = edad?.trim();
  return prefix && text.startsWith(prefix) ? text.slice(prefix.length).trim() || text : text;
}

/**
 * Código de la oferta del Generador: LÍNEA-CURSO-MODALIDAD-MMAA (CAC-ORLI-P-0127).
 * La sede «Virtual» es modalidad V; el resto, presencial. Sin código de curso o de línea, no hay código.
 */
export function ofertaCodigo(input: {
  linea: string | null | undefined; curso: string | null | undefined; sedeSlug: string | null | undefined; fechaInicio: Date;
}): string | null {
  if (!input.linea || !input.curso) return null;
  const modalidad = input.sedeSlug === 'virtual' ? 'V' : 'P';
  const mmaa = `${String(input.fechaInicio.getUTCMonth() + 1).padStart(2, '0')}${String(input.fechaInicio.getUTCFullYear() % 100).padStart(2, '0')}`;
  return `${input.linea}-${input.curso}-${modalidad}-${mmaa}`;
}

/** Cursos de Arte vigentes: sin períodos de EP ni áreas que no son cursos. */
export const SIGE_OFERTAS_SQL = `
SELECT p.id, cur.id AS cursoId, cur.nombre AS curso, s.id AS sedeId, s.nombre AS sede, per.nombre AS periodo,
  p.edadDescripcion AS edad, p.nombre AS horario, d.nombreCompleto AS docente,
  p.fechaInicio, p.fechaFin, p.matriculados, p.cupos
FROM programacion p
INNER JOIN curso cur ON p.curso_id = cur.id
INNER JOIN areaacademica ar ON cur.areaacademica_id = ar.id
INNER JOIN periodo per ON p.periodo_id = per.id
LEFT JOIN docente d ON p.docente_id = d.id
LEFT JOIN sede s ON p.sede_id = s.id
WHERE p.estado = 1 AND p.fechaFin >= CURDATE() AND per.nombre NOT LIKE '%EP'
  AND ar.nombre NOT IN ('Cursos de Extensión profesional', 'Promociones y descuentos', 'Varios - Congelamiento',
    'Devoluciones', 'Traslados', 'Reserva de aulas', 'Prueba')`;
