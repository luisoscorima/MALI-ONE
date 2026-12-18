import { useEffect, useMemo, useState } from 'react';
import { AlertBanner } from '@/components/feedback';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/contexts/toast-context';
import { useConfirm } from '@/hooks/use-confirm';
import { matchesSearch } from '@/lib/crm-educacion-search';
import { api, type CrmEducationMember } from '@/lib/api';
import {
  Button, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui';

type Grid = Awaited<ReturnType<typeof api.getCrmEducationAvailability>>;

const dayLabel = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima', weekday: 'short', day: 'numeric', month: 'short',
});

function formatDay(dayKey: string) {
  return dayLabel.format(new Date(`${dayKey}T12:00:00-05:00`));
}

const ROLES: Record<string, string> = {
  asesor_comercial: 'Asesor', coordinador: 'Coordinador', cajero: 'Cajero',
  supervisor: 'Supervisor', gestor: 'Gestor', analista: 'Analista',
};
const TEAMS = { ca: 'Cursos de Arte', ep: 'Extensión Profesional', ambos: 'Ambos' };
const AREAS: Record<string, string> = { educacion: 'Educación', patronato: 'Patronato', pam: 'PAM', ti: 'TI' };
const CATEGORIES: Record<string, string> = {
  general: 'General', ca: 'CA', ep: 'EP', norte: 'Norte', centro: 'Centro', sur: 'Sur',
};
const WEEK: [number, string][] = [[1, 'Lun'], [2, 'Mar'], [3, 'Mié'], [4, 'Jue'], [5, 'Vie'], [6, 'Sáb'], [0, 'Dom']];

/** Personas de mali-whatsapp: rol y equipo se cambian aquí o allá; lo demás solo se lee. */
export function CrmEducacionAvailabilityPanel({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { user } = useAuth();
  const [data, setData] = useState<Awaited<ReturnType<typeof api.listCrmEducationTeam>>>();
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('all');
  const [saving, setSaving] = useState('');

  useEffect(() => {
    void api.listCrmEducationTeam().then(setData)
      .catch(err => setError(err instanceof Error ? err.message : 'No se pudo cargar el equipo'));
  }, []);

  /** Asesor que deja CA o EP: qué tiene abierto ahí y qué pasará con eso, antes de guardar. */
  async function confirmTeamChange(member: CrmEducationMember, team: 'ca' | 'ep') {
    const leaving = (member.team === 'ambos' ? ['ca', 'ep'] as const : member.team ? [member.team] : []).filter(item => item !== team);
    if (member.role !== 'asesor_comercial' || !leaving.length) return true;
    const count = (stage?: string) => Promise.all(leaving.map(categoria => api.listCrmEducationQueue({
      view: 'all_open', advisor: member.email, categoria, stage, limit: 1, totalsOnly: true,
    }).then(result => result.total))).then(totals => totals.reduce((a, b) => a + b, 0));
    const [open, toContact, promises, payments] = await Promise.all(
      [undefined, 'por_contactar', 'promesa_de_compra', 'pago_reportado'].map(count));
    const names = leaving.map(item => TEAMS[item]).join(' y ');
    const n = (value: number) => value.toLocaleString('es-PE');
    return confirm({
      title: `¿Pasar a ${member.name} a ${TEAMS[team]}?`,
      description: [
        `Deja ${names}. Hoy tiene ahí ${n(open)} lead${open === 1 ? '' : 's'} abierto${open === 1 ? '' : 's'}:`,
        `• ${n(toContact)} por contactar: pasan de inmediato a «Para reasignar».`,
        `• ${n(promises)} promesa${promises === 1 ? '' : 's'} de compra y los demás en curso: los conserva y sigue abriendo sus chats. Si el cliente lleva 3 días sin responder, pasan a «Para reasignar».`,
        `• ${n(payments)} pago${payments === 1 ? '' : 's'} reportado${payments === 1 ? '' : 's'}: los conserva hasta que Caja los revise.`,
        '',
        `Lo que no trabaje se cierra por inactividad con los plazos de siempre (30 días en CA, 60 en EP). No recibe leads nuevos de ${names}.`,
      ].join('\n'),
      confirmLabel: 'Sí, cambiar de equipo',
    });
  }

  async function change(member: CrmEducationMember, next: { role?: string; team?: 'ca' | 'ep' }) {
    setSaving(member.email);
    try {
      if (next.team && !await confirmTeamChange(member, next.team)) return;
      const saved = await api.updateCrmEducationMember(member.email, next);
      setData(current => current && { ...current,
        members: current.members.map(row => row.email === saved.email ? { ...row, ...saved } : row) });
      toast.success(`${saved.name}: cambio guardado en ONE y WhatsApp`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setSaving('');
    }
  }

  if (error) return <AlertBanner variant="error">{error}</AlertBanner>;
  if (!data) return <p className="text-sm text-muted-foreground">Cargando equipo…</p>;
  const rows = data.members.filter(row => matchesSearch([row.name, row.email, ROLES[row.role ?? ''] ?? 'Sin rol',
    ...[row.area, ...row.extra_areas].map(area => AREAS[area] ?? area), ...row.categories.map(id => CATEGORIES[id] ?? id),
    ...row.include_lines], query)
    && (role === 'all' || (row.role ?? 'none') === role));
  const advisors = data.members.filter(row => row.role === 'asesor_comercial');

  return <div className="space-y-6">
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="font-semibold">Equipo, roles y accesos</h3>
          <p className="text-sm text-muted-foreground">
            El rol decide qué ve cada persona: asesor, su bandeja; cajero, Caja; los demás, las tres vistas.
            Rol y equipo quedan iguales en MALI WhatsApp.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Input type="search" className="w-72" value={query} placeholder="Nombre, correo, categoría o línea" aria-label="Buscar persona"
            onChange={event => setQuery(event.target.value)} />
          <Select value={role} onValueChange={setRole}>
            <SelectTrigger className="w-40" aria-label="Filtrar por rol"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos los roles</SelectItem>
              {Object.entries(ROLES).map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
              <SelectItem value="none">Sin rol</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      {data.stale && <AlertBanner variant="error">MALI WhatsApp no respondió: se muestran los últimos datos guardados.</AlertBanner>}
      <div className="max-h-[32rem] overflow-auto rounded-md border">
        <table className="w-full min-w-[960px] text-sm">
          <thead className="sticky top-0 z-10 bg-muted">
            <tr className="border-b text-left">
              {['Persona', 'Rol', 'Equipo', 'Área', 'Categorías', 'Líneas'].map(name =>
                <th key={name} className="px-3 py-2 font-medium">{name}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map(row => {
              const locked = !canManage || !row.editable || row.email === user?.email.toLowerCase() || Boolean(saving);
              return <tr key={row.email} className="border-b align-top last:border-0">
                <td className="px-3 py-2"><p className="font-medium">{row.name}</p>
                  <p className="text-xs text-muted-foreground">{row.email}</p></td>
                <td className="px-3 py-2">{row.role === 'master' ? 'Master (TI)'
                  : !row.editable ? (ROLES[row.role ?? ''] ?? 'Sin rol')
                  : <Select value={row.role ?? ''} disabled={locked} onValueChange={value => void change(row, { role: value })}>
                    <SelectTrigger className="w-36" aria-label={`Rol de ${row.name}`}><SelectValue placeholder="Sin rol" /></SelectTrigger>
                    <SelectContent>{Object.entries(ROLES).map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}</SelectContent>
                  </Select>}</td>
                <td className="px-3 py-2">{!row.editable ? '—'
                  : <Select value={row.team ?? ''} disabled={locked}
                    onValueChange={value => { if (value === 'ca' || value === 'ep') void change(row, { team: value }); }}>
                    <SelectTrigger className="w-48" aria-label={`Equipo de ${row.name}`}><SelectValue placeholder="Sin equipo" /></SelectTrigger>
                    <SelectContent>{Object.entries(TEAMS).filter(([id]) => id !== 'ambos' || row.team === 'ambos').map(([id, name]) =>
                      <SelectItem key={id} value={id} disabled={id === 'ambos'}>{name}</SelectItem>)}</SelectContent>
                  </Select>}</td>
                <td className="px-3 py-2">{[row.area, ...row.extra_areas].map(area => AREAS[area] ?? area).join(', ')}</td>
                <td className="px-3 py-2">{row.categories.map(id => CATEGORIES[id] ?? id).join(', ') || '—'}</td>
                <td className="px-3 py-2">{row.include_lines.length ? `Solo ${row.include_lines.join(', ')}`
                  : row.exclude_lines.length ? `Todas menos ${row.exclude_lines.join(', ')}` : 'Todas'}</td>
              </tr>;
            })}
          </tbody>
        </table>
        {!rows.length && <p className="p-4 text-sm text-muted-foreground">Nadie coincide con la búsqueda.</p>}
      </div>
    </section>
    <section className="space-y-3">
      <div>
        <h3 className="font-semibold">Horario semanal</h3>
        <p className="text-sm text-muted-foreground">El día de descanso no entra al reparto. Quien no tiene horario cuenta como disponible.</p>
      </div>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full min-w-[960px] text-sm">
          <thead><tr className="border-b bg-muted/40 text-left">
            <th className="px-3 py-2 font-medium">Asesor</th>
            {WEEK.map(([id, name]) => <th key={id} className="px-2 py-2 font-medium">{name}</th>)}
            <th className="px-2 py-2 font-medium">Almuerzo</th>
          </tr></thead>
          <tbody>{advisors.filter(row => row.shifts.length).map(row => <tr key={row.email} className="border-b last:border-0">
            <td className="whitespace-nowrap px-3 py-2">{row.name}</td>
            {WEEK.map(([id]) => {
              const shift = row.shifts.find(item => item.weekday === id);
              return <td key={id} className="whitespace-nowrap px-2 py-2">{shift
                ? <>{shift.start}–{shift.end}{shift.remote && <span className="block text-xs text-muted-foreground">Remoto</span>}</>
                : <span className="text-muted-foreground">Descanso</span>}</td>;
            })}
            <td className="whitespace-nowrap px-2 py-2">{row.shifts[0].lunch_start ? `${row.shifts[0].lunch_start}–${row.shifts[0].lunch_end}` : '—'}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>
    {/* Al cambiar roles cambia quién es asesor: la cuadrícula se vuelve a pedir. */}
    <AvailabilityGrid key={advisors.map(row => row.email).join()} names={new Map(advisors.map(row => [row.email, row.name]))} />
  </div>;
}

/** Marca quién está disponible en los próximos días (reparto + cobertura). */
function AvailabilityGrid({ names }: { names: Map<string, string> }) {
  const toast = useToast();
  const [grid, setGrid] = useState<Grid>();
  const [draft, setDraft] = useState<Record<string, Record<string, boolean>>>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    void api.getCrmEducationAvailability().then(availability => {
      if (!alive) return;
      setGrid(availability);
      setDraft(Object.fromEntries(availability.advisors.map((a) => [a.email, { ...a.days }])));
    }).catch((err) => {
      if (alive) setError(err instanceof Error ? err.message : 'No se pudo cargar la disponibilidad');
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  const dirty = useMemo(() => {
    if (!grid) return [] as Array<{ advisor_email: string; day_key: string; available: boolean }>;
    const changes: Array<{ advisor_email: string; day_key: string; available: boolean }> = [];
    for (const row of grid.advisors) {
      for (const day of grid.day_keys) {
        const next = draft[row.email]?.[day];
        if (next === undefined || next === row.days[day]) continue;
        changes.push({ advisor_email: row.email, day_key: day, available: next });
      }
    }
    return changes;
  }, [draft, grid]);

  async function save() {
    if (!dirty.length) return;
    setSaving(true);
    try {
      await api.setCrmEducationAvailability(dirty);
      setGrid((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          advisors: prev.advisors.map((a) => ({
            ...a,
            days: { ...a.days, ...(draft[a.email] ?? {}) },
          })),
        };
      });
      toast.success('Disponibilidad guardada');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="text-sm text-muted-foreground">Cargando disponibilidad…</p>;
  if (error) return <AlertBanner variant="error">{error}</AlertBanner>;
  if (!grid?.day_keys.length) return <p className="text-sm text-muted-foreground">Sin asesores para programar.</p>;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="font-semibold">Disponibilidad de asesores</h3>
          <p className="text-sm text-muted-foreground">
            Desmarca los días de descanso, permiso o vacaciones. Esos asesores no entran al reparto
            y, si llega un mensaje, otro disponible cubre el chat sin quitar al titular.
          </p>
        </div>
        <Button disabled={!dirty.length || saving} onClick={() => void save()}>
          {saving ? 'Guardando…' : dirty.length ? `Guardar (${dirty.length})` : 'Sin cambios'}
        </Button>
      </div>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b bg-muted/40 text-left">
              <th className="sticky left-0 bg-muted/40 px-3 py-2 font-medium">Asesor</th>
              {grid.day_keys.map((day) => (
                <th key={day} className="px-2 py-2 text-center font-medium whitespace-nowrap">
                  <Label className="text-xs font-medium">{formatDay(day)}</Label>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.advisors.map((advisor) => (
              <tr key={advisor.email} className="border-b last:border-0">
                <td className="sticky left-0 bg-background px-3 py-2 whitespace-nowrap">
                  {names.get(advisor.email) ?? advisor.email}
                </td>
                {grid.day_keys.map((day) => {
                  const checked = draft[advisor.email]?.[day] !== false;
                  return (
                    <td key={day} className="px-2 py-2 text-center">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={checked}
                        aria-label={`${advisor.email} ${day}`}
                        onChange={(event) => {
                          const available = event.target.checked;
                          setDraft((prev) => ({
                            ...prev,
                            [advisor.email]: { ...prev[advisor.email], [day]: available },
                          }));
                        }}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
