import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

const DEFAULT_SMARTSUPP_KEY = '0bdb3fb9e0920fff6f5fa54237b5821e00ff112f';
const ADMIN_ROUTE_RE = /^(\/[a-z]{2})?\/admin(\/|$)/i;

declare global {
  interface Window {
    _smartsupp?: Record<string, unknown>;
    smartsupp?: ((...args: unknown[]) => void) & { _?: unknown[] };
  }
}

/** Remove any legacy tawk.to scripts/DOM/globals left behind in client state. */
function removeLegacyTawk() {
  document.getElementById('tawk-loader')?.remove();
  document.getElementById('rp-tawk-hide-launcher')?.remove();
  document.querySelectorAll('script[src*="embed.tawk.to"]').forEach((el) => el.remove());
  document.querySelectorAll('#tawk-bubble-container, .tawk-min-container, .tawk-max-container').forEach((el) => el.remove());
}

/**
 * Ensures Smartsupp Live Chat is initialized only on storefront routes and never
 * loads or appears on /admin (or /:locale/admin) routes.
 */
export default function SmartsuppChat() {
  const { pathname } = useLocation();
  const isAdminRoute = ADMIN_ROUTE_RE.test(pathname);
  const smartsuppKey =
    (import.meta.env.VITE_SMARTSUPP_KEY as string | undefined)?.trim() || DEFAULT_SMARTSUPP_KEY;

  useEffect(() => {
    removeLegacyTawk();

    if (isAdminRoute) {
      try {
        window.smartsupp?.('chat:close');
        window.smartsupp?.('chat:hide');
      } catch {
        /* ignore if Smartsupp has not finished initializing */
      }
      return;
    }

    window._smartsupp = window._smartsupp || {};
    window._smartsupp.key = smartsuppKey;
    if (window.innerWidth < 768) {
      window._smartsupp.offsetY = 84;
    }

    const alreadyInjected = Boolean(
      document.querySelector('script[src*="smartsuppchat.com/loader.js"]'),
    );

    if (!window.smartsupp && !alreadyInjected) {
      const api = function (...args: unknown[]) {
        api._.push(args);
      } as ((...args: unknown[]) => void) & { _: unknown[] };
      api._ = [];
      window.smartsupp = api;

      const script = document.createElement('script');
      script.type = 'text/javascript';
      script.charset = 'utf-8';
      script.async = true;
      script.src = 'https://www.smartsuppchat.com/loader.js?';
      const firstScript = document.getElementsByTagName('script')[0];
      if (firstScript?.parentNode) {
        firstScript.parentNode.insertBefore(script, firstScript);
      } else {
        document.head.appendChild(script);
      }
    } else {
      try {
        window.smartsupp?.('chat:show');
      } catch {
        /* ignore until loader initializes */
      }
    }
  }, [isAdminRoute, smartsuppKey]);

  if (!isAdminRoute) return null;

  return (
    <style id="smartsupp-admin-hide">
      {`
        #chat-application,
        #smartsupp-widget-container,
        [id*="smartsupp"],
        iframe[title*="Smartsupp" i],
        iframe[src*="smartsupp"] {
          display: none !important;
          visibility: hidden !important;
          pointer-events: none !important;
        }
      `}
    </style>
  );
}
