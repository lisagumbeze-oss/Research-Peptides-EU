import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Building2, BadgeCheck, Microscope, Mail } from 'lucide-react';
import { Container, GlassPanel, GlowPanel, Reveal } from '../design-system';
import { BRAND_NAME, HQ_LOCATION, LEGAL_ENTITY, SUPPORT_EMAIL } from '../config/brand';
import { LocaleLink } from '../i18n/LocaleLink';
import { ResearchLinkHub } from '../components/seo/ResearchLinkHub';
import { AnswerCapsule } from '../components/seo/AnswerCapsule';
import { usePageSeo } from '../seo/SeoProvider';
import { aboutPageJsonLd, breadcrumbJsonLd } from '../seo/structuredData';
import type { LocaleCode } from '../i18n/locales';

export default function AboutUs() {
  const { t, i18n } = useTranslation('legal');
  const locale = i18n.language as LocaleCode;

  const seoConfig = useMemo(
    () => ({
      title: `About ${BRAND_NAME} | European Laboratory Peptide Supply`,
      description: `${LEGAL_ENTITY} supplies research-grade peptides in EUR from ${HQ_LOCATION} across Europe with batch COA documentation.`,
      canonicalPath: '/about-us',
      jsonLd: [
        aboutPageJsonLd(locale),
        breadcrumbJsonLd(
          [
            { name: 'Home', path: '/' },
            { name: 'About Us', path: '/about-us' },
          ],
          locale,
        ),
      ],
    }),
    [locale],
  );
  usePageSeo(seoConfig);

  return (
    <div className="min-h-screen bg-mist-50 pt-12 pb-20">
      <Container className="max-w-5xl py-12 md:py-16">
        <Reveal as="header" className="text-center mb-12">
          <div className="inline-flex items-center gap-2 px-4 py-2 bg-brand-50 text-brand-600 rounded-full text-xs font-semibold uppercase tracking-wider mb-5">
            <Building2 className="h-4 w-4" aria-hidden />
            {t('about.eyebrow')}
          </div>
          <h1 className="text-h1 text-navy-950">{t('about.title')}</h1>
          <p className="text-steel-600 mt-4 max-w-2xl mx-auto">{t('about.subtitle')}</p>
          <p className="text-sm text-steel-600 mt-4 max-w-2xl mx-auto">
            Explore the{' '}
            <LocaleLink to="/shop" className="font-semibold text-brand-700 hover:underline underline-offset-4">
              research peptides EU catalog
            </LocaleLink>
            {' '}or read our guide on{' '}
            <LocaleLink
              to="/blog/research-peptides-spain-europe"
              className="font-semibold text-brand-700 hover:underline underline-offset-4"
            >
              peptides for Spain and Europe
            </LocaleLink>
            .
          </p>
        </Reveal>

        <Reveal className="mb-10">
          <AnswerCapsule title={`Quick answer: who is ${BRAND_NAME}?`}>
            <p>
              {LEGAL_ENTITY} is a Netherlands-based supplier ({HQ_LOCATION}) providing research-grade peptides,
              blends, and reagents in EUR to European laboratories. All materials are strictly for in-vitro
              laboratory research, supported by batch references in our{' '}
              <LocaleLink to="/coas" className="text-brand-700 font-semibold hover:underline">
                COA library
              </LocaleLink>{' '}
              and EU dispatch options on our{' '}
              <LocaleLink to="/shipping" className="text-brand-700 font-semibold hover:underline">
                shipping page
              </LocaleLink>
              .
            </p>
          </AnswerCapsule>
        </Reveal>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
          <Reveal className="lg:col-span-2">
            <GlassPanel variant="light" padding="lg" className="h-full shadow-glow">
              <h2 className="text-xl font-display font-bold text-navy-950 mb-4">
                {t('about.missionTitle')}
              </h2>
              <p className="text-steel-600 leading-relaxed">{t('about.missionBody')}</p>
            </GlassPanel>
          </Reveal>
          <Reveal delay={0.08}>
            <GlowPanel glow="brand" className="bg-navy-950 text-white p-8 h-full">
              <BadgeCheck className="h-6 w-6 text-brand-400 mb-3" aria-hidden />
              <h3 className="font-bold text-lg mb-2">{t('about.qualityTitle')}</h3>
              <p className="text-sm text-silver-400">{t('about.qualityBody')}</p>
            </GlowPanel>
          </Reveal>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Reveal>
            <GlassPanel variant="light" padding="lg" className="h-full shadow-card">
              <Microscope className="h-6 w-6 text-brand-600 mb-3" aria-hidden />
              <h3 className="text-lg font-bold text-navy-950 mb-2">{t('about.researchTitle')}</h3>
              <p className="text-sm text-steel-600 leading-relaxed">{t('about.researchBody')}</p>
            </GlassPanel>
          </Reveal>
          <Reveal delay={0.06}>
            <GlassPanel variant="light" padding="lg" className="h-full shadow-card">
              <h3 className="text-lg font-bold text-navy-950 mb-4">{t('contact.title')}</h3>
              <div className="space-y-3 text-sm text-steel-600">
                <p className="flex items-center gap-2">
                  <Mail className="h-4 w-4 text-brand-600 shrink-0" aria-hidden />
                  <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-brand-600">
                    {SUPPORT_EMAIL}
                  </a>
                </p>
                <p className="text-silver-400">{HQ_LOCATION}</p>
              </div>
            </GlassPanel>
          </Reveal>
        </div>
      </Container>

      <ResearchLinkHub variant="compact" markets={['eu', 'es']} />
    </div>
  );
}
