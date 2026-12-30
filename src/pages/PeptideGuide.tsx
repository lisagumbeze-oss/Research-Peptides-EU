import React from 'react';
import { useTranslation } from 'react-i18next';
import { BookOpen, FlaskConical, ShieldCheck, Beaker, ArrowRight } from 'lucide-react';
import { LocaleLink } from '../i18n/LocaleLink';
import { Reveal } from '../design-system';
import { staggerDelay } from '../design-system/motion';
import { AnswerCapsule } from '../components/seo/AnswerCapsule';
import { usePageSeo } from '../seo/SeoProvider';
import { breadcrumbJsonLd, faqPageJsonLd } from '../seo/structuredData';
import type { LocaleCode } from '../i18n/locales';
import { HQ_LOCATION } from '../config/brand';

const guideFaqs = [
  {
    question: 'How should lyophilized research peptides be stored in European laboratories?',
    answer:
      'Keep sealed lyophilized vials desiccated at -20 °C away from UV light for multi-month stability. After reconstitution with bacteriostatic water or sterile analytical buffer, partition into single-run aliquots to avoid repeated freeze-thaw cycles.',
  },
  {
    question: 'How do researchers verify peptide purity before running an assay?',
    answer:
      'Match the vial lot code against the third-party Certificate of Analysis (COA) in our COA Library to confirm RP-HPLC chromatographic purity and ESI-MS monoisotopic mass verification.',
  },
  {
    question: 'Which bulk discounts apply to laboratory orders across Europe and the UK?',
    answer:
      'Qualifying catalog compounds unlock automatic mix-and-match EUR wholesale tiers from 6 units (10% off) up to 100+ units (30% off) with free EU/UK shipping from 25+ units and no maximum quantity cap.',
  },
];

const featuredCompounds = [
  { label: 'Tirzepatide (incl. 100mg Vial)', to: '/product/tirzepatide' },
  { label: 'Retatrutide (GLP-3)', to: '/product/retatrutide' },
  { label: 'Tesamorelin', to: '/product/tesamorelin' },
  { label: 'MOTS-c', to: '/product/mots-c' },
  { label: 'GHK-Cu & GLOW Blend', to: '/product/ghk-cu' },
  { label: 'IGF-1 LR3', to: '/product/igf-1-lr3' },
  { label: 'Semax & Selank', to: '/product/semax' },
  { label: 'Epithalon', to: '/product/epithalon' },
  { label: '5-Amino-1MQ', to: '/product/5-amino-1mq' },
  { label: 'Thymosin Alpha-1', to: '/product/thymosin-alpha-1' },
  { label: 'DSIP & PT-141', to: '/product/dsip' },
  { label: 'Bacteriostatic Water 10ml', to: '/product/bacteriostatic-water' },
];

const guideTopics = [
  {
    title: 'Peptide Fundamentals',
    summary:
      'A practical introduction to amino-acid chains, sequence notation, and why peptides are central to controlled laboratory workflows.',
  },
  {
    title: 'Synthesis & Purification',
    summary:
      'An overview of SPPS, purification strategies, and analytical checkpoints used to ensure consistent research batches.',
  },
  {
    title: 'Storage & Reconstitution',
    summary:
      'Recommended handling protocols for lyophilized compounds and reconstituted solutions, including contamination controls.',
  },
  {
    title: 'Quality Verification',
    summary:
      'How to read HPLC/LC-MS documentation, assess batch suitability, and maintain repeatability across experiments.',
  },
];

export default function PeptideGuide() {
  const { i18n } = useTranslation();
  const locale = i18n.language as LocaleCode;
  const seoConfig = React.useMemo(
    () => ({
      title: 'Peptide Guide: Purity, Reconstitution & Lab Handling | Research Peptides EU',
      description:
        'Practical laboratory peptide guide: HPLC COA verification, lyophilized storage, bacteriostatic water reconstitution, and EU/UK research supply.',
      canonicalPath: '/peptide-guide',
      jsonLd: [
        breadcrumbJsonLd(
          [
            { name: 'Home', path: '/' },
            { name: 'Peptide Guide', path: '/peptide-guide' },
          ],
          locale,
        ),
        faqPageJsonLd(guideFaqs),
      ],
    }),
    [locale],
  );
  usePageSeo(seoConfig);

  return (
    <div className="bg-white min-h-screen pt-12 pb-24">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <Reveal className="text-center mb-14">
          <div className="inline-flex items-center gap-2 px-4 py-2 bg-brand-50 text-brand-600 rounded-full text-xs font-black uppercase tracking-widest mb-6">
            <BookOpen className="h-4 w-4" />
            Research Resource
          </div>
          <h1>Peptide Guide</h1>
          <p className="text-gray-500 mt-4 font-medium italic max-w-3xl mx-auto">
            A practical reference for researchers working with peptides in controlled laboratory environments.
            All materials are intended for research use workflows only.
          </p>
        </Reveal>

        <Reveal delay={0.08} className="mb-12 max-w-3xl mx-auto">
          <AnswerCapsule title="Quick answer: what are research peptides?">
            <p>
              Research peptides are short chains of amino acids supplied for controlled laboratory and in-vitro
              studies only — not for human consumption. Typical workflows use lyophilized material, cold-chain
              storage, and reconstitution (often with bacteriostatic water) before experiments. Research Peptides
              EU dispatches from {HQ_LOCATION} with EUR pricing across the EU. See the{' '}
              <LocaleLink to="/shop" className="text-brand-700 font-semibold hover:underline">
                catalog
              </LocaleLink>{' '}
              and{' '}
              <LocaleLink to="/coas" className="text-brand-700 font-semibold hover:underline">
                COA library
              </LocaleLink>
              .
            </p>
          </AnswerCapsule>
        </Reveal>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-14">
          {guideTopics.map((topic, idx) => (
            <Reveal
              key={topic.title}
              as="article"
              delay={staggerDelay(idx)}
              className="bg-gray-50 border border-gray-100 rounded-3xl p-7"
            >
              <h2 className="text-xl font-black tracking-tight mb-3">{topic.title}</h2>
              <p className="text-sm text-gray-600 leading-relaxed">{topic.summary}</p>
            </Reveal>
          ))}
        </section>

        <Reveal as="section" className="mb-14">
          <h2 className="text-2xl font-black tracking-tight text-navy-950 mb-2">
            Key Laboratory Reference Compounds
          </h2>
          <p className="text-sm text-gray-600 mb-6">
            Direct catalog references for frequently researched lyophilized standards and reconstitution solvents:
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {featuredCompounds.map((item) => (
              <LocaleLink
                key={item.to}
                to={item.to}
                className="flex items-center justify-between gap-2 px-4 py-3 rounded-2xl border border-gray-200 bg-white text-sm font-semibold text-navy-950 hover:border-brand-300 hover:text-brand-700 transition-colors"
              >
                <span>{item.label}</span>
                <ArrowRight className="h-4 w-4 text-brand-500 shrink-0" aria-hidden />
              </LocaleLink>
            ))}
          </div>
        </Reveal>

        <Reveal as="section" className="mb-14 space-y-4">
          <h2 className="text-2xl font-black tracking-tight text-navy-950">
            Laboratory Peptide FAQ
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {guideFaqs.map((item) => (
              <article key={item.question} className="bg-gray-50 border border-gray-100 rounded-2xl p-6">
                <h3 className="text-sm font-bold text-navy-950 mb-2">{item.question}</h3>
                <p className="text-sm text-gray-600 leading-relaxed">{item.answer}</p>
              </article>
            ))}
          </div>
        </Reveal>

        <Reveal as="section" className="bg-slate-950 text-white rounded-[2.5rem] p-8 md:p-12">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div>
              <FlaskConical className="h-6 w-6 text-brand-400 mb-3" />
              <h3 className="font-black uppercase tracking-wider text-sm mb-2">Application Scope</h3>
              <p className="text-sm text-gray-300">In vitro and analytical laboratory workflows only.</p>
            </div>
            <div>
              <ShieldCheck className="h-6 w-6 text-brand-400 mb-3" />
              <h3 className="font-black uppercase tracking-wider text-sm mb-2">Compliance First</h3>
              <p className="text-sm text-gray-300">Researchers are responsible for local regulatory compliance and approved handling.</p>
            </div>
            <div>
              <Beaker className="h-6 w-6 text-brand-400 mb-3" />
              <h3 className="font-black uppercase tracking-wider text-sm mb-2">Need Calculation Help?</h3>
              <LocaleLink to="/peptide-calculator" className="text-sm text-brand-300 hover:text-brand-200 font-bold transition-colors">
                Open Peptide Calculator
              </LocaleLink>
            </div>
          </div>
        </Reveal>
      </div>
    </div>
  );
}
