import {
  BRAND_SPINNER_DEFAULTS,
  type BrandSpinnerConfigDto,
} from '@mali-one/shared';

export function normalizeBrandSpinnerConfig(
  raw: Partial<BrandSpinnerConfigDto> | null | undefined,
): BrandSpinnerConfigDto {
  const size = Number(raw?.size);
  const speed = Number(raw?.speed);
  const color =
    typeof raw?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color)
      ? raw.color.toLowerCase()
      : BRAND_SPINNER_DEFAULTS.color;
  const backdrop = raw?.backdrop === 'solid' ? 'solid' : 'aurora';
  return {
    size:
      Number.isFinite(size) && size >= 24 && size <= 160
        ? Math.round(size)
        : BRAND_SPINNER_DEFAULTS.size,
    color,
    speed:
      Number.isFinite(speed) && speed >= 0.4 && speed <= 3
        ? Math.round(speed * 10) / 10
        : BRAND_SPINNER_DEFAULTS.speed,
    backdrop,
  };
}

/** Aplica la config global al documento (app + kiosk). */
export function applyBrandSpinnerConfig(config: BrandSpinnerConfigDto) {
  const root = document.documentElement;
  root.style.setProperty('--mali-petal-size', `${config.size}px`);
  root.style.setProperty('--mali-petal-color', config.color);
  root.style.setProperty('--mali-petal-speed', `${config.speed}s`);
  root.dataset.brandBackdrop = config.backdrop;
}
