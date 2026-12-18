import type { CrmEducationDuplicate } from './api';

type Cycle = CrmEducationDuplicate['persons'][number]['cycles'][number];

/** Programas donde hay que elegir asesor si estos ciclos quedan abiertos juntos: uno por programa, que pueda atenderlos todos. */
export const advisorChoices = (staying: Cycle[]) => [...new Set(staying.map(cycle => cycle.category))].flatMap(category => {
  const cycles = staying.filter(cycle => cycle.category === category);
  const owners = [...new Set(cycles.flatMap(cycle => cycle.advisor_email?.toLowerCase() ?? []))];
  const eligible = cycles[0].eligible.filter(email => cycles.every(cycle => cycle.eligible.includes(email)));
  const settled = owners.length === 0
    || (owners.length === 1 && (cycles.every(cycle => cycle.advisor_email) || eligible.includes(owners[0])));
  return settled ? [] : [{ category, cycles, owners, eligible: [...eligible].sort((a, b) => Number(owners.includes(b)) - Number(owners.includes(a))) }];
});

/** Unir varias a la vez: queda la ficha más antigua, no se cierra ningún ciclo y sigue el asesor del ciclo más reciente. */
export function mergePlan(item: CrmEducationDuplicate) {
  const open = item.persons.flatMap(person => person.cycles).filter(cycle => !cycle.closed);
  if (open.some(cycle => cycle.payment)) return { blocked: 'Con pago, se decide uno por uno' };
  const advisors = advisorChoices(open).map(({ category, cycles, eligible }) => {
    const latest = cycles.filter(cycle => cycle.advisor_email).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
    const email = latest.advisor_email!.toLowerCase();
    return { category, email: eligible.includes(email) ? email : '' };
  });
  if (advisors.some(row => !row.email)) return { blocked: 'Su último asesor no puede atender todos los ciclos: se decide uno por uno' };
  return { keep: item.persons[0], other: item.persons[1], advisors };
}

const count = (total: number, one: string, many: string) => `${total} ${total === 1 ? one : many}`;
const RISK = 'Riesgo: después no se puede separar desde ONE. Si son personas distintas, sus cursos, pagos y chats quedan mezclados en una sola ficha.';

/** Lo que se confirma antes de unir dos fichas. */
export function mergeSummary(item: CrmEducationDuplicate, keepId: string, closing: Set<string>, advisors: Array<{ category: string; email: string }>) {
  const keep = item.persons.find(person => person.id === keepId)!;
  const other = item.persons.find(person => person.id !== keepId)!;
  const closed = item.persons.flatMap(person => person.cycles).filter(cycle => closing.has(cycle.id));
  return [
    `• Queda la ficha de ${keep.name}.`,
    `• Pasa a ella todo lo de ${other.name}: ${count(other.cycles.length, 'ciclo', 'ciclos')} y ${
      count(other.conversations.length, 'chat', 'chats')}, con sus alumnos y pagos.`,
    closed.length ? `• Se ${closed.length === 1 ? 'cierra' : 'cierran'} como duplicado: ${closed.map(cycle =>
      [cycle.wa_cycle_id && `#${cycle.wa_cycle_id}`, cycle.category.toUpperCase(), cycle.interest, cycle.advisor_email].filter(Boolean).join(' · ')).join('; ')}.`
      : '• No se cierra ningún ciclo.',
    ...advisors.map(row => `• ${row.category.toUpperCase()} queda con ${row.email}.`),
    '',
    ...(item.shared.length ? [] : ['Ojo: estas fichas no comparten teléfono, correo ni documento.']),
    ...(item.shared.join() === 'correo' ? ['Ojo: solo comparten el correo. Puede ser una pareja o un familiar.'] : []),
    RISK,
  ].join('\n');
}

/** Lo que se confirma antes de unir varios pares; solo recibe los que se van a unir. */
export function mergeBatchSummary(items: CrmEducationDuplicate[]) {
  const moved = items.reduce((sum, item) => sum + item.persons[1].cycles.length, 0);
  const changed = items.filter(item => mergePlan(item).advisors?.length).length;
  const onlyMail = items.filter(item => item.shared.join() === 'correo').length;
  return [
    `• En cada par queda la ficha más antigua y recibe todo lo de la otra: ${count(moved, 'ciclo', 'ciclos')} en total, con sus chats, alumnos y pagos.`,
    '• No se cierra ningún ciclo.',
    changed ? `• En ${count(changed, 'par', 'pares')} había asesores distintos: sigue el del ciclo más reciente.` : '• Nadie cambia de asesor.',
    '',
    ...(onlyMail ? [`Ojo: ${count(onlyMail, 'par solo comparte', 'pares solo comparten')} el correo. Puede ser una pareja o un familiar.`] : []),
    RISK,
  ].join('\n');
}
