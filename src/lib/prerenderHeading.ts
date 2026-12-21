/**
 * Preserves the prerendered `<h1>` text across initial React mount so crawlers
 * that snapshot while async Supabase data is loading never observe a missing H1.
 */
let capturedHeading = '';
let capturedPath = '';

export function capturePrerenderHeading(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  try {
    const h1 = document.querySelector('#root h1');
    const text = h1?.textContent?.trim() || '';
    if (text) {
      capturedHeading = text;
      capturedPath = window.location.pathname;
    }
  } catch {
    // ignore DOM errors
  }
}

export function getPrerenderHeadingFallback(slug?: string): string {
  if (typeof window !== 'undefined' && capturedHeading && capturedPath === window.location.pathname) {
    return capturedHeading;
  }
  if (typeof document !== 'undefined') {
    const titlePart = document.title.split('|')[0]?.trim();
    if (titlePart && !/^research peptides eu$/i.test(titlePart)) {
      return titlePart;
    }
  }
  if (slug) {
    return slug
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .trim();
  }
  return 'Research Peptides EU';
}
