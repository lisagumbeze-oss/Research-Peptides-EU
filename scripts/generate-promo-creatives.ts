import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { ACTIVE_SEASONAL_CAMPAIGN } from '../shared/seasonalPromo';

const OUT_DIR = path.resolve(process.cwd(), 'public', 'promos', ACTIVE_SEASONAL_CAMPAIGN.id);

function escapeXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildCreativeSvg(width: number, height: number, subtitleY: number, badgeFontSize: number, titleSize: number) {
  const isTall = height > width;
  const cx = Math.round(width * (isTall ? 0.5 : 0.78));
  const cy = Math.round(height * (isTall ? 0.22 : 0.42));
  const titleX = Math.round(width * 0.08);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#07121F"/>
      <stop offset="55%" stop-color="#0D2744"/>
      <stop offset="100%" stop-color="#0369A1"/>
    </linearGradient>
    <radialGradient id="halo" cx="75%" cy="30%" r="55%">
      <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="#38BDF8" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#bg)"/>
  <rect width="${width}" height="${height}" fill="url(#halo)"/>
  <circle cx="${cx}" cy="${cy}" r="${Math.round(Math.min(width, height) * 0.28)}" fill="none" stroke="#7DD3FC" stroke-opacity="0.25" stroke-width="2"/>
  <circle cx="${cx}" cy="${cy}" r="${Math.round(Math.min(width, height) * 0.18)}" fill="none" stroke="#FFFFFF" stroke-opacity="0.16" stroke-width="1.5"/>

  <rect x="${titleX}" y="${Math.round(height * (isTall ? 0.36 : 0.15))}" width="${Math.round(width * (isTall ? 0.58 : 0.38))}" height="${Math.round(badgeFontSize * 2.2)}" rx="999" fill="#0EA5E9" fill-opacity="0.24" stroke="#38BDF8" stroke-opacity="0.5"/>
  <text x="${titleX + 22}" y="${Math.round(height * (isTall ? 0.36 : 0.15) + badgeFontSize * 1.45)}" font-family="Arial, sans-serif" font-size="${badgeFontSize}" font-weight="700" letter-spacing="2" fill="#BAE6FD">${escapeXml('YEAR-END WINTER LAB DISPATCH · DEC 17–31')}</text>

  <text x="${titleX}" y="${Math.round(height * (isTall ? 0.48 : 0.37))}" font-family="Arial, sans-serif" font-size="${titleSize}" font-weight="800" fill="#FFFFFF">Save Up to 15% +</text>
  <text x="${titleX}" y="${Math.round(height * (isTall ? 0.48 : 0.37) + titleSize * 1.2)}" font-family="Arial, sans-serif" font-size="${titleSize}" font-weight="800" fill="#7DD3FC">Free EU/UK Shipping at €250</text>

  <text x="${titleX}" y="${subtitleY}" font-family="Arial, sans-serif" font-size="${Math.round(titleSize * 0.46)}" font-weight="500" fill="#E0F2FE">10% off €150+ · 15% off €300+ (Eligible Retail) · Code: ${escapeXml(ACTIVE_SEASONAL_CAMPAIGN.code)}</text>
  <text x="${titleX}" y="${subtitleY + Math.round(titleSize * 0.8)}" font-family="Arial, sans-serif" font-size="${Math.round(titleSize * 0.38)}" font-weight="600" fill="#94A3B8">Research Peptides EU B.V. · Netherlands Dispatch · Laboratory Research Use Only</text>
</svg>`;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const specs = [
    { name: 'og-1200x630', width: 1200, height: 630, subtitleY: 425, badgeFontSize: 18, titleSize: 54 },
    { name: 'social-square-1080x1080', width: 1080, height: 1080, subtitleY: 630, badgeFontSize: 20, titleSize: 56 },
    { name: 'social-story-1080x1920', width: 1080, height: 1920, subtitleY: 1180, badgeFontSize: 22, titleSize: 58 },
  ];

  const assets: Array<{ name: string; width: number; height: number; webp: string; png: string; bytes: number }> = [];

  for (const spec of specs) {
    const svg = buildCreativeSvg(spec.width, spec.height, spec.subtitleY, spec.badgeFontSize, spec.titleSize);
    const pngBuf = await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
    const webpBuf = await sharp(pngBuf).webp({ quality: 86 }).toBuffer();

    const webpPath = path.join(OUT_DIR, `${spec.name}.webp`);
    const pngPath = path.join(OUT_DIR, `${spec.name}.png`);
    fs.writeFileSync(webpPath, webpBuf);
    fs.writeFileSync(pngPath, pngBuf);

    assets.push({
      name: spec.name,
      width: spec.width,
      height: spec.height,
      webp: `/promos/${ACTIVE_SEASONAL_CAMPAIGN.id}/${spec.name}.webp`,
      png: `/promos/${ACTIVE_SEASONAL_CAMPAIGN.id}/${spec.name}.png`,
      bytes: webpBuf.byteLength,
    });
  }

  const manifest = {
    campaignId: ACTIVE_SEASONAL_CAMPAIGN.id,
    campaignName: ACTIVE_SEASONAL_CAMPAIGN.name,
    generatedAt: new Date().toISOString(),
    assets,
  };
  fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  const copyKit = `# Campaign Creative & Copy Kit — ${ACTIVE_SEASONAL_CAMPAIGN.name} (${ACTIVE_SEASONAL_CAMPAIGN.id})

- **Promo URL (UTM):** \`https://www.researchpeptide.eu/en/deals?utm_source=campaign&utm_medium=social&utm_campaign=winter-lab-2026\`
- **Code:** \`${ACTIVE_SEASONAL_CAMPAIGN.code}\` (also auto-applied at Cart & Checkout)
- **Window:** \`2026-12-17 00:00\` to \`2026-12-31 23:59:59 CET (Europe/Amsterdam)\`

## Headlines (3 Variants)
1. Save up to 15% on Q4 Lab Orders + Free EU & UK Shipping from €250
2. Year-End Winter Lab Dispatch: Spend €150+ Save 10%, €300+ Save 15%
3. Cold-Chain Ready in Europe: Lower €250 Free Shipping + Spend-and-Save Through Dec 31

## CTAs (3 Variants)
1. Explore Winter Deals
2. Unlock Tier Savings
3. Browse Eligible Reagents

## Email Copy (Plain Text / Broadcast)
Subject: Year-End Winter Lab Dispatch: Up to 15% Off + Free EU/UK Shipping at €250

Through December 31 (23:59 CET), eligible regular-priced orders in EUR automatically unlock:
- Spend €150+ -> 10% off
- Spend €300+ -> 15% off
- Orders €250+ -> Free EU & UK standard shipping (reduced from €500)

Use code WINTER26 or let your cart apply tiers automatically:
https://www.researchpeptide.eu/en/deals?utm_source=email&utm_medium=newsletter&utm_campaign=winter-lab-2026

(Excludes already-discounted sale items and 10+ unit wholesale bulk lines. Laboratory research use only.)

## WhatsApp Broadcast Copy
Year-End Winter Lab Dispatch is live through Dec 31 (23:59 CET):
• €150+ eligible retail orders: 10% off
• €300+ eligible retail orders: 15% off
• €250+ orders: Free EU & UK delivery from the Netherlands (reduced from €500)
Browse qualifying research reagents: https://www.researchpeptide.eu/en/deals?utm_source=whatsapp&utm_medium=broadcast&utm_campaign=winter-lab-2026

## SMS Copy (< 160 chars)
Research Peptides EU Winter Dispatch: Save 10% at €150+ or 15% at €300+ (WINTER26) + €250 free EU/UK shipping thru Dec 31: www.researchpeptide.eu/en/deals
`;
  fs.writeFileSync(path.join(OUT_DIR, 'copy-kit.md'), copyKit, 'utf8');
  console.log(`[promo:creatives] Generated ${assets.length} creative sizes + manifest + copy-kit in ${OUT_DIR}`);
}

main().catch((err) => {
  console.error('[promo:creatives] Failed:', err);
  process.exit(1);
});
