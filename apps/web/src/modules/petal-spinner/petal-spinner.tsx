import type { CSSProperties } from 'react';
import {
  BRAND_SPINNER_DEFAULTS,
  type BrandSpinnerBackdrop,
} from '@mali-one/shared';
import { cn } from '@/lib/utils';
import './petal-spinner.css';

export const PETAL_SPINNER_DEFAULTS = {
  size: BRAND_SPINNER_DEFAULTS.size,
  color: BRAND_SPINNER_DEFAULTS.color,
  speed: BRAND_SPINNER_DEFAULTS.speed,
  backdrop: BRAND_SPINNER_DEFAULTS.backdrop,
} as const;

export type BrandBackdrop = BrandSpinnerBackdrop;

export const BRAND_BACKDROP_OPTIONS: {
  id: BrandBackdrop;
  label: string;
}[] = [
  { id: 'aurora', label: 'Aurora' },
  { id: 'solid', label: 'Negro sólido' },
];

export const BRAND_AURORA_BACKGROUND =
  'radial-gradient(ellipse at 25% 10%, #063710 0%, transparent 46%), radial-gradient(ellipse at 79% 67%, #005d38 0%, transparent 16%), radial-gradient(ellipse at 25% 100%, #00402a 0%, transparent 23%), #080b13';

export const PETAL_SPINNER_SWATCHES = [
  { color: '#c3c8bf', label: 'Gris claro' },
  { color: '#ffffff', label: 'Blanco' },
  { color: '#22c55e', label: 'Verde' },
  { color: '#38bdf8', label: 'Celeste' },
  { color: '#a78bfa', label: 'Morado' },
  { color: '#f59e0b', label: 'Ámbar' },
  { color: '#ef4444', label: 'Rojo' },
] as const;

export type PetalSpinnerProps = {
  size?: number;
  color?: string;
  /** Cycle duration in seconds. */
  speed?: number;
  className?: string;
  label?: string;
  /** When true, omit status semantics (parent already announces loading). */
  decorative?: boolean;
};

export function petalSpinnerCssVars({
  size = PETAL_SPINNER_DEFAULTS.size,
  color = PETAL_SPINNER_DEFAULTS.color,
  speed = PETAL_SPINNER_DEFAULTS.speed,
}: Pick<PetalSpinnerProps, 'size' | 'color' | 'speed'> = {}): CSSProperties {
  return {
    '--size': `${size}px`,
    '--color': color,
    '--speed': `${speed}s`,
  } as CSSProperties;
}

export function formatPetalSpinnerCss({
  size = PETAL_SPINNER_DEFAULTS.size,
  color = PETAL_SPINNER_DEFAULTS.color,
  speed = PETAL_SPINNER_DEFAULTS.speed,
}: Pick<PetalSpinnerProps, 'size' | 'color' | 'speed'> = {}) {
  return `--mali-petal-size: ${size}px;\n--mali-petal-color: ${color};\n--mali-petal-speed: ${speed}s;`;
}

/** CSS petal spinner shared across MALI ONE. Omitting props uses global CSS vars. */
export function PetalSpinner({
  size,
  color,
  speed,
  className,
  label = 'Cargando',
  decorative = false,
}: PetalSpinnerProps) {
  const hasOverride = size != null || color != null || speed != null;
  return (
    <div
      className={cn('mali-petal-spinner', className)}
      style={
        hasOverride
          ? petalSpinnerCssVars({
              size: size ?? PETAL_SPINNER_DEFAULTS.size,
              color: color ?? PETAL_SPINNER_DEFAULTS.color,
              speed: speed ?? PETAL_SPINNER_DEFAULTS.speed,
            })
          : undefined
      }
      {...(decorative
        ? { 'aria-hidden': true as const }
        : { role: 'status' as const, 'aria-label': label })}
    >
      {Array.from({ length: 8 }, (_, index) => (
        <span key={index} style={{ '--i': index } as CSSProperties} />
      ))}
    </div>
  );
}
