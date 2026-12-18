import { useEffect, useState } from 'react';
import { Button, Card } from '@/components/ui';
import { useAuth } from '@/contexts/auth-context';
import { api } from '@/lib/api';
import type { TreasurySourceDto } from '@mali-one/shared';

const errors: Record<string, string> = {
  intervention: 'El banco no confirmó el ingreso. Revisa si solicita otra verificación o cambió el teclado antes de volver a intentar.',
  database: 'No se pudo guardar la cuenta. Se conservaron las anteriores.',
  timeout: 'La sincronización excedió el tiempo disponible.',
  vault: 'Revisa la conexión a Vaultwarden, el elemento BCP, su URL y los datos de acceso.',
  sesion: 'Queda un minuto o menos, o se perdió el contador. Vuelve a iniciar sesión.',
  cuentas: 'No se identificaron las cinco cuentas del MALI. Revisa la empresa y los permisos.',
  tabla: 'La tabla cambió o faltan movimientos.',
  fila: 'Hay un movimiento con formato desconocido.',
  portal: 'No se pudo completar la consulta. Revisa la sesión y el acceso a Resumen de Cuentas.',
};

export function BcpSync({ source }: { source: TreasurySourceDto }) {
  const { user } = useAuth();
  const [job, setJob] = useState<Awaited<ReturnType<typeof api.bcpSync>>>();
  const [data, setData] = useState<Awaited<ReturnType<typeof api.bcpRows>>>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [loading, setLoading] = useState(false);
  const admin = user?.role === 'admin';

  useEffect(() => {
    if (!admin || busy) return;
    let stopped = false;
    let timer: number;
    async function refresh() {
      try {
        const status = await api.bcpSync(source.id);
        if (stopped) return;
        setJob(status);
        setError('');
        if (status.running) timer = window.setTimeout(refresh, 1000);
        else {
          const saved = await api.bcpRows(source.id);
          if (!stopped) setData(saved);
        }
      } catch (e) {
        if (!stopped) {
          setError((e as Error).message);
          setData(undefined);
          timer = window.setTimeout(refresh, 10000);
        }
      }
    }
    void refresh();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [admin, busy, user?.id, source.id]);

  async function start() {
    setBusy(true);
    setActionError('');
    try { setJob(await api.bcpSync(source.id, true)); }
    catch (e) { setActionError((e as Error).message); }
    finally { setBusy(false); }
  }

  if (!admin) return <p>Solo los administradores pueden sincronizar BCP en este equipo.</p>;
  const seconds = Math.max(0, Math.ceil(((job?.expires ?? 0) - Date.now()) / 1000));
  return <Card className="gap-4 p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="font-semibold">Telecrédito · 5 cuentas del MALI</h3>
      <Button disabled={!source.active || busy || job?.running || !job} onClick={start}>Sincronizar BCP</Button>
    </div>
    <p className="text-sm text-muted-foreground">
      {job?.server ? (source.vaultItemId ? 'El servidor inicia sesión con Vaultwarden y guarda cada cuenta en PostgreSQL.' :
        'Vincula el elemento de Vaultwarden en Editar fuente para sincronizar.') :
        'Confirma el ingreso en Edge y deja la ventana abierta.'} Se consultan los movimientos
      visibles del día o los últimos 20 históricos por cuenta. No cubre el historial completo.
    </p>
    {job && <div role="status" className="text-sm">
      {job.running && !job.expires ? 'Esperando el ingreso a Telecrédito…' :
        <>{job.done}/5 cuentas · {job.added} movimientos nuevos</>}
      {job.running && job.expires && <> · Sesión estimada {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</>}
    </div>}
    {(actionError || error || job?.error) && <p role="alert" className="text-sm text-destructive">{actionError || error || errors[job!.error!]}</p>}
    {data && Object.keys(data.accounts).length > 0 && <>
      <ul className="text-sm">{Object.values(data.accounts).map(a =>
        <li key={a.currency + a.suffix}>••{a.suffix} · {a.currency} · {a.count} filas en la consulta del {new Date(a.at).toLocaleString('es-PE')}</li>)}</ul>
      <div className="max-h-96 overflow-auto">
        <table className="w-full whitespace-nowrap text-left text-sm">
          <caption className="text-left">{data.rows.length} movimientos visibles</caption>
          <thead className="sticky top-0 bg-background"><tr>
            {['Cuenta','Fecha','Valuta','Descripción','Operación','Monto','Agencia'].map(h => <th className="p-2" key={h}>{h}</th>)}
          </tr></thead>
          <tbody>{(job?.server ? data.rows : data.rows.slice().reverse()).map(r => <tr className="border-t" key={r.id}>
            <td className="p-2">••{r.account} · {r.currency}</td><td>{r.date}</td><td>{r.valueDate}</td>
            <td>{r.description}</td><td>{r.operation}</td><td>{r.amount}</td><td>{r.agency}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {data.next && <Button disabled={loading || busy || job?.running} onClick={async () => {
        setLoading(true);
        try {
          const page = await api.bcpRows(source.id, data.next!);
          setData({ ...page, rows: [...data.rows, ...page.rows] });
        } catch (e) { setActionError((e as Error).message); }
        finally { setLoading(false); }
      }}>Ver más movimientos</Button>}
    </>}
  </Card>;
}
