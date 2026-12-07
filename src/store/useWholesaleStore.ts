import { create } from 'zustand';
import {
  DEFAULT_WHOLESALE_CONFIG,
  sanitizeWholesaleConfig,
  type WholesaleConfig,
} from '../../shared/wholesalePricing';

interface WholesaleState {
  config: WholesaleConfig;
  loaded: boolean;
  loading: boolean;
  fetchConfig: (force?: boolean) => Promise<WholesaleConfig>;
  setConfig: (config: WholesaleConfig) => void;
}

let inFlightPromise: Promise<WholesaleConfig> | null = null;

export const useWholesaleStore = create<WholesaleState>((set, get) => ({
  config: DEFAULT_WHOLESALE_CONFIG,
  loaded: false,
  loading: false,

  setConfig: (config) => set({ config: sanitizeWholesaleConfig(config), loaded: true }),

  fetchConfig: async (force = false) => {
    const state = get();
    if (state.loaded && !force) return state.config;
    if (inFlightPromise && !force) return inFlightPromise;

    set({ loading: true });
    inFlightPromise = (async () => {
      try {
        const res = await fetch('/api/wholesale/settings', {
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        if (!text.trim().startsWith('{')) throw new Error('Non-JSON response');
        const json = JSON.parse(text) as { config?: Partial<WholesaleConfig> };
        const next = sanitizeWholesaleConfig(json.config);
        set({ config: next, loaded: true, loading: false });
        return next;
      } catch {
        set({ loaded: true, loading: false });
        return get().config;
      } finally {
        inFlightPromise = null;
      }
    })();

    return inFlightPromise;
  },
}));
