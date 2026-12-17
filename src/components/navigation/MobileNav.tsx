import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { supabase } from '../../supabase';
import { primaryNav, researchTools } from '../../navigation/config';
import { LocaleLink } from '../../i18n/LocaleLink';
import { Button } from '../../design-system';
import { overlayMotion, slideFromRightMotion } from '../../design-system/motion';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import LanguageSwitcher from './LanguageSwitcher';
import { cn } from '../../lib/utils';
import { categoryPath } from '../../lib/categoryUrl';
import { localizedCategoryName } from '../../lib/localizedCategory';
import type { LocaleCode } from '../../i18n/locales';
import { trackWholesaleEvent } from '../../lib/analytics';
import { ACTIVE_SEASONAL_CAMPAIGN, isCampaignLive } from '../../../shared/seasonalPromo';

type MobileNavProps = {
  open: boolean;
  onClose: () => void;
  user: { id: string } | null;
  isAdmin?: boolean;
  onLogin: () => void;
  onLogout: () => void;
  onOpenSearch: () => void;
};

type CategoryRow = { id: string; name: string; slug: string };

export default function MobileNav({
  open,
  onClose,
  user,
  isAdmin,
  onLogin,
  onLogout,
  onOpenSearch,
}: MobileNavProps) {
  const { t } = useTranslation('common');
  const { t: tNav, i18n } = useTranslation('nav');
  const locale = i18n.language as LocaleCode;
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [shopExpanded, setShopExpanded] = useState(true);
  const reduceMotion = useReducedMotion();
  const panelRef = useRef<HTMLElement>(null);
  useFocusTrap(open, panelRef, onClose);
  const overlay = overlayMotion(Boolean(reduceMotion));
  const panel = slideFromRightMotion(Boolean(reduceMotion));

  useEffect(() => {
    if (!open) return;
    supabase
      .from('categories')
      .select('id, name, slug')
      .then(({ data }) => {
        if (data) setCategories(data);
      });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const linkClass =
    'block px-3 py-2.5 rounded-xl text-sm font-medium text-steel-600 hover:bg-brand-50 hover:text-brand-600';

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            className="fixed inset-0 z-[55] bg-navy-950/40 backdrop-blur-sm lg:hidden"
            {...overlay}
            aria-hidden
            onClick={onClose}
          />
          <motion.nav
            ref={panelRef}
            id="mobile-nav-drawer"
            aria-label="Mobile primary"
            className="fixed inset-y-0 right-0 z-[56] w-full max-w-sm bg-white shadow-elevated flex flex-col lg:hidden"
            {...panel}
          >
            <div className="flex items-center justify-between px-4 py-4 border-b border-brand-100">
              <span className="font-display font-bold text-navy-950">Menu</span>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl px-3 py-2 text-sm font-semibold text-brand-600 hover:bg-brand-50"
              >
                {t('close')}
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-6">
              <LanguageSwitcher variant="mobile" />

              <ul className="space-y-0.5">
                <li>
                  <LocaleLink to="/" className={linkClass} onClick={onClose}>
                    {tNav('primary.home')}
                  </LocaleLink>
                </li>
                <li>
                  <LocaleLink
                    to="/wholesale"
                    className="flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-bold text-brand-700 bg-brand-50 border border-brand-200 hover:bg-brand-100"
                    onClick={() => {
                      trackWholesaleEvent('wholesale_nav_click', { source: 'mobile_menu' });
                      onClose();
                    }}
                  >
                    <span>{tNav('primary.wholesale')}</span>
                      <span className="text-[10px] uppercase tracking-wider bg-brand-500 text-white px-2 py-0.5 rounded-full">
                        Save 15%
                      </span>
                    </LocaleLink>
                  </li>
                  {isCampaignLive(ACTIVE_SEASONAL_CAMPAIGN) ? (
                    <li>
                      <LocaleLink
                        to="/deals"
                        className="flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-bold text-white bg-navy-950 hover:bg-brand-700"
                        onClick={onClose}
                      >
                        <span>Winter Deals</span>
                        <span className="text-[10px] uppercase tracking-wider bg-brand-500 text-white px-2 py-0.5 rounded-full">
                          €250 Ship
                        </span>
                      </LocaleLink>
                    </li>
                  ) : null}
                </ul>

              <div>
                <button
                  type="button"
                  className="flex w-full items-center justify-between text-caption text-brand-600 mb-2"
                  onClick={() => setShopExpanded((e) => !e)}
                  aria-expanded={shopExpanded}
                >
                  {tNav('primary.shop')}
                  <span aria-hidden>{shopExpanded ? '−' : '+'}</span>
                </button>
                {shopExpanded && (
                  <ul className="space-y-0.5">
                    <li>
                      <LocaleLink to="/shop" className={linkClass} onClick={onClose}>
                        {tNav('mega.browseCatalog')}
                      </LocaleLink>
                    </li>
                    {categories.map((cat) => (
                      <li key={cat.id}>
                        <LocaleLink
                          to={categoryPath(cat.slug)}
                          className={linkClass}
                          onClick={onClose}
                        >
                          {localizedCategoryName(cat, locale)}
                        </LocaleLink>
                      </li>
                    ))}
                    <li>
                      <LocaleLink to="/categories" className={linkClass} onClick={onClose}>
                        {tNav('mega.allCategories')}
                      </LocaleLink>
                    </li>
                  </ul>
                )}
              </div>

              <div>
                <p className="text-caption text-brand-600 mb-2">{tNav('primary.research')}</p>
                <ul className="space-y-0.5">
                  {researchTools.map((item) => (
                    <li key={item.href}>
                      <LocaleLink to={item.href} className={linkClass} onClick={onClose}>
                        {tNav(item.labelKey)}
                      </LocaleLink>
                    </li>
                  ))}
                </ul>
              </div>

              <ul className="space-y-0.5">
                {primaryNav
                  .filter(
                    (item): item is { labelKey: string; href: string } =>
                      'href' in item && item.href !== '/' && item.href !== '/wholesale',
                  )
                  .map((item) => (
                    <li key={item.href}>
                      <LocaleLink to={item.href} className={linkClass} onClick={onClose}>
                        {tNav(item.labelKey)}
                      </LocaleLink>
                    </li>
                  ))}
              </ul>

              <button
                type="button"
                className={cn(linkClass, 'w-full text-left')}
                onClick={() => {
                  onOpenSearch();
                  onClose();
                }}
              >
                {t('search')}
              </button>

              {user ? (
                <ul className="space-y-0.5 pt-2 border-t border-brand-100">
                  <li>
                    <LocaleLink to="/wishlist" className={linkClass} onClick={onClose}>
                      {t('wishlist')}
                    </LocaleLink>
                  </li>
                  <li>
                    <LocaleLink to="/profile" className={linkClass} onClick={onClose}>
                      {t('account')}
                    </LocaleLink>
                  </li>
                  <li>
                    <LocaleLink to="/orders" className={linkClass} onClick={onClose}>
                      {t('orders')}
                    </LocaleLink>
                  </li>
                  {isAdmin ? (
                    <li>
                      <LocaleLink to="/admin" className={linkClass} onClick={onClose}>
                        Admin
                      </LocaleLink>
                    </li>
                  ) : null}
                  <li>
                    <button
                      type="button"
                      className={cn(linkClass, 'w-full text-left text-error hover:bg-red-50')}
                      onClick={() => {
                        onClose();
                        onLogout();
                      }}
                    >
                      {t('logout')}
                    </button>
                  </li>
                </ul>
              ) : (
                <Button fullWidth onClick={() => { onClose(); onLogin(); }}>
                  {t('login')}
                </Button>
              )}
            </div>
          </motion.nav>
        </>
      )}
    </AnimatePresence>
  );
}
