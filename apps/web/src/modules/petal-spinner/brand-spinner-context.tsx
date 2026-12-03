import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  BRAND_SPINNER_DEFAULTS,
  type BrandSpinnerConfigDto,
} from '@mali-one/shared';
import { api } from '@/lib/api';
import {
  applyBrandSpinnerConfig,
  normalizeBrandSpinnerConfig,
} from './apply-brand-spinner';

type BrandSpinnerContextValue = {
  config: BrandSpinnerConfigDto;
  loading: boolean;
  saving: boolean;
  refresh: () => Promise<void>;
  save: (next: BrandSpinnerConfigDto) => Promise<BrandSpinnerConfigDto>;
  setLocal: (next: BrandSpinnerConfigDto) => void;
};

const BrandSpinnerContext = createContext<BrandSpinnerContextValue | null>(null);

export function BrandSpinnerProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<BrandSpinnerConfigDto>(BRAND_SPINNER_DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const setLocal = useCallback((next: BrandSpinnerConfigDto) => {
    const normalized = normalizeBrandSpinnerConfig(next);
    setConfig(normalized);
    applyBrandSpinnerConfig(normalized);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const remote = await api.getBrandSpinnerConfig();
      setLocal(remote);
    } catch {
      applyBrandSpinnerConfig(BRAND_SPINNER_DEFAULTS);
    } finally {
      setLoading(false);
    }
  }, [setLocal]);

  const save = useCallback(
    async (next: BrandSpinnerConfigDto) => {
      setSaving(true);
      try {
        const saved = await api.updateBrandSpinnerConfig(
          normalizeBrandSpinnerConfig(next),
        );
        setLocal(saved);
        return saved;
      } finally {
        setSaving(false);
      }
    },
    [setLocal],
  );

  useEffect(() => {
    applyBrandSpinnerConfig(BRAND_SPINNER_DEFAULTS);
    void refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({ config, loading, saving, refresh, save, setLocal }),
    [config, loading, saving, refresh, save, setLocal],
  );

  return (
    <BrandSpinnerContext.Provider value={value}>
      {children}
    </BrandSpinnerContext.Provider>
  );
}

export function useBrandSpinner() {
  const ctx = useContext(BrandSpinnerContext);
  if (!ctx) {
    throw new Error('useBrandSpinner debe usarse dentro de BrandSpinnerProvider');
  }
  return ctx;
}

/** Optional hook when the provider may be absent (tests / isolated previews). */
export function useBrandSpinnerOptional(): BrandSpinnerContextValue | null {
  return useContext(BrandSpinnerContext);
}
