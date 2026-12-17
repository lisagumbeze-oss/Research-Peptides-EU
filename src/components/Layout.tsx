import React, { Suspense, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useLocaleNavigate } from '../i18n/useLocaleNavigate';
import { LocaleLink } from '../i18n/LocaleLink';
import { stripLocaleFromPath } from '../i18n/routing';
import { ArrowUp, Layers } from 'lucide-react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { useAuthStore } from '../store/useAuthStore';
import { useSearchStore } from '../store/useSearchStore';
import { supabase } from '../supabase';
import Header from './navigation/Header';
import MobileNav from './navigation/MobileNav';
import SiteFooter from './navigation/SiteFooter';
import SelectorWizard from './wizard/SelectorWizard';
import RecentlyViewedSidebar from './products/RecentlyViewedSidebar';
import LiveTicker from './ticker/LiveTicker';
import ToastContainer from './ToastContainer';
import MobileBottomNav from './MobileBottomNav';
import SalesNotification from './SalesNotification';
import CartDrawer from './cart/CartDrawer';
import Omnisearch from './search/Omnisearch';
import SmartsuppChat from './chat/SmartsuppChat';
import { CookieConsent } from './gdpr/CookieConsent';
import { AgeGate } from './gdpr/AgeGate';
import { PageLoader } from './PageLoader';
import { ScrollPageToTop } from './ScrollToTop';
import { RouteChunkErrorBoundary } from './RouteChunkErrorBoundary';
import { postNewsletterSubscribe } from '../lib/transactionalEmailApi';
import { overlayMotion } from '../design-system/motion';
import { useChromeStore } from '../store/useChromeStore';
import { WholesaleAnnouncementBar } from './wholesale/WholesaleAnnouncementBar';
import { SeasonalAnnouncementBar } from './promo/SeasonalAnnouncementBar';
import { useWholesaleStore } from '../store/useWholesaleStore';
import { trackWholesaleEvent } from '../lib/analytics';

function LayoutShell() {
  const { user, profile, setUser } = useAuthStore();
  const { openSearch } = useSearchStore();
  const navigate = useLocaleNavigate();
  const location = useLocation();
  const cookieBannerOpen = useChromeStore((s) => s.cookieBannerOpen);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterSubmitting, setNewsletterSubmitting] = useState(false);
  const [newsletterMessage, setNewsletterMessage] = useState<string | null>(null);
  const [newsletterError, setNewsletterError] = useState<string | null>(null);
  const reduceMotion = useReducedMotion();
  const backToTopMotion = overlayMotion(Boolean(reduceMotion));
  const wholesaleEnabled = useWholesaleStore((s) => s.config.enabled);
  const pathWithoutLocale = stripLocaleFromPath(location.pathname);
  const showMobileWholesaleShortcut =
    wholesaleEnabled &&
    !cookieBannerOpen &&
    !mobileNavOpen &&
    (pathWithoutLocale === '/' ||
      pathWithoutLocale === '/shop' ||
      pathWithoutLocale === '/categories' ||
      pathWithoutLocale.startsWith('/category/'));

  const handleLogin = () => navigate('/login');

  const handleLogout = async () => {
    try {
      await supabase.auth.signOut();
      setUser(null);
      navigate('/');
    } catch (error) {
      console.error('Logout failed', error);
    }
  };

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onScroll = () => setShowBackToTop(window.scrollY > 500);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleBackToTop = () => {
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  const handleNewsletterSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (newsletterSubmitting) return;

    const email = newsletterEmail.trim();
    if (!email) {
      setNewsletterError('Enter an email address to subscribe.');
      setNewsletterMessage(null);
      return;
    }

    setNewsletterSubmitting(true);
    setNewsletterError(null);
    setNewsletterMessage(null);

    try {
      await postNewsletterSubscribe({ email });
      setNewsletterMessage('Subscription confirmed. Check your inbox for confirmation.');
      setNewsletterEmail('');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Could not subscribe right now. Please try again.';
      setNewsletterError(message);
    } finally {
      setNewsletterSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-mist-50 text-navy-950">
      <a
        href="#main-content"
        className="absolute left-4 -top-20 z-[100] rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-navy-950 shadow-elevated ring-2 ring-brand-500 transition-[top] focus:top-4 focus:outline-none"
      >
        Skip to main content
      </a>

      <div className="sticky top-0 z-50 isolate">
        <SeasonalAnnouncementBar />
        <WholesaleAnnouncementBar />
        <LiveTicker />
        <Header
          onLogin={handleLogin}
          onLogout={handleLogout}
          mobileMenuOpen={mobileNavOpen}
          onMobileMenuOpen={() => setMobileNavOpen((o) => !o)}
        />
      </div>

      <MobileNav
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        user={user}
        isAdmin={profile?.role === 'admin'}
        onLogin={handleLogin}
        onLogout={handleLogout}
        onOpenSearch={openSearch}
      />

      <main id="main-content" className="flex-grow pb-mobile-nav md:pb-0 relative" tabIndex={-1}>
        <RouteChunkErrorBoundary>
          <Suspense fallback={<PageLoader />}>
            <ScrollPageToTop />
            <Outlet />
          </Suspense>
        </RouteChunkErrorBoundary>
      </main>

      <SiteFooter
        newsletterEmail={newsletterEmail}
        newsletterSubmitting={newsletterSubmitting}
        newsletterMessage={newsletterMessage}
        newsletterError={newsletterError}
        onNewsletterEmailChange={setNewsletterEmail}
        onNewsletterSubmit={handleNewsletterSubmit}
      />

      <AnimatePresence>
        {showBackToTop && !cookieBannerOpen && (
          <motion.button
            type="button"
            onClick={handleBackToTop}
            {...backToTopMotion}
            className="fixed bottom-above-mobile-nav md:bottom-8 left-4 md:left-8 z-40 bg-brand-500 hover:bg-brand-600 text-white rounded-full p-3 shadow-glow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 motion-safe:active:scale-95"
            aria-label="Back to top"
          >
            <ArrowUp className="h-5 w-5" aria-hidden />
          </motion.button>
        )}
      </AnimatePresence>

      <MobileBottomNav />
      {showMobileWholesaleShortcut && (
        <LocaleLink
          to="/wholesale"
          onClick={() => trackWholesaleEvent('wholesale_nav_click', { source: 'mobile_floating' })}
          className="md:hidden fixed bottom-above-mobile-nav right-4 z-40 inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2.5 rounded-full bg-navy-950 text-white border border-brand-400/40 shadow-elevated text-xs font-bold tracking-wide hover:bg-brand-600 transition-colors"
          aria-label="Open wholesale and bulk ordering"
        >
          <Layers className="h-4 w-4 text-brand-300" aria-hidden />
          <span>Wholesale</span>
        </LocaleLink>
      )}
      {!location.pathname.includes('/admin') && !cookieBannerOpen && <SalesNotification />}
      <CartDrawer />
      <Omnisearch />
      <SelectorWizard />
      <RecentlyViewedSidebar />
      <ToastContainer />
      <AgeGate />
      <CookieConsent />
      <SmartsuppChat />
    </div>
  );
}

export default function Layout() {
  return <LayoutShell />;
}
