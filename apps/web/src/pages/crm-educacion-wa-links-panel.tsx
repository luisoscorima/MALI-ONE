import { useEffect, useState } from 'react';
import { AlertBanner, EmptyState, TableShellSkeleton } from '@/components/feedback';
import { useToast } from '@/contexts/toast-context';
import { api, type WaLinkSide } from '@/lib/api';
import { Badge, Button, Card } from '@/components/ui';
import { stages } from './crm-educacion-cola-panel';

type Pair = Awaited<ReturnType<typeof api.listCrmEducationWaLinkReview>>[number];

const reasons: Record<Pair['reason'], string> = {
  correo: 'Mismo correo',
  telefono_varios: 'Mismo teléfono, varios registros',
  username_varios: 'Mismo @username, varios registros',
};
const categories: Record<string, string> = { ca: 'Cursos de Arte', ep: 'Extensión Profesional', general: 'General' };

function Side({ title, side }: { title: string; side: WaLinkSide }) {
  return <div className="min-w-0 space-y-0.5 text-sm">
    <p className="text-xs text-muted-foreground">{title}</p>
    <p className="font-medium">{side.name || 'Sin nombre'}</p>
    <p className="text-muted-foreground">{[side.phone, side.username && `@${side.username}`, side.email].filter(Boolean).join(' · ') || 'Sin datos de contacto'}</p>
    <p>{stages[side.stage] ?? side.stage} · {categories[side.category] ?? side.category} · {side.advisor_email ?? 'Sin asesor'}</p>
  </div>;
}

/** Coordinación confirma o descarta los posibles vínculos que no son automáticos. */
export function CrmEducacionWaLinksPanel() {
  const toast = useToast();
  const [pairs, setPairs] = useState<Pair[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    api.listCrmEducationWaLinkReview().then(setPairs)
      .catch(cause => setError(cause instanceof Error ? cause.message : 'No se pudo cargar la revisión.'));
  }, []);

  async function resolve(pair: Pair, link: boolean) {
    const key = `${pair.one.id}:${pair.wa.id}`;
    setBusy(key);
    try {
      const body = { opportunity_id: pair.one.id, wa_cycle_id: pair.wa.id };
      await (link ? api.confirmCrmEducationWaLink(body) : api.dismissCrmEducationWaLink(body));
      // Al vincular, los demás pares de esos mismos registros dejan de aplicar.
      setPairs(current => current?.filter(item => link
        ? item.one.id !== pair.one.id && item.wa.id !== pair.wa.id
        : `${item.one.id}:${item.wa.id}` !== key));
      toast.success(link ? 'Vinculado con mali-whatsapp.' : 'Descartado.');
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo guardar.');
    } finally {
      setBusy('');
    }
  }

  if (error) return <AlertBanner variant="error">{error}</AlertBanner>;
  if (!pairs) return <TableShellSkeleton />;
  return <div className="space-y-3">
    <p className="text-sm text-muted-foreground">
      El mismo lead registrado en ONE y en mali-whatsapp. Los casos claros (mismo teléfono o @username, un registro
      en cada lado y misma categoría) se vinculan solos; estos necesitan tu confirmación.
    </p>
    {pairs.length === 0
      ? <EmptyState title="Sin vínculos por revisar" description="No hay posibles duplicados pendientes." />
      : pairs.map(pair => {
        const key = `${pair.one.id}:${pair.wa.id}`;
        return <Card key={key} className="grid gap-3 p-4 md:grid-cols-[1fr_1fr_auto] md:items-center">
          <div className="md:col-span-3"><Badge variant="outline">{reasons[pair.reason]}</Badge></div>
          <Side title="MALI ONE" side={pair.one} />
          <Side title={`mali-whatsapp · Ciclo #${pair.wa.id}`} side={pair.wa} />
          <div className="flex gap-2">
            <Button size="sm" disabled={Boolean(busy)} onClick={() => void resolve(pair, true)}>Vincular</Button>
            <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => void resolve(pair, false)}>Descartar</Button>
          </div>
        </Card>;
      })}
  </div>;
}
