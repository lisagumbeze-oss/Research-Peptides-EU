import { ArrowRight, Search } from 'lucide-react';
import { LocaleLink } from '../i18n/LocaleLink';
import { usePageSeo } from '../seo/SeoProvider';
import { useSearchStore } from '../store/useSearchStore';
import { Button, Container, GlassPanel, buttonClassName } from '../design-system';
import { ContactChannelButtons } from '../components/contact/ContactChannelButtons';

export default function NotFound() {
  const openSearch = useSearchStore((s) => s.openSearch);

  usePageSeo({
    title: 'Page Not Found | Research Peptides EU',
    description: 'The requested page could not be found on Research Peptides EU.',
    noindex: true,
  });

  return (
    <div className="min-h-[70vh] bg-mist-50 flex items-center py-16">
      <Container className="max-w-2xl">
        <GlassPanel variant="light" padding="lg" className="text-center shadow-glow space-y-6">
          <p className="font-mono text-xs font-bold uppercase tracking-[0.2em] text-brand-600">
            404 · Not Found
          </p>
          <h1 className="text-h1 font-display font-bold text-navy-950">Page not found</h1>
          <p className="text-sm md:text-base text-steel-600 leading-relaxed max-w-lg mx-auto">
            The URL you requested may have moved or is no longer available. Browse the European peptide
            catalog, open the bulk ordering desk, or search by compound name.
          </p>

          <div className="flex flex-col sm:flex-row flex-wrap items-center justify-center gap-3 pt-2">
            <LocaleLink
              to="/shop"
              className={buttonClassName({ size: 'lg', className: 'min-h-[44px] whitespace-nowrap' })}
            >
              Browse catalog
              <ArrowRight className="h-4 w-4" aria-hidden />
            </LocaleLink>
            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={openSearch}
              className="min-h-[44px] gap-2 whitespace-nowrap"
            >
              <Search className="h-4 w-4" aria-hidden />
              Search compounds
            </Button>
          </div>

          <div className="pt-4 border-t border-brand-100 flex justify-center">
            <ContactChannelButtons
              variant="inline"
              location="not_found"
              pageType="404"
              caption="Need help finding a compound?"
              params={{
                ctx: 'general',
                path: typeof window !== 'undefined' ? window.location.pathname : '/404',
                title: 'Page Not Found',
              }}
            />
          </div>

          <nav aria-label="Helpful links" className="pt-4 border-t border-brand-100 flex flex-wrap justify-center gap-4 text-xs font-semibold text-brand-700">
            <LocaleLink to="/" className="hover:underline">Home</LocaleLink>
            <LocaleLink to="/wholesale" className="hover:underline">Wholesale</LocaleLink>
            <LocaleLink to="/coas" className="hover:underline">COA Library</LocaleLink>
            <LocaleLink to="/shipping" className="hover:underline">EU Shipping</LocaleLink>
            <LocaleLink to="/contact" className="hover:underline">Contact</LocaleLink>
          </nav>
        </GlassPanel>
      </Container>
    </div>
  );
}
