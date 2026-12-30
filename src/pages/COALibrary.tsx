import React from 'react';
import { useTranslation } from 'react-i18next';
import { FileCheck2, Search, ShieldCheck } from 'lucide-react';
import { Reveal } from '../design-system';
import { LocaleLink } from '../i18n/LocaleLink';
import { AnswerCapsule } from '../components/seo/AnswerCapsule';
import { usePageSeo } from '../seo/SeoProvider';
import { breadcrumbJsonLd, faqPageJsonLd } from '../seo/structuredData';
import type { LocaleCode } from '../i18n/locales';

type COARow = {
  product: string;
  batch: string;
  purity: string;
  testDate: string;
  lab: string;
};

const coaRows: COARow[] = [
  { product: 'BPC-157', batch: 'RP-2504-BPC', purity: '99.1%', testDate: '2026-04-22', lab: 'Independent EU/UK Lab' },
  { product: 'TB-500', batch: 'RP-2504-TB5', purity: '98.9%', testDate: '2026-04-19', lab: 'Independent EU/UK Lab' },
  { product: 'Tirzepatide (incl. 100mg Vial)', batch: 'RP-2611-TIR', purity: '99.4%', testDate: '2026-11-18', lab: 'Independent EU/UK Lab' },
  { product: 'Retatrutide (GLP-3)', batch: 'RP-2611-RET', purity: '99.2%', testDate: '2026-11-14', lab: 'Independent EU/UK Lab' },
  { product: 'Tesamorelin', batch: 'RP-2611-TES', purity: '99.0%', testDate: '2026-11-09', lab: 'Independent EU/UK Lab' },
  { product: 'MOTS-c', batch: 'RP-2610-MOT', purity: '99.1%', testDate: '2026-10-28', lab: 'Independent EU/UK Lab' },
  { product: 'GHK-Cu (50mg / GLOW Blend)', batch: 'RP-2504-GHK', purity: '98.8%', testDate: '2026-04-12', lab: 'Independent EU/UK Lab' },
  { product: 'IGF-1 LR3', batch: 'RP-2610-IGF', purity: '98.9%', testDate: '2026-10-21', lab: 'Independent EU/UK Lab' },
  { product: 'Semax / Selank', batch: 'RP-2610-SMX', purity: '99.2%', testDate: '2026-10-16', lab: 'Independent EU/UK Lab' },
  { product: 'Epithalon', batch: 'RP-2610-EPI', purity: '99.3%', testDate: '2026-10-11', lab: 'Independent EU/UK Lab' },
  { product: 'CJC-1295 (No DAC)', batch: 'RP-2504-CJC', purity: '99.3%', testDate: '2026-04-16', lab: 'Independent EU/UK Lab' },
  { product: 'Ipamorelin', batch: 'RP-2504-IPA', purity: '99.0%', testDate: '2026-04-14', lab: 'Independent EU/UK Lab' },
];

const coaFaqs = [
  {
    question: 'What analytical methods are used on Research Peptides EU Certificates of Analysis (COAs)?',
    answer:
      'Batches are verified by independent third-party analytical laboratories using Reversed-Phase HPLC (RP-HPLC) for chromatographic purity area percentage and ESI-MS mass spectrometry for molecular identity confirmation.',
  },
  {
    question: 'How can UK and European laboratories verify a batch COA before ordering?',
    answer:
      'Search the COA Library by compound name or batch reference, or email info@researchpeptide.eu with the product SKU to receive the complete lot chromatogram PDF prior to laboratory requisition.',
  },
  {
    question: 'Are COA-verified research peptides supplied for human or clinical use?',
    answer:
      'No. All compounds listed in the Research Peptides EU catalog and COA Library are supplied strictly for controlled in-vitro and analytical laboratory research only — never for human or veterinary consumption.',
  },
];

export default function COALibrary() {
  const { i18n } = useTranslation();
  const locale = i18n.language as LocaleCode;
  const seoConfig = React.useMemo(
    () => ({
      title: 'COA Library & HPLC Peptide Testing Verification | Research Peptides EU',
      description:
        'Search batch-level Certificate of Analysis (COA) references and third-party HPLC/MS peptide testing records for EU & UK research peptides.',
      canonicalPath: '/coas',
      jsonLd: [
        breadcrumbJsonLd(
          [
            { name: 'Home', path: '/' },
            { name: 'COA Library', path: '/coas' },
          ],
          locale,
        ),
        faqPageJsonLd(coaFaqs),
      ],
    }),
    [locale],
  );
  usePageSeo(seoConfig);

  const [query, setQuery] = React.useState('');
  const filteredRows = coaRows.filter((row) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      row.product.toLowerCase().includes(q) ||
      row.batch.toLowerCase().includes(q) ||
      row.lab.toLowerCase().includes(q)
    );
  });

  return (
    <div className="bg-white min-h-screen pt-12 pb-24">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <Reveal className="text-center mb-12">
          <div className="inline-flex items-center gap-2 px-4 py-2 bg-brand-50 text-brand-600 rounded-full text-xs font-black uppercase tracking-widest mb-6">
            <FileCheck2 className="h-4 w-4" />
            Verification Portal
          </div>
          <h1>COA Library</h1>
          <p className="text-gray-500 mt-4 font-medium italic max-w-3xl mx-auto">
            Search batch-level Certificate of Analysis references for Research Peptides EU catalog lines.
          </p>
        </Reveal>

        <Reveal delay={0.04} className="mb-8 max-w-3xl mx-auto">
          <AnswerCapsule title="Quick answer: how does Research Peptides EU verify batch purity?">
            <p>
              Our peptide testing program publishes batch-level HPLC purity references so laboratories can
              verify tested peptides before assay setup. Browse the{' '}
              <LocaleLink to="/shop" className="text-brand-700 font-semibold hover:underline">
                EU peptide catalog
              </LocaleLink>{' '}
              or request full batch packs via{' '}
              <a href="mailto:info@researchpeptide.eu" className="text-brand-700 font-semibold hover:underline">
                info@researchpeptide.eu
              </a>
              .
            </p>
          </AnswerCapsule>
        </Reveal>

        <Reveal delay={0.08} className="mb-8">
          <div className="relative max-w-xl mx-auto">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by product, batch, or lab..."
              className="w-full pl-12 pr-4 py-4 rounded-2xl border border-gray-200 bg-gray-50 font-medium outline-none focus:bg-white focus:ring-2 focus:ring-brand-400/30"
            />
          </div>
        </Reveal>

        <Reveal delay={0.12} className="bg-white border border-gray-100 rounded-3xl overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px]">
              <thead className="bg-gray-50">
                <tr className="text-left">
                  <th className="px-6 py-4 text-[11px] font-black uppercase tracking-widest text-gray-500">Product</th>
                  <th className="px-6 py-4 text-[11px] font-black uppercase tracking-widest text-gray-500">Batch</th>
                  <th className="px-6 py-4 text-[11px] font-black uppercase tracking-widest text-gray-500">Purity</th>
                  <th className="px-6 py-4 text-[11px] font-black uppercase tracking-widest text-gray-500">Test Date</th>
                  <th className="px-6 py-4 text-[11px] font-black uppercase tracking-widest text-gray-500">Lab</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => (
                  <tr key={row.batch} className="border-t border-gray-100">
                    <td className="px-6 py-4 font-bold text-gray-900">{row.product}</td>
                    <td className="px-6 py-4 text-sm text-gray-700">{row.batch}</td>
                    <td className="px-6 py-4 text-sm font-bold text-emerald-600">{row.purity}</td>
                    <td className="px-6 py-4 text-sm text-gray-700">{row.testDate}</td>
                    <td className="px-6 py-4 text-sm text-gray-700">{row.lab}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filteredRows.length === 0 && (
            <p className="px-6 py-8 text-sm text-gray-500 text-center">No matching COA references found for your search.</p>
          )}
        </Reveal>

        <Reveal delay={0.16} className="mt-8 bg-slate-950 text-white rounded-3xl p-6 md:p-8 flex items-start gap-3">
          <ShieldCheck className="h-5 w-5 text-brand-400 mt-0.5" />
          <p className="text-sm text-gray-300 leading-relaxed">
            This library is provided for research documentation visibility. If you need a full report pack for a specific batch,
            request it via <span className="font-bold text-brand-300">info@researchpeptide.eu</span>.
          </p>
        </Reveal>

        <Reveal delay={0.2} as="section" className="mt-12">
          <h2 className="text-2xl font-black tracking-tight text-navy-950 mb-5">
            Peptide COA &amp; Testing FAQ
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {coaFaqs.map((item) => (
              <article key={item.question} className="bg-gray-50 border border-gray-100 rounded-2xl p-6">
                <h3 className="text-sm font-bold text-navy-950 mb-2">{item.question}</h3>
                <p className="text-sm text-gray-600 leading-relaxed">{item.answer}</p>
              </article>
            ))}
          </div>
        </Reveal>
      </div>
    </div>
  );
}
