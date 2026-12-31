import { Filter } from 'lucide-react';
import { Button } from '../../design-system';
import { ContactChannelButtons } from '../contact/ContactChannelButtons';

type CatalogEmptyStateProps = {
  title: string;
  description: string;
  onClear?: () => void;
  clearLabel?: string;
};

export function CatalogEmptyState({
  title,
  description,
  onClear,
  clearLabel = 'Clear all filters',
}: CatalogEmptyStateProps) {
  return (
    <div
      className="rounded-3xl border-2 border-dashed border-brand-100 bg-white p-12 text-center shadow-card"
      role="status"
      aria-live="polite"
    >
      <div className="mx-auto w-14 h-14 rounded-2xl bg-brand-50 flex items-center justify-center mb-4">
        <Filter className="h-7 w-7 text-brand-300" aria-hidden />
      </div>
      <h3 className="font-display font-bold text-xl text-navy-950 mb-2">{title}</h3>
      <p className="text-steel-600 text-sm mb-6 max-w-md mx-auto">{description}</p>
      {onClear ? (
        <Button variant="outline" onClick={onClear}>
          {clearLabel}
        </Button>
      ) : null}
      <div className="mt-6 pt-5 border-t border-brand-100 flex justify-center">
        <ContactChannelButtons
          variant="inline"
          location="empty_search"
          pageType="search"
          caption="Can't find what you need? Ask our team"
          params={{
            ctx: 'general',
            path: typeof window !== 'undefined' ? window.location.pathname : '/search',
            title: 'Catalog Search',
          }}
        />
      </div>
    </div>
  );
}
