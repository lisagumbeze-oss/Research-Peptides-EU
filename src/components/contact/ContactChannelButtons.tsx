import { useTranslation } from 'react-i18next';
import {
  buildContactChannelUrl,
  contactChannelsConfig,
  getEnabledChannels,
  trackContactClick,
  type ContactChannel,
  type ContactClickLocation,
  type ContactLinkParams,
} from '../../lib/contactChannels';
import { ChannelGlyph } from './ContactIconsSprite';
import { cn } from '../../lib/utils';

type ButtonVariant = 'card' | 'product' | 'labeled' | 'inline' | 'footer';

export type ContactChannelButtonsProps = {
  location: ContactClickLocation;
  params: Omit<ContactLinkParams, 'location' | 'lang'>;
  productName?: string;
  category?: string;
  pageType?: string;
  variant?: ButtonVariant;
  caption?: string;
  className?: string;
  whatsappLabel?: string;
  telegramLabel?: string;
};

function channelColorClasses(channel: ContactChannel, variant: ButtonVariant): string {
  const style = contactChannelsConfig.iconStyle;
  if (variant === 'footer') {
    return 'bg-white/10 hover:bg-white/20 text-white border border-white/15';
  }
  if (style === 'mono') {
    return 'bg-navy-950 text-white hover:bg-navy-900';
  }
  if (style === 'themed') {
    return 'bg-brand-600 text-white hover:bg-brand-700';
  }
  // Brand colors (high contrast >= 3:1 with white glyph)
  return channel === 'whatsapp'
    ? 'bg-[#1D9F4F] hover:bg-[#178742] text-white'
    : 'bg-[#1D8CC8] hover:bg-[#1676AB] text-white';
}

function accessibleLabel(channel: ContactChannel, productName?: string): string {
  if (productName) {
    return channel === 'whatsapp'
      ? `Chat on WhatsApp about ${productName}`
      : `Message us on Telegram about ${productName}`;
  }
  return channel === 'whatsapp' ? 'Chat on WhatsApp' : 'Message us on Telegram';
}

export function ContactChannelButtons({
  location,
  params,
  productName,
  category,
  pageType,
  variant = 'inline',
  caption,
  className,
  whatsappLabel = 'Chat on WhatsApp',
  telegramLabel = 'Message on Telegram',
}: ContactChannelButtonsProps) {
  const { i18n } = useTranslation();
  const channels = getEnabledChannels();
  if (channels.length === 0) return null;

  const lang = i18n.language || 'en';

  const renderLink = (channel: ContactChannel) => {
    const href = buildContactChannelUrl(channel, {
      ...params,
      lang,
      location,
    });
    const label = accessibleLabel(channel, productName);
    const colorClass = channelColorClasses(channel, variant);

    const handleClick = () => {
      trackContactClick({
        channel,
        location,
        productId: params.productId || params.slug,
        category,
        pageType: pageType || params.ctx || 'general',
      });
    };

    if (variant === 'card') {
      // 44px minimum touch area with 36px visual icon tile, zero layout shift
      return (
        <a
          key={channel}
          href={href}
          target="_blank"
          rel="noopener noreferrer nofollow"
          onClick={handleClick}
          aria-label={label}
          title={label}
          className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] -m-1 p-1 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-1"
        >
          <span
            className={cn(
              'w-9 h-9 rounded-xl flex items-center justify-center shadow-card transition-transform duration-150 motion-safe:hover:-translate-y-0.5 motion-safe:active:scale-95',
              colorClass,
            )}
          >
            <ChannelGlyph channel={channel} className="h-4 w-4" />
          </span>
        </a>
      );
    }

    if (variant === 'labeled') {
      return (
        <a
          key={channel}
          href={href}
          target="_blank"
          rel="noopener noreferrer nofollow"
          onClick={handleClick}
          aria-label={label}
          title={label}
          className={cn(
            'inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl font-bold text-sm shadow-card transition-transform duration-150 motion-safe:hover:-translate-y-0.5 motion-safe:active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2',
            colorClass,
          )}
        >
          <ChannelGlyph channel={channel} className="h-5 w-5 shrink-0" />
          <span>{channel === 'whatsapp' ? whatsappLabel : telegramLabel}</span>
        </a>
      );
    }

    if (variant === 'footer') {
      return (
        <a
          key={channel}
          href={href}
          target="_blank"
          rel="noopener noreferrer nofollow"
          onClick={handleClick}
          aria-label={label}
          title={label}
          className={cn(
            'inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl transition-transform duration-150 motion-safe:hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:ring-offset-navy-950',
            colorClass,
          )}
        >
          <ChannelGlyph
            channel={channel}
            className={cn(
              'h-5 w-5',
              channel === 'whatsapp' ? 'text-[#25D366]' : 'text-[#29B6F6]',
            )}
          />
        </a>
      );
    }

    // 'product' or 'inline'
    return (
      <a
        key={channel}
        href={href}
        target="_blank"
        rel="noopener noreferrer nofollow"
        onClick={handleClick}
        aria-label={label}
        title={label}
        className={cn(
          'inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl shadow-card transition-transform duration-150 motion-safe:hover:-translate-y-0.5 motion-safe:active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2',
          colorClass,
        )}
      >
        <ChannelGlyph channel={channel} className="h-5 w-5" />
      </a>
    );
  };

  if (caption) {
    return (
      <div className={cn('flex flex-wrap items-center gap-3', className)}>
        <span className="text-xs font-semibold text-steel-600">{caption}</span>
        <div className="flex items-center gap-2">{channels.map(renderLink)}</div>
      </div>
    );
  }

  return (
    <div className={cn('inline-flex flex-wrap items-center gap-2', className)}>
      {channels.map(renderLink)}
    </div>
  );
}
