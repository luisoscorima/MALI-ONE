import { MALI_MARK_URL } from '@/components/mali-logo';
import { cn } from '@/lib/utils';
import { useBrandSpinnerOptional } from './brand-spinner-context';
import {
  PetalSpinner,
  type BrandBackdrop,
  type PetalSpinnerProps,
} from './petal-spinner';

export type BrandLoadingProps = {
  title?: string;
  hint?: string;
  className?: string;
  logoClassName?: string;
  /** Preset backdrop. Defaults to the global brand spinner config. */
  backdrop?: BrandBackdrop;
  /** Optional raw CSS background (overrides `backdrop`). */
  background?: string;
  /** Overrides globales; si se omiten, usa la config de MALI ONE. */
  spinner?: Pick<PetalSpinnerProps, 'size' | 'color' | 'speed'>;
};

/** Full-bleed brand wait state: static MALI mark + petal spinner. */
export function BrandLoading({
  title,
  hint,
  className,
  logoClassName,
  backdrop,
  background,
  spinner,
}: BrandLoadingProps) {
  const global = useBrandSpinnerOptional()?.config;
  const resolvedBackdrop = backdrop ?? global?.backdrop ?? 'aurora';
  const label = title ?? hint ?? 'Cargando';
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-6 px-6 text-white',
        !background &&
          (resolvedBackdrop === 'solid'
            ? 'mali-brand-backdrop-solid'
            : 'mali-brand-backdrop-aurora'),
        className,
      )}
      style={background ? { background } : undefined}
      role="status"
      aria-label={label}
    >
      <img
        src={MALI_MARK_URL}
        alt="MALI"
        width={96}
        height={96}
        decoding="async"
        className={cn('size-24', logoClassName)}
      />
      <PetalSpinner
        size={spinner?.size}
        color={spinner?.color}
        speed={spinner?.speed}
        decorative
      />
      {title ? (
        <p className="max-w-[80vw] text-center text-lg font-medium tracking-wide">
          {title}
        </p>
      ) : null}
      {hint ? (
        <p className="max-w-[80vw] text-center text-sm tracking-wide text-white/70">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
