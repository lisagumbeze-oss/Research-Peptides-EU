import { ChannelGlyph } from '../contact/ContactIconsSprite';

export function WhatsappIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return <ChannelGlyph channel="whatsapp" className={className} />;
}
