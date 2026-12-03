import { useEffect, useId, useRef, useState } from 'react';
import type { EmailDeliveryQuotaDto } from '@mali-one/shared';
import { Gauge } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover';
import { api } from '@/lib/api';

const numbers = new Intl.NumberFormat('es-PE');
const dateTime = new Intl.DateTimeFormat('es-PE', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Lima',
});

type QuotaState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; quota: EmailDeliveryQuotaDto };

export function SesQuotaButton() {
  const titleId = useId();
  const contentRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<QuotaState>({ status: 'loading' });

  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    void api.getEmailDeliveryQuota(request.signal).then(
      (quota) => {
        if (!request.signal.aborted) setState({ status: 'ready', quota });
      },
      () => {
        if (!request.signal.aborted) setState({ status: 'error' });
      },
    );
    return () => request.abort();
  }, [open, retry]);

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) setState({ status: 'loading' });
        setOpen(nextOpen);
      }}
    >
      <PopoverTrigger asChild>
        <Button type="button" variant="outline">
          <Gauge className="size-4" aria-hidden /> Cuota SES
        </Button>
      </PopoverTrigger>
      <PopoverContent
        ref={contentRef}
        align="end"
        aria-labelledby={titleId}
        className="w-72 max-w-[var(--radix-popover-content-available-width)] gap-3 p-4"
      >
        <PopoverHeader>
          <PopoverTitle id={titleId}>Cuota SES</PopoverTitle>
          <PopoverDescription>Últimas 24 horas</PopoverDescription>
        </PopoverHeader>

        {state.status === 'loading' ? (
          <p role="status" className="text-sm text-muted-foreground">
            Consultando la cuota…
          </p>
        ) : state.status === 'error' ? (
          <div className="space-y-2">
            <p role="alert">No se pudo consultar la cuota.</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                contentRef.current?.focus();
                setState({ status: 'loading' });
                setRetry((attempt) => attempt + 1);
              }}
            >
              Reintentar
            </Button>
          </div>
        ) : (
          <>
            <div className="space-y-2">
              <p className="font-medium tabular-nums">
                {numbers.format(state.quota.used)} de {numbers.format(state.quota.limit)} usados
              </p>
              <progress
                aria-label="Uso estimado de la cuota SES"
                aria-valuetext={`${numbers.format(state.quota.used)} de ${numbers.format(state.quota.limit)} envíos usados`}
                className="block h-2 w-full appearance-none overflow-hidden rounded-full bg-muted [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary"
                max={state.quota.limit}
                value={Math.min(state.quota.used, state.quota.limit)}
              />
              <dl className="flex justify-between gap-3 text-sm">
                <dt>Cupo disponible estimado</dt>
                <dd className="font-semibold tabular-nums">{numbers.format(state.quota.remaining)}</dd>
              </dl>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Estimación basada en los envíos de campañas registrados por MALI ONE.
              <br />
              Actualizado el <time dateTime={state.quota.measuredAt}>{dateTime.format(new Date(state.quota.measuredAt))}</time> · Lima
            </p>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
