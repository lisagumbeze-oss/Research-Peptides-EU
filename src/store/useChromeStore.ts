import { create } from 'zustand';

type ChromeState = {
  cookieBannerOpen: boolean;
  setCookieBannerOpen: (open: boolean) => void;
  filterDrawerOpen: boolean;
  setFilterDrawerOpen: (open: boolean) => void;
  ageGateOpen: boolean;
  setAgeGateOpen: (open: boolean) => void;
  stickyBuyBarOpen: boolean;
  setStickyBuyBarOpen: (open: boolean) => void;
};

/** Shared chrome flags so fixed overlays (dock, sticky buy bar, toasts, drawers) never collide. */
export const useChromeStore = create<ChromeState>((set) => ({
  cookieBannerOpen: false,
  setCookieBannerOpen: (open) => set({ cookieBannerOpen: open }),
  filterDrawerOpen: false,
  setFilterDrawerOpen: (open) => set({ filterDrawerOpen: open }),
  ageGateOpen: false,
  setAgeGateOpen: (open) => set({ ageGateOpen: open }),
  stickyBuyBarOpen: false,
  setStickyBuyBarOpen: (open) => set({ stickyBuyBarOpen: open }),
}));
