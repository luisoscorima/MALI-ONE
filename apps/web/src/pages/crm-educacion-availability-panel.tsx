import { useEffect, useMemo, useState } from 'react';
import { AlertBanner } from '@/components/feedback';
import { useToast } from '@/contexts/toast-context';
import { api } from '@/lib/api';
import { Button, Label } from '@/components/ui';

type Grid = Awaited<ReturnType<typeof api.getCrmEducationAvailability>>;

const dayLabel = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima', weekday: 'short', day: 'numeric', month: 'short',
});

function formatDay(dayKey: string) {
  return dayLabel.format(new Date(`${dayKey}T12:00:00-05:00`));
}

/** Coordinador: marca quién está disponible en los próximos días (reparto + cobertura). */
export function CrmEducacionAvailabilityPanel() {
  const toast = useToast();
  const [grid, setGrid] = useState<Grid>();
  const [draft, setDraft] = useState<Record<string, Record<string, boolean>>>({});
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    void Promise.all([
      api.getCrmEducationAvailability(),
      api.listCrmEducationAdvisors().catch(() => [] as Awaited<ReturnType<typeof api.listCrmEducationAdvisors>>),
    ]).then(([availability, advisors]) => {
      if (!alive) return;
      setGrid(availability);
      setDraft(Object.fromEntries(availability.advisors.map((a) => [a.email, { ...a.days }])));
      setNames(new Map(advisors.map((a) => [a.email.toLowerCase(), a.name || a.email])));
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
