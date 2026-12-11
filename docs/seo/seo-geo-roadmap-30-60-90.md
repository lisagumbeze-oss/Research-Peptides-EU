# SEO + GEO 30/60/90-Day Roadmap — Research Peptides EU

## Core KPIs
- **Search Visibility:** Indexed pages in Google Search Console & Bing Webmaster Tools, organic impressions, clicks, and average position across `en`, `nl`, `de`, `fr`, `es`.
- **Core Web Vitals (75th percentile):** LCP <= 2.5s, INP <= 200ms, CLS <= 0.1.
- **Commercial Outcomes:** Organic add-to-cart, wholesale bulk builder conversions, and wholesale inquiry submissions.
- **GEO / AI Search:** Monthly `ai_referral_visit` sessions in GA4 (`chatgpt`, `perplexity`, `gemini`, `claude`, `copilot`) and brand mention / citation rate on the 25-prompt baseline set (`docs/seo/ai-citation-baseline.md`).

---

## Days 1–30: Technical Foundation & Indexing Verification
- **Owner Actions (outside code):**
  1. Submit `https://www.researchpeptide.eu/sitemap.xml` in **Google Search Console** and **Bing Webmaster Tools** (powers Copilot).
  2. Complete / verify **Google Business Profile** for `Vivaldistraat 19, 5283 KP Boxtel, Netherlands` (matching `HQ_ADDRESS` in `src/config/brand.ts`).
  3. Configure IndexNow key in Bing Webmaster Tools if automated ping on product/blog publish is desired.
  4. Review `src/lib/productDisplaySocialProof.ts` and `src/components/SalesNotification.tsx` — replace deterministic placeholder reviews/social proof with verified customer reviews once real review collection starts, and only mark up genuine reviews in `AggregateRating` schema.
- **Engineering / Content Tasks:**
  1. Confirm production `dist/` prerendered HTML returns 200 OK for `/:locale/wholesale`, `/:locale/blog/:slug`, `/:locale/product/:slug`, and `/:locale/coas` via `curl`.
  2. Verify `/api/product-feed.xml` pricing and availability match storefront EUR prices and wholesale/product schema.
  3. Create GA4 custom channel group / exploration for `ai_referral_visit` (`ai_source` dimension).

---

## Days 31–60: Content Depth, E-E-A-T & Entity Corroboration
- **Content Calendar:**
  1. Expand `/coas` with downloadable PDF COA links per real batch lot as batches are published.
  2. Publish 4 high-intent comparison & protocol guides in `blog_posts` (e.g., `Retatrutide vs Tirzepatide in Laboratory Models`, `Peptide Cold-Chain Shipping & Lyophilized Stability Across Europe`, `HPLC vs Mass Spectrometry in Peptide Purity Verification`, `Choosing Between Vial & Capsule Formats for In-Vitro Assays`) with clear `AnswerCapsule` intros and `dateModified`.
  3. Add named editorial/scientific reviewer bios with real credentials on `/about-us` and blog author profiles (and link `Person` schema via `sameAs`).
- **Off-Site Corroboration:**
  1. List Research Peptides EU B.V. in legitimate European B2B laboratory supply directories and chambers of commerce with exact NAP (`Vivaldistraat 19, 5283 KP Boxtel, NL`).
  2. Run the first full 25-prompt AI citation test (`docs/seo/ai-citation-baseline.md`) and record baseline numbers.

---

## Days 61–90: Optimization, Localization & Quarterly Refresh
- **Technical & UX:**
  1. Audit Search Console coverage and Core Web Vitals field data; optimize any heavy hero/product images to WebP/AVIF with explicit `srcset`/`sizes`.
  2. Review top-performing `nl`, `de`, `fr`, `es` queries and localize `PAGE_META` / `AnswerCapsule` blocks in those locales using native-reviewed copy.
- **Recurring Cadence:**
  - **Monthly:** Re-run technical crawl check (canonicals, 404s, sitemap counts) and the 25-prompt AI citation test; fix any factual inaccuracies surfaced by AI engines on the canonical source page.
  - **Quarterly:** Refresh top 10 product descriptions, shipping rate table, COA references, and blog `dateModified` timestamps with verified updates.
