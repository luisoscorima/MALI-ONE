import { useEffect, useState } from 'react';
import { AlertBanner, EmptyState, TableShellSkeleton } from '@/components/feedback';
import { api, type CrmCaptacionReport } from '@/lib/api';
import { Input, Label } from '@/components/ui';

const money = (amount: number) => new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' }).format(amount);
const count = (value: number) => value.toLocaleString('es-PE');
const limaDay = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(date);

/** Leads, ventas y monto por Fuente y Campaña, según la fecha de captación del ciclo. */
export function CrmEducacionReportePanel({ categoria }: { categoria?: string }) {
  const today = limaDay(new Date());
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [report, setReport] = useState<CrmCaptacionReport>();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!from || !to) return;
    let cancelled = false;
    setReport(undefined);
    setError(null);
    void api.getCrmCaptacionReport({ from, to, category: categoria })
      .then(data => { if (!cancelled) setReport(data); })
      .catch(cause => { if (!cancelled) setError(cause instanceof Error ? cause.message : 'No se pudo cargar el reporte.'); });
    return () => { cancelled = true; };
  }, [from, to, categoria]);

  const total = (report?.rows ?? []).reduce((sum, row) => ({
    leads: sum.leads + row.leads, sales: sum.sales + row.sales, amount: sum.amount + row.amount,
  }), { leads: 0, sales: 0, amount: 0 });
  const cell = 'px-3 py-2 text-right tabular-nums';

  return <section className="space-y-3" aria-label="Leads y ventas por Fuente y Campaña">
    <p className="text-sm text-muted-foreground">
      Ciclos cuya captación cae en el rango, por Fuente y Campaña. Venta: el ciclo tiene una venta no anulada; monto: lo acordado en esas ventas.
    </p>
    <div className="flex flex-wrap gap-3">
      <Label className="grid gap-1">Desde<Input type="date" value={from} max={to} onChange={event => setFrom(event.target.value)} /></Label>
      <Label className="grid gap-1">Hasta<Input type="date" value={to} min={from} onChange={event => setTo(event.target.value)} /></Label>
    </div>
    {error ? <AlertBanner variant="error">{error}</AlertBanner>
      : !report ? <TableShellSkeleton rows={6} cols={5} density="compact" />
        : !report.rows.length ? <EmptyState title="Sin leads en el rango" description="Prueba con otras fechas." />
          : <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">Fuente</th>
                  <th scope="col" className="px-3 py-2 font-medium">Campaña</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Leads</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Ventas</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Conversión</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Monto</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map(row => <tr key={`${row.source}|${row.campaign ?? ''}`} className="border-t border-border">
                  <td className="px-3 py-2">{row.source_label}</td>
                  <td className="px-3 py-2 text-muted-foreground">{row.campaign ?? 'Sin campaña'}</td>
                  <td className={cell}>{count(row.leads)}</td>
                  <td className={cell}>{count(row.sales)}</td>
                  <td className={cell}>{row.leads ? `${((row.sales / row.leads) * 100).toFixed(1)} %` : '—'}</td>
                  <td className={cell}>{money(row.amount)}</td>
                </tr>)}
              </tbody>
              <tfoot className="border-t border-border font-medium">
                <tr>
                  <th scope="row" colSpan={2} className="px-3 py-2 text-left">Total</th>
                  <td className={cell}>{count(total.leads)}</td>
                  <td className={cell}>{count(total.sales)}</td>
                  <td className={cell}>{total.leads ? `${((total.sales / total.leads) * 100).toFixed(1)} %` : '—'}</td>
                  <td className={cell}>{money(total.amount)}</td>
                </tr>
              </tfoot>
            </table>
          </div>}
  </section>;
}
