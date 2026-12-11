import { useMemo } from 'react';
import { Truck, ShieldCheck, Globe, Clock, PackageCheck, AlertTriangle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Container, Reveal } from '../design-system';
import { CatalogPageHeader } from '../components/catalog/CatalogPageHeader';
import { staggerDelay } from '../design-system/motion';
import { AnswerCapsule } from '../components/seo/AnswerCapsule';
import { usePageSeo } from '../seo/SeoProvider';
import { breadcrumbJsonLd } from '../seo/structuredData';
import type { LocaleCode } from '../i18n/locales';
import { HQ_LOCATION } from '../config/brand';

export default function Shipping() {
  const { t, i18n } = useTranslation('shipping');
  const locale = i18n.language as LocaleCode;

  const seoConfig = useMemo(
    () => ({
      title: 'EU & UK Peptide Shipping Rates | Research Peptides EU',
      description:
        'Tracked EU and UK peptide dispatch from Boxtel, Netherlands. EU Standard €18.14, EU Express €28.50, and free EU shipping over €500.',
      canonicalPath: '/shipping',
      jsonLd: [
        breadcrumbJsonLd(
          [
            { name: 'Home', path: '/' },
            { name: 'Shipping', path: '/shipping' },
          ],
          locale,
        ),
      ],
    }),
    [locale],
  );
  usePageSeo(seoConfig);

  const features = [
    { icon: Clock, title: t('features.cutoffTitle'), desc: t('features.cutoffDesc') },
    { icon: ShieldCheck, title: t('features.trackedTitle'), desc: t('features.trackedDesc') },
    { icon: PackageCheck, title: t('features.packagingTitle'), desc: t('features.packagingDesc') },
  ];

  return (
    <div className="min-h-screen bg-mist-50">
      <CatalogPageHeader
        eyebrow={t('header.eyebrow')}
        title={t('header.title')}
        description={t('header.description')}
      />

      <Container className="py-12 md:py-16 max-w-5xl">
        <Reveal className="mb-10">
          <AnswerCapsule title="Quick answer: how does EU peptide shipping work?">
            <p>
              Orders dispatch from our Netherlands hub ({HQ_LOCATION}) with tracked European carriers. EU
              Standard (PostNL / DPD, 3–7 business days) is €18.14, EU Express (2–4 business days) is €28.50,
              and European orders of €500 or more qualify for complimentary shipping at checkout.
            </p>
          </AnswerCapsule>
        </Reveal>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mb-16">
          {features.map((feature, i) => (
            <Reveal
              key={feature.title}
              variant="scaleIn"
              delay={staggerDelay(i, 0.08)}
              className="bg-white p-8 rounded-3xl border border-brand-100 shadow-card flex flex-col items-center text-center"
            >
              <div className="w-14 h-14 bg-brand-50 rounded-2xl flex items-center justify-center mb-6">
                <feature.icon className="h-7 w-7 text-brand-600" aria-hidden />
              </div>
              <h2 className="text-lg font-bold text-navy-950 mb-3">{feature.title}</h2>
              <p className="text-steel-600 text-sm leading-relaxed">{feature.desc}</p>
            </Reveal>
          ))}
        </div>

        <div className="space-y-12">
        <Reveal as="section" delay={0.08} className="bg-navy-950 text-white rounded-3xl p-8 md:p-14 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-64 h-64 bg-brand-500/20 rounded-full blur-[100px]" aria-hidden />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center relative z-10">
              <div>
                <h2 className="text-2xl md:text-3xl font-bold text-white mb-6">{t('regions.title')}</h2>
                <div className="space-y-6">
                  <div className="flex gap-4">
                    <div className="w-10 h-10 bg-white/10 rounded-xl flex items-center justify-center shrink-0">
                      <span className="font-bold text-brand-400 text-xs">EU</span>
                    </div>
                    <div>
                      <h3 className="font-semibold text-lg">{t('regions.euTitle')}</h3>
                      <p className="text-silver-400 text-sm">{t('regions.euDesc')}</p>
                    </div>
                  </div>
                  <div className="flex gap-4">
                    <div className="w-10 h-10 bg-white/10 rounded-xl flex items-center justify-center shrink-0">
                      <Globe className="h-5 w-5 text-brand-400" aria-hidden />
                    </div>
                    <div>
                      <h3 className="font-semibold text-lg">{t('regions.worldTitle')}</h3>
                      <p className="text-silver-400 text-sm">{t('regions.worldDesc')}</p>
                    </div>
                  </div>
                  <div className="flex gap-4">
                    <div className="w-10 h-10 bg-white/10 rounded-xl flex items-center justify-center shrink-0">
                      <Truck className="h-5 w-5 text-brand-400" aria-hidden />
                    </div>
                    <div>
                      <h3 className="font-semibold text-lg">{t('regions.ukTitle')}</h3>
                      <p className="text-silver-400 text-sm">{t('regions.ukDesc')}</p>
                    </div>
                  </div>
                </div>
              </div>
              <div className="bg-white/5 backdrop-blur-xl border border-white/10 p-8 rounded-3xl">
                <h3 className="text-brand-400 font-semibold uppercase tracking-wider text-xs mb-4">
                  {t('responsibility.eyebrow')}
                </h3>
                <p className="text-sm text-silver-300 leading-relaxed mb-4">{t('responsibility.body')}</p>
                <div className="flex items-start gap-3 p-4 bg-amber-500/10 border border-amber-500/20 rounded-2xl">
                  <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" aria-hidden />
                  <p className="text-xs text-amber-100/90 leading-relaxed font-medium">
                    {t('responsibility.disclaimer')}
                  </p>
                </div>
              </div>
            </div>
          </Reveal>

          <Reveal as="section" delay={0.12} className="bg-white rounded-3xl border border-brand-100 p-6 md:p-10 shadow-card overflow-x-auto">
            <h2 className="text-xl font-display font-bold text-navy-950 mb-4">
              Shipping Methods &amp; Thresholds (EUR)
            </h2>
            <table className="w-full text-left border-collapse text-sm min-w-[520px]">
              <thead>
                <tr className="border-b border-brand-100 text-xs uppercase tracking-wider text-steel-600">
                  <th scope="col" className="py-3 pr-4">Region / Service</th>
                  <th scope="col" className="py-3 pr-4">Estimated Transit</th>
                  <th scope="col" className="py-3 pr-4">Standard Rate</th>
                  <th scope="col" className="py-3">Free Shipping Threshold</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-50 text-steel-600">
                <tr>
                  <td className="py-3 pr-4 font-semibold text-navy-950">EU Standard (PostNL / DPD)</td>
                  <td className="py-3 pr-4">3–7 business days</td>
                  <td className="py-3 pr-4 tabular-nums">€18.14</td>
                  <td className="py-3">€500.00+</td>
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-semibold text-navy-950">EU Express</td>
                  <td className="py-3 pr-4">2–4 business days</td>
                  <td className="py-3 pr-4 tabular-nums">€28.50</td>
                  <td className="py-3">€500.00+</td>
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-semibold text-navy-950">International (Outside Europe)</td>
                  <td className="py-3 pr-4">5–14 business days</td>
                  <td className="py-3 pr-4 tabular-nums">€29.84</td>
                  <td className="py-3">€1,000.00+</td>
                </tr>
              </tbody>
            </table>
          </Reveal>
        </div>
      </Container>
    </div>
  );
}
