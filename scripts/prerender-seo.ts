/**
 * Build-time SEO prerender for the Vite SPA.
 *
 * After `vite build`, copies dist/index.html into nested route folders and injects:
 * - locale-aware title / description / canonical / hreflang / OG
 * - Organization + WebSite (+ Product) JSON-LD
 * - Visible <main> content inside #root for non-JS crawlers
 *
 * React createRoot replaces #root on hydrate — users still get the SPA.
 *
 *   npm run prerender
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { createClient } from '@supabase/supabase-js';
import {
  DEFAULT_WHOLESALE_CONFIG,
  getTiers,
  isProductWholesaleEligible,
} from '../shared/wholesalePricing.js';

const SITE_ORIGIN = (() => {
  let origin = (process.env.VITE_SITE_URL || 'https://researchpeptide.eu').replace(/\/+$/, '');
  origin = origin.replace('://www.researchpeptide.eu', '://researchpeptide.eu');
  return origin;
})();

const BRAND = 'Research Peptides EU';
const LEGAL_ENTITY = 'Research Peptides EU B.V.';
const SUPPORT_EMAIL = process.env.VITE_SUPPORT_EMAIL || 'info@researchpeptide.eu';
const DEFAULT_OG = `${SITE_ORIGIN}/brand_logo.png`;
const BRAND_DESCRIPTION =
  'Premium research-grade peptides and compounds for European laboratories. Third-party tested, EUR pricing, EU distribution from the Netherlands. Laboratory research use only.';
const HQ_ADDRESS = {
  streetAddress: 'Vivaldistraat 19',
  postalCode: '5283 KP',
  addressLocality: 'Boxtel',
  addressRegion: 'North Brabant',
  addressCountry: 'NL',
} as const;

/** Full locale set for hreflang; content locales get richer titles. */
const ALL_LOCALES = [
  'en', 'nl', 'fr', 'de', 'es', 'it', 'pt', 'hr', 'pl', 'ro', 'cs', 'da', 'sv', 'fi', 'el', 'hu', 'sk', 'sl', 'bg',
] as const;

/** v1: prerender primary EU market locales (matches pageTitles coverage). */
const PRERENDER_LOCALES = ['en', 'nl', 'de', 'fr', 'es'] as const;

type Locale = (typeof PRERENDER_LOCALES)[number];

type TitleEntry = { en: string; nl?: string; de?: string; fr?: string; es?: string };

const PAGE_META: Record<
  string,
  { titles: TitleEntry; h1: TitleEntry; blurb: TitleEntry }
> = {
  '/': {
    titles: {
      en: 'Research Peptides EU | Buy Research Peptides Online for EU & UK Labs',
      nl: 'Research Peptides EU | Research Chem Peptide & Onderzoekspeptiden',
      de: 'Research Peptides EU | Peptide for Research & Forschungspeptide',
      fr: 'Research Peptides EU | European Peptide & Peptides de Recherche',
      es: 'Péptidos de investigación en España y Europa | Research Peptides EU',
    },
    h1: {
      en: 'Premium research peptides for European laboratories',
      nl: 'Premium onderzoekspeptiden voor Europese laboratoria',
      de: 'Premium-Forschungspeptide für europäische Labore',
      fr: 'Peptides de recherche premium pour laboratoires européens',
      es: 'Péptidos de investigación premium para laboratorios europeos',
    },
    blurb: {
      en: 'Third-party tested research-grade peptides with EUR pricing and EU dispatch from the Netherlands. For laboratory research use only.',
      nl: 'Derde-partij geteste research-grade peptiden, EUR-prijzen en EU-verzending vanuit Nederland. Alleen voor laboratoriumonderzoek.',
      de: 'Drittgeprüfte Forschungspeptide mit EUR-Preisen und EU-Versand aus den Niederlanden. Nur für den Laborgebrauch.',
      fr: 'Peptides de recherche testés par des tiers, tarifs EUR, distribution UE depuis les Pays-Bas. Usage laboratoire uniquement.',
      es: 'Péptidos de investigación verificados, precios en EUR y envío UE desde Países Bajos. Solo uso en laboratorio.',
    },
  },
  '/shop': {
    titles: {
      en: 'Buy Research Peptides UK & Europe | Tested Lab Catalog',
      nl: 'Research Chemicals Peptides Kopen | EU-Catalogus',
      de: 'Forschungspeptide kaufen | Peptide for Research Katalog',
      fr: 'Boutique European Peptide | Catalogue de recherche',
      es: 'Comprar péptidos en España y Europa | Catálogo de investigación',
    },
    h1: {
      en: 'Research peptide catalog',
      nl: 'Catalogus onderzoekspeptiden',
      de: 'Katalog Forschungspeptide',
      fr: 'Catalogue de peptides de recherche',
      es: 'Catálogo de péptidos de investigación',
    },
    blurb: {
      en: 'Buy third-party HPLC-tested research peptides online in EUR — Tirzepatide, Retatrutide, Tesamorelin, GHK-Cu, MOTS-c, IGF-1 LR3, Semax & bacteriostatic water with Netherlands EU/UK dispatch.',
      nl: 'Bekijk geverifieerde research compounds met COA, EUR-prijzen en EU-verzending.',
      de: 'Geprüfte Forschungssubstanzen mit COA, EUR-Preisen und EU-Versand.',
      fr: 'Composés de recherche vérifiés avec COA, tarifs EUR et livraison UE.',
      es: 'Compuestos de investigación verificados con COA, precios EUR y envío UE.',
    },
  },
  '/wholesale': {
    titles: {
      en: 'Peptide Wholesale & Bulk Orders EU | Research Peptides EU',
      nl: 'Groothandel & Bulk Peptiden EU | Research Peptides EU',
      de: 'Großhandel & Bulk Peptide EU | Research Peptides EU',
      fr: 'Peptides en Gros & Vrac UE | Research Peptides EU',
      es: 'Péptidos al por Mayor y Granel UE | Research Peptides EU',
    },
    h1: {
      en: 'Wholesale & Bulk Orders',
      nl: 'Groothandel & Bulkbestellingen',
      de: 'Großhandel & Sammelbestellungen',
      fr: 'Commandes en Gros & Vrac',
      es: 'Pedidos al por Mayor y Granel',
    },
    blurb: {
      en: 'Peptide wholesale and bulk research peptides from Research Peptides EU. Save up to 30% on tested peptides starting at 6 units, EUR pricing, Netherlands dispatch, and custom 500+ unit quotes.',
      nl: 'Bespaar tot 15% op bulk research peptiden bij Research Peptides EU. Transparante staffelprijzen vanaf 10 stuks, EUR-prijzen en verzending vanuit Nederland.',
      de: 'Sparen Sie bis zu 15% bei Großbestellungen von Forschungspeptiden. Transparente Mengenrabatte ab 10 Einheiten, EUR-Preise und Versand aus den Niederlanden.',
      fr: 'Économisez jusqu’à 15% sur vos commandes en gros de peptides de recherche. Paliers publics dès 10 unités, tarifs EUR et expédition depuis les Pays-Bas.',
      es: 'Ahorra hasta un 15% en péptidos de investigación al por mayor en Research Peptides EU. Descuentos por volumen desde 10 unidades, precios en EUR y envío desde Países Bajos.',
    },
  },
  '/faq': {
    titles: { en: 'FAQ', nl: 'Veelgestelde vragen', de: 'FAQ', fr: 'FAQ', es: 'FAQ para investigadores' },
    h1: {
      en: 'Frequently asked questions',
      nl: 'Veelgestelde vragen',
      de: 'Häufig gestellte Fragen',
      fr: 'Questions fréquentes',
      es: 'Preguntas frecuentes',
    },
    blurb: {
      en: 'Answers on research-use policies, shipping across the EU, purity testing, and ordering from Research Peptides EU.',
      nl: 'Antwoorden over research-only beleid, EU-verzending, zuiverheidstesten en bestellen.',
      de: 'Antworten zu Research-Only, EU-Versand, Reinheitstests und Bestellung.',
      fr: 'Réponses sur l’usage recherche, livraison UE, tests de pureté et commandes.',
      es: 'Respuestas sobre uso de investigación, envío UE, pureza y pedidos.',
    },
  },
  '/about-us': {
    titles: {
      en: 'About Research Peptides Europe',
      nl: 'Over Research Peptides Europe | Peptides EU',
      de: 'Über Research Peptides Europe | Peptide for Research',
      fr: 'À propos de Research Peptides Europe | European Peptide',
      es: 'Sobre Research Peptides Europe | Europa Peptide',
    },
    h1: {
      en: 'About Research Peptides EU',
      nl: 'Over Research Peptides EU',
      de: 'Über Research Peptides EU',
      fr: 'À propos de Research Peptides EU',
      es: 'Sobre Research Peptides EU',
    },
    blurb: {
      en: 'Netherlands-based supplier of research-grade peptides for European laboratories — purity, documentation, and reliable EU logistics.',
      nl: 'Nederlandse leverancier van research-grade peptiden voor Europese labs.',
      de: 'Niederländischer Anbieter von Forschungspeptiden für europäische Labore.',
      fr: 'Fournisseur néerlandais de peptides de recherche pour laboratoires européens.',
      es: 'Proveedor con sede en Países Bajos de péptidos de investigación para laboratorios europeos.',
    },
  },
  '/contact': {
    titles: { en: 'Contact', nl: 'Contact', de: 'Kontakt', fr: 'Contact', es: 'Contacto' },
    h1: {
      en: 'Contact Research Peptides EU',
      nl: 'Contact Research Peptides EU',
      de: 'Kontakt Research Peptides EU',
      fr: 'Contact Research Peptides EU',
      es: 'Contacto Research Peptides EU',
    },
    blurb: {
      en: `Reach our team at ${SUPPORT_EMAIL}. HQ: Vivaldistraat 19, 5283 KP Boxtel, Netherlands.`,
      nl: `Neem contact op via ${SUPPORT_EMAIL}. HQ: Vivaldistraat 19, 5283 KP Boxtel, Nederland.`,
      de: `Kontakt: ${SUPPORT_EMAIL}. HQ: Vivaldistraat 19, 5283 KP Boxtel, Niederlande.`,
      fr: `Contact: ${SUPPORT_EMAIL}. Siège: Vivaldistraat 19, 5283 KP Boxtel, Pays-Bas.`,
      es: `Contacto: ${SUPPORT_EMAIL}. Sede: Vivaldistraat 19, 5283 KP Boxtel, Países Bajos.`,
    },
  },
  '/peptide-guide': {
    titles: {
      en: 'Peptide Guide: Purity, Reconstitution & Lab Handling | Research Peptides EU',
      nl: 'Peptide-gids | Research Peptides EU',
      de: 'Peptid-Leitfaden | Research Peptides EU',
      fr: 'Guide des peptides | Research Peptides EU',
      es: 'Guía de péptidos | Research Peptides EU',
    },
    h1: {
      en: 'Peptide research guide',
      nl: 'Gids voor peptide-onderzoek',
      de: 'Leitfaden für Peptidforschung',
      fr: 'Guide de recherche sur les peptides',
      es: 'Guía de investigación de péptidos',
    },
    blurb: {
      en: 'Practical laboratory peptide guide: HPLC COA verification, lyophilized storage, bacteriostatic water reconstitution, and EU/UK research supply.',
      nl: 'Praktische oriëntatie voor laboratoriumonderzoekers.',
      de: 'Praktische Orientierung für Laborforscher.',
      fr: 'Orientation pratique pour chercheurs en laboratoire.',
      es: 'Orientación práctica para investigadores de laboratorio.',
    },
  },
  '/shipping': {
    titles: {
      en: 'Shipping | Research Peptides EU',
      nl: 'Verzending | Research Peptides EU',
      de: 'Versand | Research Peptides EU',
      fr: 'Livraison | Research Peptides EU',
      es: 'Envío de péptidos en la UE | Research Peptides EU',
    },
    h1: {
      en: 'EU shipping & dispatch',
      nl: 'EU-verzending & dispatch',
      de: 'EU-Versand & Versandabwicklung',
      fr: 'Livraison et expédition UE',
      es: 'Envío y despacho en la UE',
    },
    blurb: {
      en: 'Dispatch from the Netherlands across the European Union with cold-chain aware logistics for research materials.',
      nl: 'Verzending vanuit Nederland door de EU.',
      de: 'Versand aus den Niederlanden in die gesamte EU.',
      fr: 'Expédition depuis les Pays-Bas dans toute l’UE.',
      es: 'Despacho desde Países Bajos a toda la UE.',
    },
  },
  '/categories': {
    titles: {
      en: 'Categories | Research Peptides EU',
      nl: 'Categorieën | Research Peptides EU',
      de: 'Kategorien | Research Peptides EU',
      fr: 'Catégories | Research Peptides EU',
      es: 'Categorías de péptidos | Research Peptides EU',
    },
    h1: {
      en: 'Research categories',
      nl: 'Onderzoekscategorieën',
      de: 'Forschungskategorien',
      fr: 'Catégories de recherche',
      es: 'Categorías de investigación',
    },
    blurb: {
      en: 'Explore specialized research lines across our European peptide catalog.',
      nl: 'Ontdek gespecialiseerde researchlijnen in onze EU-catalogus.',
      de: 'Entdecken Sie spezialisierte Forschungslinien in unserem EU-Katalog.',
      fr: 'Explorez nos lignes de recherche spécialisées.',
      es: 'Explore líneas de investigación especializadas en nuestro catálogo.',
    },
  },
  '/how-to-pay-with-crypto': {
    titles: {
      en: 'How to Buy & Pay with Crypto (Save 10%) | Research Peptides EU',
      nl: 'Hoe Betalen met Crypto (10% Korting) | Research Peptides EU',
      de: 'Mit Krypto kaufen & bezahlen (10% Rabatt) | Research Peptides EU',
      fr: 'Comment Acheter & Payer en Crypto (-10%) | Research Peptides EU',
      es: 'Cómo Comprar y Pagar con Cripto (10% DTO) | Research Peptides EU',
    },
    h1: {
      en: 'How to Buy & Pay with Crypto (Save 10%)',
      nl: 'Hoe Betalen met Crypto (Bespaar 10%)',
      de: 'Mit Krypto kaufen & bezahlen (10% sparen)',
      fr: 'Comment Acheter & Payer en Crypto (Économisez 10%)',
      es: 'Cómo Comprar y Pagar con Cripto (Ahorra 10%)',
    },
    blurb: {
      en: 'Step-by-step guide to buying and paying with Bitcoin (BTC), Ethereum (ETH), or Bitcoin Cash (BCH) in EUR on Research Peptides EU via MoonPay, buy.bitcoin.com, or Coinbase. Save 10% automatically.',
      nl: 'Stap-voor-stap gids voor betalen met Bitcoin (BTC), Ethereum (ETH) of Bitcoin Cash (BCH) in EUR bij Research Peptides EU via MoonPay, buy.bitcoin.com of Coinbase. Automatisch 10% korting.',
      de: 'Schritt-für-Schritt-Anleitung zum Bezahlen mit Bitcoin (BTC), Ethereum (ETH) oder Bitcoin Cash (BCH) in EUR bei Research Peptides EU über MoonPay, buy.bitcoin.com oder Coinbase. Automatisch 10% Rabatt.',
      fr: 'Guide étape par étape pour payer en Bitcoin (BTC), Ethereum (ETH) ou Bitcoin Cash (BCH) en EUR sur Research Peptides EU via MoonPay, buy.bitcoin.com ou Coinbase. 10% de réduction automatique.',
      es: 'Guía paso a paso para comprar y pagar con Bitcoin (BTC), Ethereum (ETH) o Bitcoin Cash (BCH) en EUR en Research Peptides EU mediante MoonPay, buy.bitcoin.com o Coinbase. Ahorra 10% automáticamente.',
    },
  },
  '/blog': {
    titles: {
      en: 'Research Journal & Peptide Guides | Research Peptides EU',
      nl: 'Onderzoeksjournal & Peptiden Gidsen | Research Peptides EU',
      de: 'Forschungsjournal & Peptid-Guides | Research Peptides EU',
      fr: 'Journal de Recherche sur les Peptides | Research Peptides EU',
      es: 'Blog de Péptidos de Investigación | Research Peptides EU',
    },
    h1: {
      en: 'Scientific Insights & Peptide Research Journal',
      nl: 'Wetenschappelijke Inzichten & Peptidenonderzoek',
      de: 'Wissenschaftliche Erkenntnisse & Peptidforschung',
      fr: 'Analyses Scientifiques & Recherche sur les Peptides',
      es: 'Investigación Científica y Guías de Péptidos',
    },
    blurb: {
      en: 'In-depth European research articles on peptide synthesis, storage, reconstitution, and analytical standards from Research Peptides EU.',
      nl: 'Verdiepende Europese onderzoeksartikelen over peptidesynthese, opslag, reconstitutie en analysestandaarden.',
      de: 'Fachartikel zu Peptidsynthese, Lagerung, Rekonstitution und Analysestandards für europäische Labore.',
      fr: 'Articles approfondis sur la synthèse peptidique, le stockage, la reconstitution et les normes analytiques.',
      es: 'Artículos de investigación sobre síntesis de péptidos, almacenamiento, reconstitución y estándares analíticos.',
    },
  },
  '/coas': {
    titles: {
      en: 'COA Library & HPLC Peptide Testing Verification | Research Peptides EU',
      nl: 'COA-bibliotheek & Zuiverheidsverificatie | Research Peptides EU',
      de: 'COA-Bibliothek & Reinheitsprüfung | Research Peptides EU',
      fr: 'Bibliothèque COA & Pureté des Lots | Research Peptides EU',
      es: 'Biblioteca COA y Verificación de Pureza | Research Peptides EU',
    },
    h1: {
      en: 'Certificate of Analysis (COA) Library',
      nl: 'Certificate of Analysis (COA) Bibliotheek',
      de: 'Certificate of Analysis (COA) Bibliothek',
      fr: 'Bibliothèque de Certificats d’Analyse (COA)',
      es: 'Biblioteca de Certificados de Análisis (COA)',
    },
    blurb: {
      en: 'Batch-level HPLC peptide testing and Certificate of Analysis documentation for Research Peptides EU tested peptides. Laboratory research use only.',
      nl: 'Batch-specifieke HPLC- en zuiverheidsdocumentatie voor onderzoekspeptiden van Research Peptides EU.',
      de: 'Chargenbezogene HPLC- und Reinheitsdokumentation für Forschungspeptide von Research Peptides EU.',
      fr: 'Documentation analytique HPLC et certificats de pureté par lot pour les peptides de recherche.',
      es: 'Documentación analítica HPLC y certificados de pureza por lote para péptidos de investigación.',
    },
  },
  '/peptide-calculator': {
    titles: {
      en: 'Peptide Reconstitution Calculator | Research Peptides EU',
      nl: 'Peptide Reconstitutie Calculator | Research Peptides EU',
      de: 'Peptid-Rekonstitutionsrechner | Research Peptides EU',
      fr: 'Calculateur de Reconstitution Peptidique | Research Peptides EU',
      es: 'Calculadora de Reconstitución de Péptidos | Research Peptides EU',
    },
    h1: {
      en: 'Peptide Reconstitution & Concentration Calculator',
      nl: 'Peptide Reconstitutie & Concentratie Calculator',
      de: 'Peptid-Rekonstitutions- und Konzentrationsrechner',
      fr: 'Calculateur de Reconstitution et Concentration Peptidique',
      es: 'Calculadora de Reconstitución y Concentración de Péptidos',
    },
    blurb: {
      en: 'Calculate laboratory reconstitution volumes, bacteriostatic water dilution ratios, and syringe unit graduations accurately.',
      nl: 'Bereken nauwkeurig reconstitutievolumes, verdunningen met bacteriostatisch water en spuitgraduaties.',
      de: 'Berechnen Sie Rekonstitutionsvolumina, Verdünnungen mit bakteriostatischem Wasser und Einheiten präzise.',
      fr: 'Calculez avec précision les volumes de reconstitution, dilutions à l’eau bactériostatique et unités.',
      es: 'Calcule con precisión volúmenes de reconstitución, diluciones con agua bacteriostática y unidades.',
    },
  },
  '/peptide-information': {
    titles: {
      en: 'Peptide Reference Information & Profiles | Research Peptides EU',
      nl: 'Peptide Informatie & Profielen | Research Peptides EU',
      de: 'Peptid-Informationen & Profile | Research Peptides EU',
      fr: 'Informations & Profils Peptidiques | Research Peptides EU',
      es: 'Información y Perfiles de Péptidos | Research Peptides EU',
    },
    h1: {
      en: 'Research Peptide Reference Information',
      nl: 'Referentie-informatie Onderzoekspeptiden',
      de: 'Referenzinformationen zu Forschungspeptiden',
      fr: 'Informations de Référence sur les Peptides',
      es: 'Información de Referencia sobre Péptidos',
    },
    blurb: {
      en: 'Compound reference profiles, molecular weights, storage temperatures, and handling guidance for laboratory researchers.',
      nl: 'Verbindingsprofielen, molecuulgewichten, bewaartemperaturen en handleidingen voor laboratoriumonderzoek.',
      de: 'Substanzprofile, Molekulargewichte, Lagertemperaturen und Handhabungshinweise für Laborforscher.',
      fr: 'Profils moléculaires, masses molaires, températures de stockage et conseils de manipulation.',
      es: 'Perfiles de compuestos, pesos moleculares, temperaturas de almacenamiento y guía de laboratorio.',
    },
  },
  '/peptide-research': {
    titles: {
      en: 'Peptide Research Hub & Protocols | Research Peptides EU',
      nl: 'Peptide Onderzoekshub & Protocollen | Research Peptides EU',
      de: 'Peptid-Forschungszentrum & Protokolle | Research Peptides EU',
      fr: 'Centre de Recherche sur les Peptides | Research Peptides EU',
      es: 'Centro de Investigación de Péptidos | Research Peptides EU',
    },
    h1: {
      en: 'European Peptide Research Hub',
      nl: 'Europees Peptiden Onderzoekscentrum',
      de: 'Europäisches Peptid-Forschungszentrum',
      fr: 'Centre Européen de Recherche sur les Peptides',
      es: 'Centro Europeo de Investigación de Péptidos',
    },
    blurb: {
      en: 'Explore assay notes, receptor pathway summaries, and curated scientific literature references for peptide researchers.',
      nl: 'Ontdek assay-notities, receptoroverzichten en wetenschappelijke literatuurreferenties.',
      de: 'Entdecken Sie Assay-Hinweise, Rezeptorübersichten und wissenschaftliche Literaturreferenzen.',
      fr: 'Découvrez des notes d’essais, synthèses de voies réceptrices et références scientifiques.',
      es: 'Explore notas de ensayo, rutas receptoriales y referencias científicas para investigadores.',
    },
  },
  '/terms': {
    titles: {
      en: 'Terms of Service | Research Peptides EU',
      nl: 'Algemene Voorwaarden | Research Peptides EU',
      de: 'Nutzungsbedingungen | Research Peptides EU',
      fr: 'Conditions Générales | Research Peptides EU',
      es: 'Términos y Condiciones | Research Peptides EU',
    },
    h1: {
      en: 'Terms of Service',
      nl: 'Algemene Voorwaarden',
      de: 'Allgemeine Geschäftsbedingungen',
      fr: 'Conditions Générales d’Utilisation',
      es: 'Términos de Servicio',
    },
    blurb: {
      en: 'Terms governing laboratory research purchases, age attestation, EU jurisdiction, and research-use-only compliance.',
      nl: 'Voorwaarden voor laboratoriumonderzoeksaankopen, leeftijdsverklaring en EU-naleving.',
      de: 'Bedingungen für Forschungsbestellungen, Altersbestätigung und Research-Only-Compliance.',
      fr: 'Conditions régissant les achats pour recherche en laboratoire et la conformité UE.',
      es: 'Condiciones que regulan compras de investigación en laboratorio y cumplimiento en la UE.',
    },
  },
  '/privacy': {
    titles: {
      en: 'Privacy Policy & GDPR | Research Peptides EU',
      nl: 'Privacybeleid & AVG (GDPR) | Research Peptides EU',
      de: 'Datenschutzerklärung & DSGVO | Research Peptides EU',
      fr: 'Politique de Confidentialité & RGPD | Research Peptides EU',
      es: 'Política de Privacidad y RGPD | Research Peptides EU',
    },
    h1: {
      en: 'Privacy Policy & GDPR Compliance',
      nl: 'Privacybeleid & AVG-naleving',
      de: 'Datenschutzerklärung & DSGVO-Konformität',
      fr: 'Politique de Confidentialité & RGPD',
      es: 'Política de Privacidad y RGPD',
    },
    blurb: {
      en: 'How Research Peptides EU B.V. processes personal data, cookies, and order records in compliance with European GDPR.',
      nl: 'Hoe Research Peptides EU B.V. persoonsgegevens, cookies en bestellingen verwerkt volgens de AVG.',
      de: 'Wie Research Peptides EU B.V. personenbezogene Daten und Cookies DSGVO-konform verarbeitet.',
      fr: 'Traitement des données personnelles et cookies par Research Peptides EU B.V. selon le RGPD.',
      es: 'Cómo Research Peptides EU B.V. trata los datos personales y cookies conforme al RGPD europeo.',
    },
  },
  '/refund-returns': {
    titles: {
      en: 'Refund & Returns Policy | Research Peptides EU',
      nl: 'Retour- & Terugbetalingsbeleid | Research Peptides EU',
      de: 'Rückgabe- & Erstattungsrichtlinie | Research Peptides EU',
      fr: 'Politique de Retours & Remboursements | Research Peptides EU',
      es: 'Política de Devoluciones y Reembolsos | Research Peptides EU',
    },
    h1: {
      en: 'Refund & Returns Policy',
      nl: 'Retour- & Terugbetalingsbeleid',
      de: 'Rückgabe- & Erstattungsrichtlinie',
      fr: 'Politique de Retours et Remboursements',
      es: 'Política de Devoluciones y Reembolsos',
    },
    blurb: {
      en: 'Return eligibility, transit damage resolution, and refund procedures for Research Peptides EU orders.',
      nl: 'Retourvoorwaarden, transportschadeafhandeling en terugbetalingsprocedures voor EU-bestellingen.',
      de: 'Rückgabebedingungen, Transportschadensregulierung und Erstattungsverfahren für Bestellungen.',
      fr: 'Conditions de retour, prise en charge des dommages de transport et remboursements.',
      es: 'Elegibilidad de devoluciones, incidencias en tránsito y procedimientos de reembolso.',
    },
  },
  '/deals': {
    titles: {
      en: 'Year-End Winter Lab Dispatch: Up to 15% Off & €250 Free EU Shipping | Research Peptides EU',
      nl: 'Winter Lab Actie: Tot 15% Korting & Gratis EU Verzending vanaf €250 | Research Peptides EU',
      de: 'Winter Labor-Aktion: Bis zu 15% Rabatt & Gratis EU-Versand ab €250 | Research Peptides EU',
      fr: 'Offre Hiver Laboratoire : Jusqu’à -15% & Livraison UE Offerte dès 250€ | Research Peptides EU',
      es: 'Campaña Invierno Laboratorio: Hasta -15% y Envío UE Gratis desde 250€ | Research Peptides EU',
    },
    h1: {
      en: 'Year-End Winter Lab Dispatch Deals',
      nl: 'Eindejaars Winter Lab Aanbiedingen',
      de: 'Jahresend-Winter-Laborangebote',
      fr: 'Offres Spéciales Hiver Laboratoire',
      es: 'Ofertas de Invierno para Laboratorios',
    },
    blurb: {
      en: 'Save 10% at €150+ or 15% at €300+ (WINTER26) plus complimentary EU & UK shipping from €250 through 31 Dec 2026 on laboratory research peptides.',
      nl: 'Bespaar 10% vanaf €150 of 15% vanaf €300 (WINTER26) plus gratis EU- en VK-verzending vanaf €250 t/m 31 dec 2026.',
      de: 'Sparen Sie 10% ab €150 oder 15% ab €300 (WINTER26) sowie gratis EU- & UK-Versand ab €250 bis 31. Dez. 2026.',
      fr: 'Économisez 10% dès 150€ ou 15% dès 300€ (WINTER26) et profitez de la livraison UE/UK offerte dès 250€ jusqu’au 31 déc. 2026.',
      es: 'Ahorre 10% desde 150€ o 15% desde 300€ (WINTER26) más envío UE y UK gratis desde 250€ hasta el 31 de dic. de 2026.',
    },
  },
};

const STATIC_PATHS = Object.keys(PAGE_META);

type ProductRow = {
  id: string;
  title: string;
  slug: string | null;
  description: string | null;
  price: number;
  inventory: number | null;
  images: string[] | null;
  categories?: string[] | null;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(value: string): string {
  return escapeHtml(value).replace(/'/g, '&#39;');
}

function pickLocalized(entry: TitleEntry, locale: Locale): string {
  return entry[locale] ?? entry.en;
}

function localePath(locale: string, routePath: string): string {
  if (routePath === '/') return `/${locale}`;
  return `/${locale}${routePath}`;
}

function absoluteUrl(locale: string, routePath: string): string {
  return `${SITE_ORIGIN}${localePath(locale, routePath)}`;
}

function stripHtml(input: string): string {
  return input
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleForStatic(routePath: string, locale: Locale): string {
  const meta = PAGE_META[routePath];
  const localized = pickLocalized(meta.titles, locale);
  if (localized.includes('Research Peptides')) return localized;
  return `${localized} | ${BRAND}`;
}

function descriptionForLocale(locale: Locale): string {
  const map: Record<Locale, string> = {
    en: 'Research Peptides EU — buy research peptides online for European, UK and US laboratories. Third-party tested, EUR pricing, Netherlands dispatch across the EU and beyond.',
    es: 'Comprar péptidos de investigación en España y en toda Europa. Research Peptides EU: catálogo verificado, envío desde Países Bajos, EUR y documentación COA. Solo uso en laboratorio.',
    nl: 'Research Peptides EU — research chem peptide en research chemicals peptides voor Nederlandse laboratoria. Derde-partij getest, EUR, EU-distributie vanuit Nederland.',
    de: 'Research Peptides EU — peptide for research und research chemical peptides für europäische Labore. Drittgeprüft, EUR-Preise, Versand aus den Niederlanden.',
    fr: 'Research Peptides EU — european peptide / peptides eu pour laboratoires. Tests tiers, tarifs EUR, distribution UE depuis les Pays-Bas.',
  };
  return map[locale];
}

function organizationJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${SITE_ORIGIN}/#organization`,
    name: BRAND,
    legalName: LEGAL_ENTITY,
    url: SITE_ORIGIN,
    email: SUPPORT_EMAIL,
    logo: { '@type': 'ImageObject', url: DEFAULT_OG },
    image: DEFAULT_OG,
    description: BRAND_DESCRIPTION,
    areaServed: { '@type': 'Place', name: 'European Union' },
    address: { '@type': 'PostalAddress', ...HQ_ADDRESS },
    priceRange: '€€',
    openingHoursSpecification: [
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
        opens: '09:00',
        closes: '18:00',
      },
    ],
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'customer support',
      email: SUPPORT_EMAIL,
      areaServed: 'EU',
      availableLanguage: ['en', 'nl', 'de', 'fr', 'es'],
    },
  };
}

function websiteJsonLd(locale: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${SITE_ORIGIN}/#website`,
    name: BRAND,
    url: absoluteUrl(locale, '/'),
    inLanguage: locale,
    publisher: { '@id': `${SITE_ORIGIN}/#organization` },
    potentialAction: {
      '@type': 'SearchAction',
      target: `${SITE_ORIGIN}/${locale}/search?q={search_term_string}`,
      'query-input': 'required name=search_term_string',
    },
  };
}

function localBusinessJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    '@id': `${SITE_ORIGIN}/#localbusiness`,
    name: BRAND,
    legalName: LEGAL_ENTITY,
    url: SITE_ORIGIN,
    email: SUPPORT_EMAIL,
    logo: DEFAULT_OG,
    image: DEFAULT_OG,
    description: BRAND_DESCRIPTION,
    address: { '@type': 'PostalAddress', ...HQ_ADDRESS },
    priceRange: '€€',
    openingHoursSpecification: [
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
        opens: '09:00',
        closes: '18:00',
      },
    ],
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'customer support',
      email: SUPPORT_EMAIL,
      areaServed: 'EU',
      availableLanguage: ['en', 'nl', 'de', 'fr', 'es'],
    },
    areaServed: { '@type': 'Place', name: 'European Union' },
  };
}

function productJsonLd(product: ProductRow, locale: string, productPath: string) {
  const url = absoluteUrl(locale, productPath);
  const images = (product.images ?? []).filter(Boolean);
  const inStock = Number(product.inventory ?? 0) > 0;
  const availability = inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock';
  const eligible = isProductWholesaleEligible(product, DEFAULT_WHOLESALE_CONFIG);
  const tiers = eligible ? getTiers(product, DEFAULT_WHOLESALE_CONFIG) : [];
  const tierOffers = tiers.map((tier) => ({
    '@type': 'Offer',
    name: `${tier.label} (${tier.minQty}${tier.maxQty ? `–${tier.maxQty}` : '+'} units)`,
    url,
    priceCurrency: 'EUR',
    price: tier.unitPrice,
    availability,
    itemCondition: 'https://schema.org/NewCondition',
    seller: { '@id': `${SITE_ORIGIN}/#organization` },
    eligibleQuantity: {
      '@type': 'QuantitativeValue',
      minValue: tier.minQty,
      ...(tier.maxQty != null ? { maxValue: tier.maxQty } : {}),
    },
  }));

  const offersBlock =
    tierOffers.length > 1
      ? {
          '@type': 'AggregateOffer',
          url,
          priceCurrency: 'EUR',
          lowPrice: Math.min(...tierOffers.map((o) => o.price)),
          highPrice: Math.max(...tierOffers.map((o) => o.price)),
          offerCount: tierOffers.length,
          offers: tierOffers,
        }
      : {
          '@type': 'Offer',
          url,
          priceCurrency: 'EUR',
          price: Number(product.price) || 0,
          availability,
          itemCondition: 'https://schema.org/NewCondition',
          seller: { '@id': `${SITE_ORIGIN}/#organization` },
        };

  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.title,
    description: product.description ? stripHtml(product.description).slice(0, 500) : undefined,
    image: images.length ? images : undefined,
    sku: product.slug ?? String(product.id),
    url,
    brand: { '@type': 'Brand', name: BRAND },
    offers: offersBlock,
  };
}

function itemListJsonLd(products: ProductRow[], locale: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: `${BRAND} catalog`,
    numberOfItems: Math.min(products.length, 48),
    itemListElement: products.slice(0, 48).map((product, index) => {
      const pPath = `/product/${String(product.slug).trim()}`;
      return {
        '@type': 'ListItem',
        position: index + 1,
        name: product.title,
        url: absoluteUrl(locale, pPath),
      };
    }),
  };
}

function hreflangTags(routePath: string): string {
  const lines = ALL_LOCALES.map(
    (locale) =>
      `<link rel="alternate" hreflang="${locale}" href="${escapeAttr(absoluteUrl(locale, routePath))}" data-rp-hreflang="1" />`,
  );
  lines.push(
    `<link rel="alternate" hreflang="x-default" href="${escapeAttr(absoluteUrl('en', routePath))}" data-rp-hreflang="1" />`,
  );
  return lines.join('\n    ');
}

function jsonLdScript(data: unknown | unknown[]): string {
  const payload = Array.isArray(data) ? data : [data];
  return payload
    .map(
      (block) =>
        `<script type="application/ld+json">${JSON.stringify(block).replace(/</g, '\\u003c')}</script>`,
    )
    .join('\n    ');
}

function formatEur(amount: number): string {
  try {
    return new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' }).format(amount);
  } catch {
    return `€${amount.toFixed(2)}`;
  }
}

function buildHeadInjection(opts: {
  locale: Locale;
  routePath: string;
  title: string;
  description: string;
  ogType?: string;
  ogImage?: string;
  jsonLd: unknown[];
}): string {
  const canonical = absoluteUrl(opts.locale, opts.routePath);
  const ogImage = opts.ogImage || DEFAULT_OG;
  return `
    <title>${escapeHtml(opts.title)}</title>
    <meta name="description" content="${escapeAttr(opts.description)}" data-rp-seo="1" />
    <link rel="canonical" href="${escapeAttr(canonical)}" data-rp-seo="1" />
    <meta property="og:title" content="${escapeAttr(opts.title)}" data-rp-seo="1" />
    <meta property="og:description" content="${escapeAttr(opts.description)}" data-rp-seo="1" />
    <meta property="og:url" content="${escapeAttr(canonical)}" data-rp-seo="1" />
    <meta property="og:type" content="${escapeAttr(opts.ogType ?? 'website')}" data-rp-seo="1" />
    <meta property="og:site_name" content="${escapeAttr(BRAND)}" data-rp-seo="1" />
    <meta property="og:image" content="${escapeAttr(ogImage)}" data-rp-seo="1" />
    <meta name="twitter:card" content="summary_large_image" data-rp-seo="1" />
    <meta name="twitter:title" content="${escapeAttr(opts.title)}" data-rp-seo="1" />
    <meta name="twitter:description" content="${escapeAttr(opts.description)}" data-rp-seo="1" />
    ${hreflangTags(opts.routePath)}
    ${jsonLdScript(opts.jsonLd)}
  `.trim();
}

function buildBodyMain(opts: {
  locale: Locale;
  routePath: string;
  h1: string;
  blurb: string;
  extraHtml?: string;
}): string {
  const home = localePath(opts.locale, '/');
  const shop = localePath(opts.locale, '/shop');
  return `
    <div data-rp-prerender="1">
      <a href="${escapeAttr(home)}" style="position:absolute;left:-9999px">Skip to content</a>
      <header>
        <p><a href="${escapeAttr(home)}">${escapeHtml(BRAND)}</a></p>
        <nav aria-label="Primary">
          <a href="${escapeAttr(shop)}">Shop</a>
          · <a href="${escapeAttr(localePath(opts.locale, '/wholesale'))}">Wholesale</a>
          · <a href="${escapeAttr(localePath(opts.locale, '/faq'))}">FAQ</a>
          · <a href="${escapeAttr(localePath(opts.locale, '/peptide-guide'))}">Peptide guide</a>
          · <a href="${escapeAttr(localePath(opts.locale, '/contact'))}">Contact</a>
        </nav>
      </header>
      <main id="main-content">
        <h1>${escapeHtml(opts.h1)}</h1>
        <p>${escapeHtml(opts.blurb)}</p>
        ${opts.extraHtml ?? ''}
        <p><strong>Research use only.</strong> Not for human consumption. EU laboratory supply.</p>
      </main>
      <footer>
        <p>${escapeHtml(BRAND)} — Vivaldistraat 19, 5283 KP Boxtel, Netherlands · <a href="mailto:${escapeAttr(SUPPORT_EMAIL)}">${escapeHtml(SUPPORT_EMAIL)}</a></p>
      </footer>
    </div>
  `.trim();
}

function injectIntoTemplate(
  template: string,
  locale: Locale,
  headInjection: string,
  bodyMain: string,
): string {
  let html = template;

  // lang attribute
  html = html.replace(/<html\s+lang="[^"]*"/i, `<html lang="${locale}"`);

  // Replace default <title>…</title>
  if (/<title>[\s\S]*?<\/title>/i.test(html)) {
    html = html.replace(/<title>[\s\S]*?<\/title>/i, '');
  }

  // Remove shell description so we don't duplicate
  html = html.replace(/<meta\s+name="description"[^>]*>/i, '');

  // Inject head block before </head>
  html = html.replace(/<\/head>/i, `    ${headInjection}\n  </head>`);

  // Inject prerender body into #root
  if (!/<div id="root"><\/div>/i.test(html)) {
    throw new Error('Expected empty <div id="root"></div> in dist/index.html');
  }
  html = html.replace(
    /<div id="root"><\/div>/i,
    `<div id="root">${bodyMain}</div>`,
  );

  return html;
}

function writeRouteHtml(distDir: string, locale: string, routePath: string, html: string) {
  const urlPath = localePath(locale, routePath); // /en or /en/shop
  const outDir = path.join(distDir, ...urlPath.split('/').filter(Boolean));
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, 'index.html');
  fs.writeFileSync(outFile, html, 'utf8');
  return outFile;
}

async function fetchProducts(): Promise<ProductRow[]> {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY;
  if (!url || !key) {
    console.warn('[prerender] No Supabase credentials — skipping product pages.');
    return [];
  }
  const supabase = createClient(url, key);
  const { data, error } = await supabase
    .from('products')
    .select('id, title, slug, description, price, inventory, images, categories')
    .not('slug', 'is', null)
    .order('title', { ascending: true })
    .limit(2000);
  if (error) {
    console.warn('[prerender] Product fetch failed:', error.message);
    return [];
  }
  return (data ?? []).filter((row) => row.slug && String(row.slug).trim()) as ProductRow[];
}

type CategoryRow = {
  name: string;
  slug: string;
  description?: string | null;
};

async function fetchCategories(): Promise<CategoryRow[]> {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return [];
  const supabase = createClient(url, key);
  const { data, error } = await supabase
    .from('categories')
    .select('name, slug, description')
    .not('slug', 'is', null)
    .order('name', { ascending: true })
    .limit(500);
  if (error) {
    console.warn('[prerender] Category fetch failed:', error.message);
    return [];
  }
  return (data ?? []).filter((row) => row.slug && String(row.slug).trim()) as CategoryRow[];
}

type BlogRow = {
  id: string;
  title?: string | null;
  content?: string | null;
  image_url?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

function blogSlugFromRow(row: BlogRow): string {
  const id = String(row.id || '').trim();
  const looksLikeUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
  if (id && !looksLikeUuid) return id;
  const base =
    String(row.title || 'post')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'post';
  const shortId = id.replace(/-/g, '').slice(0, 8);
  return shortId ? `${base}-${shortId}` : base;
}

async function fetchBlogPosts(): Promise<BlogRow[]> {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return [];
  const supabase = createClient(url, key);
  const { data, error } = await supabase
    .from('blog_posts')
    .select('id, title, content, image_url, created_at, updated_at')
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) {
    console.warn('[prerender] Blog fetch failed:', error.message);
    return [];
  }
  return (data ?? []) as BlogRow[];
}

async function main() {
  const distDir = path.join(process.cwd(), 'dist');
  const templatePath = path.join(distDir, 'index.html');
  if (!fs.existsSync(templatePath)) {
    throw new Error('dist/index.html missing — run vite build first');
  }
  const template = fs.readFileSync(templatePath, 'utf8');
  const [products, categories, blogPosts] = await Promise.all([
    fetchProducts(),
    fetchCategories(),
    fetchBlogPosts(),
  ]);

  let written = 0;

  for (const locale of PRERENDER_LOCALES) {
    for (const routePath of STATIC_PATHS) {
      const meta = PAGE_META[routePath];
      const title = titleForStatic(routePath, locale);
      const description =
        routePath === '/' || routePath === '/shop' || routePath === '/wholesale' || pickLocalized(meta.blurb, locale).length > 40
          ? pickLocalized(meta.blurb, locale)
          : descriptionForLocale(locale);
      const jsonLd: unknown[] = [
        organizationJsonLd(),
        websiteJsonLd(locale),
        localBusinessJsonLd(),
      ];
      if (routePath === '/shop' && products.length > 0) {
        jsonLd.push(itemListJsonLd(products, locale));
      }
      if (routePath === '/about-us') {
        jsonLd.push({
          '@context': 'https://schema.org',
          '@type': 'AboutPage',
          name: title,
          url: absoluteUrl(locale, '/about-us'),
          inLanguage: locale,
          isPartOf: { '@id': `${SITE_ORIGIN}/#website` },
          about: { '@id': `${SITE_ORIGIN}/#organization` },
        });
      }
      if (routePath === '/contact') {
        jsonLd.push({
          '@context': 'https://schema.org',
          '@type': 'ContactPage',
          name: title,
          url: absoluteUrl(locale, '/contact'),
          inLanguage: locale,
          isPartOf: { '@id': `${SITE_ORIGIN}/#website` },
          mainEntity: { '@id': `${SITE_ORIGIN}/#organization` },
        });
      }
      if (routePath === '/peptide-calculator') {
        jsonLd.push({
          '@context': 'https://schema.org',
          '@type': 'SoftwareApplication',
          name: 'Research Peptides EU Reconstitution Calculator',
          applicationCategory: 'ScienceApplication',
          operatingSystem: 'Any (Web)',
          url: absoluteUrl(locale, '/peptide-calculator'),
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
          provider: { '@id': `${SITE_ORIGIN}/#organization` },
        });
      }
      if (routePath === '/faq') {
        jsonLd.push({
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: [
            {
              '@type': 'Question',
              name: 'Are Research Peptides EU products intended for laboratory research only?',
              acceptedAnswer: {
                '@type': 'Answer',
                text: 'Yes. All peptides and reagents are supplied exclusively for controlled in-vitro laboratory research and are not for human or veterinary use.',
              },
            },
            {
              '@type': 'Question',
              name: 'Where do Research Peptides EU orders dispatch from?',
              acceptedAnswer: {
                '@type': 'Answer',
                text: `Orders dispatch from Boxtel, Netherlands (${HQ_ADDRESS.streetAddress}, ${HQ_ADDRESS.postalCode} ${HQ_ADDRESS.addressLocality}) across the European Union with EUR pricing.`,
              },
            },
          ],
        });
      }
      if (routePath === '/deals') {
        jsonLd.push({
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: absoluteUrl(locale, '/') },
            { '@type': 'ListItem', position: 2, name: 'Year-End Winter Lab Dispatch', item: absoluteUrl(locale, '/deals') },
          ],
        });
        jsonLd.push({
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: [
            {
              '@type': 'Question',
              name: 'How does the Year-End Winter Lab Dispatch offer work at Research Peptides EU?',
              acceptedAnswer: {
                '@type': 'Answer',
                text: 'Eligible regular-priced retail orders automatically unlock 10% off at €150+ or 15% off at €300+ through December 31, 2026 (23:59 CET), alongside complimentary EU and UK shipping starting from €250.',
              },
            },
            {
              '@type': 'Question',
              name: 'Which products are excluded from seasonal spend tiers?',
              acceptedAnswer: {
                '@type': 'Answer',
                text: 'Items already carrying a reduced sale price and orders receiving 10+ unit wholesale bulk tiers are excluded from stacking extra seasonal discounts.',
              },
            },
          ],
        });
      }
      if (routePath === '/wholesale') {
        jsonLd.push({
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: absoluteUrl(locale, '/') },
            { '@type': 'ListItem', position: 2, name: 'Wholesale', item: absoluteUrl(locale, '/wholesale') },
          ],
        });
        jsonLd.push({
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: [
            {
              '@type': 'Question',
              name: 'What is the minimum order quantity (MOQ) for wholesale pricing?',
              acceptedAnswer: {
                '@type': 'Answer',
                text: `Automatic quantity-tier discounts start at ${DEFAULT_WHOLESALE_CONFIG.globalMoq} units on eligible compounds with no login or approval required.`,
              },
            },
            {
              '@type': 'Question',
              name: 'How are European bulk peptide orders shipped and paid?',
              acceptedAnswer: {
                '@type': 'Answer',
                text: 'Orders dispatch from Boxtel, Netherlands across Europe with free EU/UK shipping on Bulk 3+ (25+ units) or qualifying orders, and support Cryptocurrency (-10% extra discount) or Bank Transfer (€100+).',
              },
            },
            {
              '@type': 'Question',
              name: 'Can I get an invoice before I pay?',
              acceptedAnswer: {
                '@type': 'Answer',
                text: 'Yes. Select your products and quantities in the Bulk Order Builder, then click "Download your invoice" for a server-validated Proforma Invoice PDF or "Send invoice by email" to receive it with a Resume Order link.',
              },
            },
          ],
        });
      }

      let extraHtml = '';
      if (routePath === '/deals') {
        jsonLd.push({
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: absoluteUrl(locale, '/') },
            { '@type': 'ListItem', position: 2, name: 'Year-End Winter Lab Dispatch', item: absoluteUrl(locale, '/deals') },
          ],
        });
        jsonLd.push({
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: [
            {
              '@type': 'Question',
              name: 'How does the Year-End Winter Lab Dispatch offer work at Research Peptides EU?',
              acceptedAnswer: {
                '@type': 'Answer',
                text: 'Eligible regular-priced retail orders automatically unlock 10% off at €150+ or 15% off at €300+ through December 31, 2026 (23:59 CET), alongside complimentary EU and UK shipping starting from €250.',
              },
            },
            {
              '@type': 'Question',
              name: 'Which products are excluded from seasonal spend tiers?',
              acceptedAnswer: {
                '@type': 'Answer',
                text: 'Items already carrying a reduced sale price and orders receiving 10+ unit wholesale bulk tiers are excluded from stacking extra seasonal discounts.',
              },
            },
          ],
        });
      }
      if (routePath === '/wholesale') {
        extraHtml = `
          <section>
            <h2>Public Quantity Tier Discounts</h2>
            <ul>
              <li>Retail (1–5 units): Standard EUR catalog pricing</li>
              <li>Bulk 1 (6–11 units): 10% automatic discount</li>
              <li>Bulk 2 (12–24 units): 15% automatic discount (Most popular)</li>
              <li>Bulk 3 (25–49 units): 20% automatic discount + Free EU/UK shipping</li>
              <li>Bulk 4 (50–99 units): 25% automatic discount + Free EU/UK shipping</li>
              <li>Bulk 5 (100+ units): 30% automatic discount (Best value) + Free EU/UK shipping</li>
            </ul>
            <h2>European Laboratory Bulk Supply</h2>
            <p>${escapeHtml(BRAND)} supplies European laboratories, university departments, and analytical facilities with third-party tested peptides, SARMs, and reconstitution water in EUR from our Netherlands hub. Browse <a href="${escapeAttr(localePath(locale, '/shop'))}">the full catalog</a>, <a href="${escapeAttr(localePath(locale, '/coas'))}">COA library</a>, and <a href="${escapeAttr(localePath(locale, '/shipping'))}">EU shipping options</a>.</p>
          </section>
        `;
      }
      if (routePath === '/shop' && products.length > 0) {
        const links = products
          .slice(0, 60)
          .map((p) => {
            const href = localePath(locale, `/product/${String(p.slug).trim()}`);
            return `<li><a href="${escapeAttr(href)}">${escapeHtml(p.title)}</a></li>`;
          })
          .join('');
        extraHtml = `<ul>${links}</ul>`;
      }
      if (routePath === '/blog' && blogPosts.length > 0) {
        const links = blogPosts
          .slice(0, 60)
          .map((post) => {
            const bSlug = blogSlugFromRow(post);
            const href = localePath(locale, `/blog/${bSlug}`);
            return `<li><a href="${escapeAttr(href)}">${escapeHtml(String(post.title || bSlug))}</a></li>`;
          })
          .join('');
        extraHtml = `<ul>${links}</ul>`;
      }
      if (routePath === '/categories' && categories.length > 0) {
        const links = categories
          .map((c) => {
            const href = localePath(locale, `/category/${String(c.slug).trim()}`);
            return `<li><a href="${escapeAttr(href)}">${escapeHtml(c.name)}</a></li>`;
          })
          .join('');
        extraHtml = `<ul>${links}</ul>`;
      }

      const head = buildHeadInjection({
        locale,
        routePath,
        title,
        description,
        jsonLd,
      });
      const body = buildBodyMain({
        locale,
        routePath,
        h1: pickLocalized(meta.h1, locale),
        blurb: pickLocalized(meta.blurb, locale),
        extraHtml,
      });
      const html = injectIntoTemplate(template, locale, head, body);
      writeRouteHtml(distDir, locale, routePath, html);
      written += 1;
    }

    for (const category of categories) {
      const slug = String(category.slug).trim();
      const routePath = `/category/${slug}`;
      const title = `${category.name} Research Peptides | ${BRAND}`;
      const description =
        (category.description && String(category.description).trim()) ||
        `${category.name} research compounds — EUR pricing, EU dispatch, laboratory use only.`;
      const matching = products.filter((p) =>
        (p.categories ?? []).some((c) => String(c).toLowerCase() === slug.toLowerCase()),
      );
      const jsonLd = [
        organizationJsonLd(),
        websiteJsonLd(locale),
        itemListJsonLd(matching.length ? matching : products.slice(0, 12), locale),
        {
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: absoluteUrl(locale, '/') },
            { '@type': 'ListItem', position: 2, name: 'Categories', item: absoluteUrl(locale, '/categories') },
            { '@type': 'ListItem', position: 3, name: category.name, item: absoluteUrl(locale, routePath) },
          ],
        },
      ];
      const productLinks = matching
        .slice(0, 40)
        .map((p) => {
          const href = localePath(locale, `/product/${String(p.slug).trim()}`);
          return `<li><a href="${escapeAttr(href)}">${escapeHtml(p.title)}</a></li>`;
        })
        .join('');
      const head = buildHeadInjection({
        locale,
        routePath,
        title,
        description: description.slice(0, 160),
        jsonLd,
      });
      const body = buildBodyMain({
        locale,
        routePath,
        h1: `${category.name} research peptides`,
        blurb: description,
        extraHtml: productLinks
          ? `<ul>${productLinks}</ul>`
          : `<p><a href="${escapeAttr(localePath(locale, '/shop'))}">Browse full catalog</a></p>`,
      });
      const html = injectIntoTemplate(template, locale, head, body);
      writeRouteHtml(distDir, locale, routePath, html);
      written += 1;
    }

    for (const product of products) {
      const slug = String(product.slug).trim();
      const routePath = `/product/${slug}`;
      const plain = stripHtml(String(product.description || '')).slice(0, 160);
      const title = `${product.title} | ${BRAND}`;
      const description =
        plain || `Research-grade ${product.title} — EUR pricing, EU dispatch. Laboratory research use only.`;
      const ogImage = product.images?.[0] || DEFAULT_OG;
      const jsonLd = [
        organizationJsonLd(),
        websiteJsonLd(locale),
        productJsonLd(product, locale, routePath),
        {
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: absoluteUrl(locale, '/') },
            { '@type': 'ListItem', position: 2, name: 'Shop', item: absoluteUrl(locale, '/shop') },
            { '@type': 'ListItem', position: 3, name: product.title, item: absoluteUrl(locale, routePath) },
          ],
        },
      ];
      const head = buildHeadInjection({
        locale,
        routePath,
        title,
        description,
        ogType: 'product',
        ogImage,
        jsonLd,
      });
      const priceLine = formatEur(Number(product.price) || 0);
      const body = buildBodyMain({
        locale,
        routePath,
        h1: product.title,
        blurb: description,
        extraHtml: `
          <p><strong>Price:</strong> ${escapeHtml(priceLine)} EUR</p>
          <p><a href="${escapeAttr(localePath(locale, '/shop'))}">Browse full catalog</a>
          · <a href="${escapeAttr(localePath(locale, '/coas'))}">COA library</a></p>
        `,
      });
      const html = injectIntoTemplate(template, locale, head, body);
      writeRouteHtml(distDir, locale, routePath, html);
      written += 1;
    }

    for (const post of blogPosts) {
      const bSlug = blogSlugFromRow(post);
      const routePath = `/blog/${bSlug}`;
      const postTitle = String(post.title || 'Research Article');
      const rawMarkdown = String(post.content || '');
      const plainExcerpt = stripHtml(rawMarkdown.replace(/[#*_`>[\]()]/g, ' '))
        .slice(0, 160)
        .trim();
      const title = `${postTitle} | ${BRAND} Journal`;
      const description =
        plainExcerpt || `${postTitle} — European laboratory peptide research guide from ${BRAND}.`;
      const postUrl = absoluteUrl(locale, routePath);
      const ogImage = post.image_url || DEFAULT_OG;
      const faqSectionMatch = /^##\s+(?:Frequently Asked Questions|FAQ)\b[^\n]*\n([\s\S]*?)(?=\n##\s|$)/im.exec(
        rawMarkdown.replace(/\r\n/g, '\n'),
      );
      const faqEntities: Array<{ '@type': 'Question'; name: string; acceptedAnswer: { '@type': 'Answer'; text: string } }> = [];
      if (faqSectionMatch) {
        const qRegex = /^###\s+(.+?)\n+([\s\S]*?)(?=\n###\s|$)/gm;
        let qMatch: RegExpExecArray | null;
        while ((qMatch = qRegex.exec(faqSectionMatch[1])) !== null) {
          const question = stripHtml(qMatch[1].replace(/[*_`[\]()]/g, '')).trim();
          const answer = stripHtml(qMatch[2].replace(/[*_`[\]()]/g, '')).trim();
          if (question && answer) {
            faqEntities.push({
              '@type': 'Question',
              name: question,
              acceptedAnswer: { '@type': 'Answer', text: answer },
            });
          }
        }
      }
      const jsonLd: Record<string, unknown>[] = [
        organizationJsonLd(),
        websiteJsonLd(locale),
        {
          '@context': 'https://schema.org',
          '@type': 'BlogPosting',
          headline: postTitle,
          description,
          image: [ogImage],
          inLanguage: locale,
          mainEntityOfPage: { '@type': 'WebPage', '@id': postUrl },
          datePublished: post.created_at || new Date().toISOString(),
          dateModified: post.updated_at || post.created_at || new Date().toISOString(),
          author: { '@type': 'Organization', name: `${BRAND} Editorial Board` },
          publisher: { '@id': `${SITE_ORIGIN}/#organization` },
          isPartOf: { '@id': `${SITE_ORIGIN}/#website` },
        },
        {
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: absoluteUrl(locale, '/') },
            { '@type': 'ListItem', position: 2, name: 'Research Journal', item: absoluteUrl(locale, '/blog') },
            { '@type': 'ListItem', position: 3, name: postTitle, item: postUrl },
          ],
        },
      ];
      if (faqEntities.length > 0) {
        jsonLd.push({
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: faqEntities,
        });
      }
      const head = buildHeadInjection({
        locale,
        routePath,
        title,
        description,
        ogType: 'article',
        ogImage,
        jsonLd,
      });
      const bodyPreview = stripHtml(String(post.content || '').replace(/[#*_`>[\]()]/g, ' ')).slice(0, 1200);
      const body = buildBodyMain({
        locale,
        routePath,
        h1: postTitle,
        blurb: description,
        extraHtml: `
          <article>
            <p>${escapeHtml(bodyPreview)}</p>
            <p><a href="${escapeAttr(localePath(locale, '/blog'))}">Back to Research Journal</a>
            · <a href="${escapeAttr(localePath(locale, '/shop'))}">Browse peptide catalog</a></p>
          </article>
        `,
      });
      const html = injectIntoTemplate(template, locale, head, body);
      writeRouteHtml(distDir, locale, routePath, html);
      written += 1;
    }
  }

  // Manifest for verification / debugging
  const manifest = {
    generatedAt: new Date().toISOString(),
    origin: SITE_ORIGIN,
    locales: [...PRERENDER_LOCALES],
    staticPaths: STATIC_PATHS,
    categoryCount: categories.length,
    productCount: products.length,
    blogCount: blogPosts.length,
    pagesWritten: written,
  };
  fs.writeFileSync(path.join(distDir, 'prerender-manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(
    `[prerender] Wrote ${written} HTML pages (${PRERENDER_LOCALES.length} locales × ${STATIC_PATHS.length} static + ${categories.length} categories + ${products.length} products + ${blogPosts.length} blogs) → ${distDir}`,
  );
  if (products.length === 0) {
    console.warn('[prerender] Warning: 0 products prerendered. Set SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (or VITE_SUPABASE_*) for catalog pages.');
  }
}

main().catch((err) => {
  console.error('[prerender] Failed:', err);
  process.exit(1);
});
