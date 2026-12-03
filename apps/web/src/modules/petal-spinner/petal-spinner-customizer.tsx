import { useEffect, useMemo, useState } from 'react';
import type { BrandSpinnerConfigDto } from '@mali-one/shared';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { BrandLoading } from './brand-loading';
import { useBrandSpinner } from './brand-spinner-context';
import {
  BRAND_AURORA_BACKGROUND,
  BRAND_BACKDROP_OPTIONS,
  PETAL_SPINNER_SWATCHES,
  formatPetalSpinnerCss,
  type BrandBackdrop,
} from './petal-spinner';

export function PetalSpinnerCustomizer() {
  const { config, loading, saving, save, setLocal } = useBrandSpinner();
  const [draft, setDraft] = useState<BrandSpinnerConfigDto>(config);
  const [feedback, setFeedback] = useState('');
  const [previewOrientation, setPreviewOrientation] = useState<'landscape' | 'portrait'>(
    'landscape',
  );

  useEffect(() => {
    setDraft(config);
  }, [config]);

  const cssConfig = useMemo(() => {
    const spinner = formatPetalSpinnerCss(draft);
    const background =
      draft.backdrop === 'aurora'
        ? `background: ${BRAND_AURORA_BACKGROUND};`
        : 'background: #000;';
    return `${spinner}\n${background}`;
  }, [draft]);

  const updateDraft = (patch: Partial<BrandSpinnerConfigDto>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    setLocal(next);
    setFeedback('');
  };

  const reset = () => {
    setDraft(config);
    setLocal(config);
    setFeedback('Borrador restablecido a la config guardada.');
  };

  const persist = async () => {
    try {
      await save(draft);
      setFeedback('Configuración guardada para todo MALI ONE.');
    } catch {
      setFeedback('No se pudo guardar. Intenta de nuevo.');
    }
  };

  const copyConfig = async () => {
    try {
      await navigator.clipboard.writeText(cssConfig);
      setFeedback('Configuración CSS copiada.');
    } catch {
      setFeedback('No se pudo copiar. Selecciona el texto manualmente.');
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,20rem)] lg:items-stretch">
      <section className="flex min-h-[36rem] flex-col overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <h2 className="text-sm font-medium">Vista previa</h2>
            <p className="text-xs text-muted-foreground">
              {loading ? 'Cargando config global…' : 'Una sola vista a tamaño del panel.'}
            </p>
          </div>
          <div className="flex gap-1" role="group" aria-label="Orientación de vista previa">
            {(['landscape', 'portrait'] as const).map((orientation) => (
              <button
                key={orientation}
                type="button"
                aria-pressed={previewOrientation === orientation}
                onClick={() => setPreviewOrientation(orientation)}
                className={cn(
                  'rounded-md border px-2.5 py-1 text-xs capitalize',
                  previewOrientation === orientation
                    ? 'border-foreground/40 bg-muted'
                    : 'border-border hover:bg-muted/50',
                )}
              >
                {orientation}
              </button>
            ))}
          </div>
        </div>
        <div className="flex min-h-0 flex-1 items-stretch justify-center bg-muted/20">
          <BrandLoading
            className={cn(
              'h-full w-full',
              previewOrientation === 'portrait' && 'max-w-[min(100%,24rem)]',
            )}
            backdrop={draft.backdrop}
            spinner={{
              size: draft.size,
              color: draft.color,
              speed: draft.speed,
            }}
          />
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="mb-4 text-sm font-medium">Personalizador global</h2>
        <div className="grid gap-5">
          <label className="grid gap-2 text-sm">
            <span className="flex justify-between gap-3">
              Tamaño
              <output className="tabular-nums text-muted-foreground" htmlFor="petal-size">
                {draft.size} px
              </output>
            </span>
            <input
              id="petal-size"
              type="range"
              min={24}
              max={160}
              step={4}
              value={draft.size}
              onChange={(event) => updateDraft({ size: Number(event.target.value) })}
              className="w-full accent-primary"
            />
          </label>

          <label className="grid gap-2 text-sm">
            <span className="flex justify-between gap-3">
              Duración del ciclo
              <output className="tabular-nums text-muted-foreground" htmlFor="petal-speed">
                {draft.speed.toFixed(1)} s
              </output>
            </span>
            <input
              id="petal-speed"
              type="range"
              min={0.4}
              max={3}
              step={0.1}
              value={draft.speed}
              onChange={(event) => updateDraft({ speed: Number(event.target.value) })}
              className="w-full accent-primary"
            />
          </label>

          <div className="grid gap-2 text-sm">
            <span>Color del spinner</span>
            <div className="flex flex-wrap items-center gap-2.5" role="group" aria-label="Colores predefinidos">
              {PETAL_SPINNER_SWATCHES.map((swatch) => (
                <button
                  key={swatch.color}
                  type="button"
                  aria-label={swatch.label}
                  aria-pressed={draft.color === swatch.color}
                  onClick={() => updateDraft({ color: swatch.color })}
                  className={cn(
                    'size-8 rounded-full border-[3px] border-card',
                    draft.color === swatch.color &&
                      'outline outline-2 outline-offset-1 outline-foreground/50',
                  )}
                  style={{ background: swatch.color }}
                />
              ))}
              <input
                type="color"
                value={draft.color}
                aria-label="Elegir otro color"
                onChange={(event) => updateDraft({ color: event.target.value })}
                className="size-8 cursor-pointer rounded-md border border-border bg-transparent p-0.5"
              />
            </div>
          </div>

          <div className="grid gap-2 text-sm">
            <span>Fondo</span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Fondos predefinidos">
              {BRAND_BACKDROP_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={draft.backdrop === option.id}
                  onClick={() => updateDraft({ backdrop: option.id as BrandBackdrop })}
                  className={cn(
                    'rounded-md border px-3 py-1.5 text-sm',
                    draft.backdrop === option.id
                      ? 'border-foreground/40 bg-muted'
                      : 'border-border hover:bg-muted/50',
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg border border-border bg-muted/40 p-3 text-xs leading-relaxed">
            {cssConfig}
          </pre>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className="flex-1"
              disabled={saving}
              onClick={() => void persist()}
            >
              {saving ? 'Guardando…' : 'Guardar para todo MALI ONE'}
            </Button>
            <Button type="button" variant="outline" onClick={reset}>
              Descartar
            </Button>
            <Button type="button" variant="outline" onClick={() => void copyConfig()}>
              Copiar CSS
            </Button>
          </div>

          {feedback ? (
            <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
              {feedback}
            </p>
          ) : null}
        </div>
      </section>
    </div>
  );
}
