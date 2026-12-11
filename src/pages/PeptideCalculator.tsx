import React from 'react';
import { useTranslation } from 'react-i18next';
import { Calculator, Sigma } from 'lucide-react';
import { Reveal } from '../design-system';
import { LocaleLink } from '../i18n/LocaleLink';
import { ResearchLinkHub } from '../components/seo/ResearchLinkHub';
import { usePageSeo } from '../seo/SeoProvider';
import { breadcrumbJsonLd, softwareApplicationJsonLd } from '../seo/structuredData';
import type { LocaleCode } from '../i18n/locales';

function round(value: number) {
  return Math.round(value * 10000) / 10000;
}

export default function PeptideCalculator() {
  const { i18n } = useTranslation();
  const locale = i18n.language as LocaleCode;
  const seoConfig = React.useMemo(
    () => ({
      title: 'Peptide Reconstitution Calculator | Research Peptides EU',
      description:
        'Free laboratory peptide reconstitution calculator for bacteriostatic water dilution ratios, concentration (mcg/mL), and aliquot volumes.',
      canonicalPath: '/peptide-calculator',
      jsonLd: [
        softwareApplicationJsonLd(locale),
        breadcrumbJsonLd(
          [
            { name: 'Home', path: '/' },
            { name: 'Peptide Calculator', path: '/peptide-calculator' },
          ],
          locale,
        ),
      ],
    }),
    [locale],
  );
  usePageSeo(seoConfig);
  const [massMg, setMassMg] = React.useState(10);
  const [diluentMl, setDiluentMl] = React.useState(2);
  const [aliquotMcg, setAliquotMcg] = React.useState(250);

  const concentrationMcgPerMl = diluentMl > 0 ? (massMg * 1000) / diluentMl : 0;
  const requiredVolumeMl = concentrationMcgPerMl > 0 ? aliquotMcg / concentrationMcgPerMl : 0;

  return (
    <div className="bg-white min-h-screen pt-12 pb-24">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <Reveal className="text-center mb-14">
          <div className="inline-flex items-center gap-2 px-4 py-2 bg-brand-50 text-brand-600 rounded-full text-xs font-black uppercase tracking-widest mb-6">
            <Calculator className="h-4 w-4" />
            Calculadora de péptidos · Lab utility
          </div>
          <h1>Peptide Calculator / Calculadora de péptidos</h1>
          <p className="text-gray-500 mt-4 font-medium italic max-w-3xl mx-auto">
            Free peptide calculator for European laboratories — quick reconstitution and aliquot-volume estimates with bacteriostatic water or other validated diluents. Validate all values against your SOP and batch documentation. Research use only; not for human or veterinary use.
          </p>
        </Reveal>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <Reveal as="section" className="bg-gray-50 border border-gray-100 rounded-3xl p-8 space-y-6">
            <div>
              <label htmlFor="calc-mass" className="block text-[11px] font-black uppercase tracking-widest text-gray-500 mb-2">
                Peptide Mass (mg)
              </label>
              <input
                id="calc-mass"
                type="number"
                min={0.1}
                step={0.1}
                value={massMg}
                onChange={(e) => setMassMg(Number(e.target.value) || 0)}
                className="w-full p-4 rounded-2xl border border-gray-200 bg-white font-bold text-gray-900 outline-none focus:ring-2 focus:ring-brand-400/30"
              />
            </div>
            <div>
              <label htmlFor="calc-diluent" className="block text-[11px] font-black uppercase tracking-widest text-gray-500 mb-2">
                Diluent Volume (mL)
              </label>
              <input
                id="calc-diluent"
                type="number"
                min={0.1}
                step={0.1}
                value={diluentMl}
                onChange={(e) => setDiluentMl(Number(e.target.value) || 0)}
                className="w-full p-4 rounded-2xl border border-gray-200 bg-white font-bold text-gray-900 outline-none focus:ring-2 focus:ring-brand-400/30"
              />
            </div>
            <div>
              <label htmlFor="calc-aliquot" className="block text-[11px] font-black uppercase tracking-widest text-gray-500 mb-2">
                Working aliquot (mcg)
              </label>
              <input
                id="calc-aliquot"
                type="number"
                min={1}
                step={1}
                value={aliquotMcg}
                onChange={(e) => setAliquotMcg(Number(e.target.value) || 0)}
                className="w-full p-4 rounded-2xl border border-gray-200 bg-white font-bold text-gray-900 outline-none focus:ring-2 focus:ring-brand-400/30"
              />
            </div>
          </Reveal>

          <Reveal as="section" delay={0.08} className="bg-slate-950 text-white rounded-3xl p-8">
            <h2 className="text-xl font-black mb-6 flex items-center gap-2">
              <Sigma className="h-5 w-5 text-brand-400" />
              Results
            </h2>
            <div className="space-y-4 text-sm">
              <div className="bg-white/5 rounded-2xl p-4 border border-white/10">
                <p className="text-gray-300 text-xs uppercase tracking-widest font-black mb-1">Concentration</p>
                <p className="text-2xl font-black text-brand-300">{round(concentrationMcgPerMl)} mcg/mL</p>
              </div>
              <div className="bg-white/5 rounded-2xl p-4 border border-white/10">
                <p className="text-gray-300 text-xs uppercase tracking-widest font-black mb-1">Volume per working aliquot</p>
                <p className="text-2xl font-black text-brand-300">{round(requiredVolumeMl)} mL</p>
              </div>
              <p className="text-gray-400 leading-relaxed">
                For laboratory planning and preparation only. Confirm final concentration and aliquot volumes against method-specific requirements before experimental use. Pair with{' '}
                <LocaleLink to="/product/bacteriostatic-water" className="text-brand-300 hover:text-white underline-offset-2 hover:underline">
                  bacteriostatic water
                </LocaleLink>{' '}
                from the Research Peptides EU catalog.
              </p>
            </div>
          </Reveal>
        </div>
      </div>

      <ResearchLinkHub variant="compact" markets={['eu', 'es']} />
    </div>
  );
}
