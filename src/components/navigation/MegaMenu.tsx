import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LocaleLink } from '../../i18n/LocaleLink';
import { supabase } from '../../supabase';
import { researchTools, type MegaMenuId } from '../../navigation/config';
import { cn } from '../../lib/utils';
import { categoryPath } from '../../lib/categoryUrl';
import { localizedCategoryName } from '../../lib/localizedCategory';
import type { LocaleCode } from '../../i18n/locales';

type CategoryRow = {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
};

type NavDropdownProps = {
  menu: MegaMenuId;
  open: boolean;
  onClose: () => void;
};

let categoryCache: CategoryRow[] | null = null;

const linkClass =
  'block rounded-lg px-3 py-2 text-sm font-medium text-navy-950 hover:bg-brand-50 hover:text-brand-600 transition-colors';

/** Simple compact dropdown: a short list of links under the nav item (no cards, no descriptions). */
export default function NavDropdown({ menu, open, onClose }: NavDropdownProps) {
  const { t, i18n } = useTranslation('nav');
  const locale = i18n.language as LocaleCode;
  const [categories, setCategories] = useState<CategoryRow[]>(categoryCache ?? []);

  useEffect(() => {
    if (!open || menu !== 'shop' || categoryCache) return;
    let cancelled = false;
    void (async () => {
      const { data } = await supabase
        .from('categories')
        .select('id, name, slug, description')
        .order('name');
      if (!cancelled && data) {
        categoryCache = data as CategoryRow[];
        setCategories(categoryCache);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, menu]);

  if (!open) return null;

  return (
    <div
      id={`nav-dropdown-${menu}`}
      role="menu"
      aria-label={menu === 'shop' ? 'Shop categories' : 'Research resources'}
      className={cn(
        'absolute left-0 top-full z-50 pt-2',
      )}
    >
      <ul className="w-60 max-h-[70vh] overflow-y-auto rounded-xl border border-brand-100 bg-white p-1.5 shadow-elevated">
        {menu === 'shop' ? (
          <>
            <li role="none">
              <LocaleLink to="/shop" onClick={onClose} role="menuitem" className={cn(linkClass, 'font-bold')}>
                {t('mega.browseCatalog')}
              </LocaleLink>
            </li>
            {categories.map((cat) => (
              <li key={cat.id} role="none">
                <LocaleLink
                  to={categoryPath(cat.slug)}
                  onClick={onClose}
                  role="menuitem"
                  className={linkClass}
                >
                  {localizedCategoryName(cat, locale)}
                </LocaleLink>
              </li>
            ))}
            <li role="none" className="mt-1 border-t border-brand-100 pt-1">
              <LocaleLink
                to="/categories"
                onClick={onClose}
                role="menuitem"
                className={cn(linkClass, 'text-brand-600')}
              >
                {t('mega.allCategories')}
              </LocaleLink>
            </li>
          </>
        ) : (
          researchTools.map((item) => (
            <li key={item.href} role="none">
              <LocaleLink to={item.href} onClick={onClose} role="menuitem" className={linkClass}>
                {t(item.labelKey)}
              </LocaleLink>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}
