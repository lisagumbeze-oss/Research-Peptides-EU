import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  ExternalLink,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { LocaleLink } from '../i18n/LocaleLink';
import { WhatsappIcon } from '../components/icons/WhatsappIcon';
import { Reveal } from '../design-system';
import { usePageSeo } from '../seo/SeoProvider';
import { breadcrumbJsonLd } from '../seo/structuredData';
import type { LocaleCode } from '../i18n/locales';
import {
  BRAND_NAME,
  SUPPORT_EMAIL,
  buildGeneralWhatsAppLink,
} from '../config/brand';
import { CRYPTO_PAYMENT_DISCOUNT_PERCENT } from '../lib/paymentConfig';

type ProviderKey = 'moonpay' | 'bitcoincom' | 'coinbase';

const PROVIDER_META: Array<{ id: ProviderKey; url: string }> = [
  { id: 'moonpay', url: 'https://www.moonpay.com/buy' },
  { id: 'bitcoincom', url: 'https://buy.bitcoin.com/' },
  { id: 'coinbase', url: 'https://www.coinbase.com/' },
];

export default function HowToPayCrypto() {
  const { t, i18n } = useTranslation('cryptoGuide');
  const locale = i18n.language as LocaleCode;
  const percent = CRYPTO_PAYMENT_DISCOUNT_PERCENT;
  const [activeProvider, setActiveProvider] = useState<ProviderKey>('moonpay');

  const providers = useMemo(
    () =>
      PROVIDER_META.map(({ id, url }) => {
        const rawSteps = t(`providers.${id}.steps`, {
          returnObjects: true,
          percent,
        });
        const steps = Array.isArray(rawSteps) ? rawSteps.map(String) : [];
        return {
          id,
          url,
          optionLabel: t(`providers.${id}.optionLabel`),
          name: t(`providers.${id}.name`),
          tagline: t(`providers.${id}.tagline`),
          urlLabel: t(`providers.${id}.urlLabel`),
          bestFor: t(`providers.${id}.bestFor`),
          steps,
        };
      }),
    [t, percent],
  );

  const currentGuide = providers.find((p) => p.id === activeProvider) ?? providers[0];

  const seoConfig = useMemo(
    () => ({
      title: t('seo.title', { percent }),
      description: t('seo.description', { percent }),
      canonicalPath: '/how-to-pay-with-crypto',
      jsonLd: [
        breadcrumbJsonLd(
          [
            { name: 'Home', path: '/' },
            { name: t('hero.title', { percent }), path: '/how-to-pay-with-crypto' },
          ],
          locale,
        ),
      ],
    }),
    [t, percent, locale],
  );
  usePageSeo(seoConfig);

  const whatsappLink = buildGeneralWhatsAppLink(t('hero.whatsappPrefill'));
  const emailHref = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
    t('finalStep.emailSubject'),
  )}`;

  return (
    <div className="min-h-screen bg-mist-50">
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
        {/* Hero Banner */}
        <Reveal
          as="section"
          className="relative overflow-hidden rounded-3xl border border-brand-100 bg-white p-6 shadow-card sm:p-10"
        >
          <div
            className="pointer-events-none absolute inset-0 bg-scientific-grid opacity-55"
            aria-hidden="true"
          />
          <div className="relative z-10">
            {percent > 0 ? (
              <div className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3.5 py-1.5 text-[11px] font-bold tracking-wider text-brand-800 uppercase">
                <Sparkles className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
                <span>{t('hero.badge', { percent })}</span>
              </div>
            ) : null}

            <h1 className="mt-4 font-display text-3xl leading-tight font-bold tracking-tight text-navy-950 sm:text-5xl">
              {t('hero.title', { percent })}
            </h1>

            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-steel-600 sm:text-base">
              {t('hero.introBeforeCoins')}
              <strong className="font-semibold text-navy-950">{t('hero.coins')}</strong>
              {t('hero.introAfterCoins')}
              <strong className="font-semibold text-navy-950">{BRAND_NAME}</strong>
              {t('hero.introAfterBrand')}
              {percent > 0 ? (
                <strong className="font-semibold text-brand-700">
                  {t('hero.discountHighlight', { percent })}
                </strong>
              ) : null}
              {t('hero.introEnd')}
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <LocaleLink
                to="/shop"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-gradient-cta px-5 text-sm font-bold text-white shadow-card transition-all hover:brightness-110"
              >
                <span>{t('hero.shopCta', { percent })}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </LocaleLink>
              <a
                href={whatsappLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#25D366] px-5 text-sm font-bold text-white shadow-card transition-colors hover:bg-[#1ebe5d]"
              >
                <WhatsappIcon className="h-4 w-4 text-white" />
                <span>{t('hero.whatsappCta')}</span>
              </a>
            </div>
          </div>
        </Reveal>

        {/* 3 Payment Option Selector Cards */}
        <section className="mt-8">
          <p className="text-xs font-bold tracking-wider text-brand-700 uppercase">
            {t('selector.eyebrow')}
          </p>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
            {providers.map((provider) => {
              const selected = provider.id === activeProvider;
              return (
                <button
                  key={provider.id}
                  type="button"
                  onClick={() => setActiveProvider(provider.id)}
                  aria-pressed={selected}
                  className={`flex flex-col justify-between rounded-2xl border p-5 text-left transition-all ${
                    selected
                      ? 'border-brand-500 bg-brand-50/70 shadow-card ring-1 ring-brand-400/40'
                      : 'border-brand-100 bg-white hover:border-brand-300 hover:shadow-card'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-brand-700">
                        {provider.optionLabel}
                      </span>
                      <span className="rounded-full bg-mist-50 px-2.5 py-0.5 text-[10px] font-bold text-steel-600 ring-1 ring-brand-100">
                        {provider.bestFor}
                      </span>
                    </div>
                    <h2 className="mt-2 font-display text-xl font-bold text-navy-950">
                      {provider.name}
                    </h2>
                    <p className="mt-1.5 text-xs leading-relaxed text-steel-600">
                      {provider.tagline}
                    </p>
                  </div>

                  <span className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-brand-700">
                    {selected ? t('selector.viewing') : t('selector.viewGuide')}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Active Step-by-Step Guide Card */}
        <section className="mt-6 rounded-3xl border border-brand-100 bg-white p-6 shadow-card sm:p-9">
          <div className="flex flex-col justify-between gap-4 border-b border-brand-100 pb-5 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
                <Wallet className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="font-mono text-xs font-bold text-brand-700 uppercase">
                  {currentGuide.optionLabel} · {t('guide.stepByStepSuffix')}
                </p>
                <h2 className="font-display text-2xl font-bold text-navy-950">
                  {t('guide.heading', { provider: currentGuide.name })}
                </h2>
              </div>
            </div>

            <a
              href={currentGuide.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 text-xs font-bold text-brand-800 transition-colors hover:bg-brand-600 hover:text-white"
            >
              <span>{currentGuide.urlLabel}</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>

          <ol className="mt-6 space-y-4">
            {currentGuide.steps.map((stepText, idx) => (
              <li
                key={`${currentGuide.id}-${idx}`}
                className="flex items-start gap-3.5 rounded-2xl border border-brand-100/80 bg-mist-50/70 p-4"
              >
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-600 font-mono text-xs font-bold text-white">
                  {idx + 1}
                </span>
                <p className="pt-0.5 text-sm leading-relaxed text-navy-950">{stepText}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Important Screenshot Notice */}
        <section className="mt-8 rounded-3xl border border-brand-200 bg-brand-50/80 p-6 sm:p-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-4">
              <div className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white text-brand-600 shadow-card ring-1 ring-brand-200">
                <Camera className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-bold tracking-wider text-brand-800 uppercase">
                  {t('finalStep.eyebrow')}
                </p>
                <h2 className="mt-1 font-display text-xl font-bold text-navy-950">
                  {t('finalStep.title')}
                </h2>
                <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-steel-600">
                  {t('finalStep.bodyBeforeStatus')}
                  <strong className="font-semibold text-navy-950">
                    {t('finalStep.statusWord')}
                  </strong>
                  {t('finalStep.bodyAfterStatus', { email: SUPPORT_EMAIL })}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap gap-2.5">
              <a
                href={whatsappLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#25D366] px-5 text-xs font-bold text-white shadow-card transition-colors hover:bg-[#1ebe5d]"
              >
                <WhatsappIcon className="h-4 w-4 text-white" />
                <span>{t('finalStep.whatsappCta')}</span>
              </a>
              <a
                href={emailHref}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-brand-300 bg-white px-5 text-xs font-bold text-navy-950 transition-colors hover:bg-brand-100"
              >
                <CheckCircle2 className="h-4 w-4 text-brand-600" aria-hidden="true" />
                <span>{t('finalStep.emailCta')}</span>
              </a>
            </div>
          </div>
        </section>

        {/* Trust strip */}
        <div className="mt-8 flex flex-wrap items-center justify-center gap-6 text-xs font-medium text-steel-600">
          {percent > 0 ? (
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-brand-500" aria-hidden="true" />
              {t('trust.discount', { percent })}
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-brand-500" aria-hidden="true" />
            {t('trust.coins')}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-brand-500" aria-hidden="true" />
            {t('trust.updates')}
          </span>
        </div>
      </div>
    </div>
  );
}
