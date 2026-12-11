import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { SEO_DIR } from './config';
import { ensureDir, readJsonOrNull, writeJsonFile } from './io';
import type { BlogConfig, ImageManifestEntry, ImagePromptSpec, ProcessedImageAsset } from './types';
import { generateImageBuffer } from './providers';

const IMAGE_MANIFEST_PATH = path.join(SEO_DIR, 'image-manifest.json');
const BRAND_STYLE_PATH = path.join(SEO_DIR, 'brand-style.md');

export function loadBrandStyleRules(): string {
  if (!fs.existsSync(BRAND_STYLE_PATH)) {
    return 'Clean European biochemical laboratory aesthetic, clinical white and mist blue, navy accents, NO text, NO people.';
  }
  return fs.readFileSync(BRAND_STYLE_PATH, 'utf8');
}

function escapeXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates an editorial geometric scientific SVG template rendered via Sharp
 * as a zero-dependency visual fallback if external AI image providers fail twice.
 * Contains zero embedded readable text per brand-style rules.
 */
export async function renderBrandedTemplateBuffer(
  width: number,
  height: number,
  variantIndex: number,
): Promise<Buffer> {
  const accentColors = ['#0284C7', '#0EA5E9', '#1D4ED8', '#0F766E'];
  const accent = accentColors[variantIndex % accentColors.length];
  const rx1 = Math.round(width * 0.72);
  const ry1 = Math.round(height * 0.28);
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#F8FAFC"/>
      <stop offset="55%" stop-color="#EFF6FF"/>
      <stop offset="100%" stop-color="#E0F2FE"/>
    </linearGradient>
    <linearGradient id="vial" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.96"/>
      <stop offset="100%" stop-color="#DBEAFE" stop-opacity="0.88"/>
    </linearGradient>
    <radialGradient id="glow" cx="70%" cy="35%" r="55%">
      <stop offset="0%" stop-color="${escapeXml(accent)}" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="${escapeXml(accent)}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#bg)"/>
  <rect width="${width}" height="${height}" fill="url(#glow)"/>
  <g stroke="#CBD5E1" stroke-opacity="0.35" stroke-width="1">
    <line x1="0" y1="${Math.round(height * 0.25)}" x2="${width}" y2="${Math.round(height * 0.25)}"/>
    <line x1="0" y1="${Math.round(height * 0.5)}" x2="${width}" y2="${Math.round(height * 0.5)}"/>
    <line x1="0" y1="${Math.round(height * 0.75)}" x2="${width}" y2="${Math.round(height * 0.75)}"/>
    <line x1="${Math.round(width * 0.25)}" y1="0" x2="${Math.round(width * 0.25)}" y2="${height}"/>
    <line x1="${Math.round(width * 0.5)}" y1="0" x2="${Math.round(width * 0.5)}" y2="${height}"/>
    <line x1="${Math.round(width * 0.75)}" y1="0" x2="${Math.round(width * 0.75)}" y2="${height}"/>
  </g>
  <circle cx="${rx1}" cy="${ry1}" r="${Math.round(height * 0.26)}" fill="none" stroke="${escapeXml(accent)}" stroke-opacity="0.28" stroke-width="2"/>
  <circle cx="${rx1}" cy="${ry1}" r="${Math.round(height * 0.16)}" fill="none" stroke="#0B1C2D" stroke-opacity="0.16" stroke-width="1.5"/>
  <path d="M ${Math.round(width * 0.08)} ${Math.round(height * 0.76)} C ${Math.round(width * 0.22)} ${Math.round(height * 0.74)}, ${Math.round(width * 0.34)} ${Math.round(height * 0.28)}, ${Math.round(width * 0.44)} ${Math.round(height * 0.28)} C ${Math.round(width * 0.52)} ${Math.round(height * 0.28)}, ${Math.round(width * 0.6)} ${Math.round(height * 0.74)}, ${Math.round(width * 0.92)} ${Math.round(height * 0.76)}"
        fill="none" stroke="${escapeXml(accent)}" stroke-width="4" stroke-linecap="round" stroke-opacity="0.72"/>
  <rect x="${Math.round(width * 0.14)}" y="${Math.round(height * 0.24)}" width="${Math.round(width * 0.15)}" height="${Math.round(height * 0.54)}" rx="26" fill="url(#vial)" stroke="#0B1C2D" stroke-opacity="0.18" stroke-width="2"/>
  <rect x="${Math.round(width * 0.165)}" y="${Math.round(height * 0.17)}" width="${Math.round(width * 0.1)}" height="${Math.round(height * 0.075)}" rx="10" fill="#0B1C2D" fill-opacity="0.86"/>
  <rect x="${Math.round(width * 0.155)}" y="${Math.round(height * 0.56)}" width="${Math.round(width * 0.12)}" height="${Math.round(height * 0.19)}" rx="12" fill="${escapeXml(accent)}" fill-opacity="0.22"/>
</svg>`;

  return sharp(Buffer.from(svg)).png().toBuffer();
}

function appendManifestEntries(entries: ImageManifestEntry[]): void {
  const existing = readJsonOrNull<{ version: string; updatedAt: string; images: ImageManifestEntry[] }>(
    IMAGE_MANIFEST_PATH,
  ) ?? { version: '1.0', updatedAt: new Date().toISOString(), images: [] };

  const map = new Map(existing.images.map((item) => [item.id, item]));
  for (const entry of entries) {
    map.set(entry.id, entry);
  }
  writeJsonFile(IMAGE_MANIFEST_PATH, {
    version: '1.0',
    updatedAt: new Date().toISOString(),
    images: Array.from(map.values()),
  });
}

export async function generateAndProcessPostImages(params: {
  slug: string;
  imagePrompts: ImagePromptSpec[];
  config: BlogConfig;
  mock?: boolean;
  simulateProviderOutage?: boolean;
  outputRoot?: string;
}): Promise<{ assets: ProcessedImageAsset[]; generatedCount: number }> {
  const { slug, imagePrompts, config, mock = false, simulateProviderOutage = false } = params;
  const outputRoot = params.outputRoot || path.resolve(process.cwd(), 'public', 'blog-images');
  const postDir = path.join(outputRoot, slug);
  ensureDir(postDir);

  const brandGuide = loadBrandStyleRules();
  const normalizedPrompts: ImagePromptSpec[] = imagePrompts.length
    ? imagePrompts.slice(0, 3)
    : [
        {
          role: 'featured',
          prompt: `High-resolution European analytical chemistry studio scene of sterile lyophilized reagent vials and chromatography trace grid, cool daylight`,
          alt: `Sterile lyophilized peptide vials in a European analytical chemistry laboratory`,
        },
        {
          role: 'in-post',
          prompt: `Clean HPLC chromatogram instrumentation trace and calibrated micropipettes in a white biochemical lab`,
          alt: `Chromatography purity verification instrumentation in a research laboratory`,
          caption: 'Analytical HPLC instrumentation workflow for batch verification.',
        },
      ];

  const assets: ProcessedImageAsset[] = [];
  const manifestEntries: ImageManifestEntry[] = [];
  let generatedCount = 0;

  for (let i = 0; i < normalizedPrompts.length; i += 1) {
    const spec = normalizedPrompts[i];
    const isFeatured = i === 0 || spec.role === 'featured';
    const targetWidth = isFeatured ? 1200 : 960;
    const targetHeight = isFeatured ? 630 : 540;
    const budgetBytes = isFeatured ? 250 * 1024 : 150 * 1024;
    const baseName = isFeatured ? `${slug}-featured` : `${slug}-figure-${i}`;

    const fullPrompt = `${spec.prompt}. Follow style guide: clinical white/mist laboratory, navy accents, strictly zero text/letters/words, zero people, zero competitor logos. ${brandGuide.slice(0, 220)}`;

    let rawBuffer: Buffer | null = null;
    let usedProvider = 'sharp-branded-template';
    let aiGenerated = false;

    if (!mock && !simulateProviderOutage) {
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        try {
          const result = await generateImageBuffer({
            prompt: fullPrompt,
            provider: config.imageProvider,
            model: config.imageModel,
          });
          if (result) {
            rawBuffer = result.buffer;
            usedProvider = result.provider;
            aiGenerated = true;
            generatedCount += 1;
            break;
          }
        } catch (err) {
          console.warn(
            `[images] Attempt ${attempt}/2 failed for ${baseName}:`,
            err instanceof Error ? err.message : String(err),
          );
        }
      }
    }

    if (!rawBuffer) {
      rawBuffer = await renderBrandedTemplateBuffer(targetWidth, targetHeight, i);
      usedProvider = simulateProviderOutage ? 'sharp-branded-fallback' : mock ? 'sharp-branded-mock' : 'sharp-branded-fallback';
      aiGenerated = false;
    }

    const resized = sharp(rawBuffer).resize(targetWidth, targetHeight, { fit: 'cover' });
    const stats = await resized.clone().stats();
    const dom = stats.dominant;
    const dominantColor = `#${[dom.r, dom.g, dom.b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;

    // Strip metadata (EXIF/ICC removed by default in Sharp unless withMetadata() is called)
    let webpQuality = 82;
    let webpBuffer = await resized.clone().webp({ quality: webpQuality }).toBuffer();
    while (webpBuffer.byteLength > budgetBytes && webpQuality > 45) {
      webpQuality -= 10;
      webpBuffer = await resized.clone().webp({ quality: webpQuality }).toBuffer();
    }

    const avifBuffer = await resized.clone().avif({ quality: 55 }).toBuffer();
    const pngBuffer = await resized.clone().png({ compressionLevel: 9 }).toBuffer();

    const webpFile = `${baseName}.webp`;
    const avifFile = `${baseName}.avif`;
    const pngFile = `${baseName}.png`;

    fs.writeFileSync(path.join(postDir, webpFile), webpBuffer);
    fs.writeFileSync(path.join(postDir, avifFile), avifBuffer);
    fs.writeFileSync(path.join(postDir, pngFile), pngBuffer);

    const publicUrl = `/blog-images/${slug}/${webpFile}`;
    const avifUrl = `/blog-images/${slug}/${avifFile}`;
    const fallbackPngUrl = `/blog-images/${slug}/${pngFile}`;

    assets.push({
      role: isFeatured ? 'featured' : 'in-post',
      fileName: webpFile,
      publicUrl,
      avifUrl,
      fallbackPngUrl,
      width: targetWidth,
      height: targetHeight,
      bytes: webpBuffer.byteLength,
      alt: spec.alt,
      caption: spec.caption,
      dominantColor,
      provider: usedProvider,
      prompt: fullPrompt,
      aiGenerated,
    });

    manifestEntries.push({
      id: `${slug}:${baseName}`,
      slug,
      role: isFeatured ? 'featured' : 'in-post',
      publicUrl,
      avifUrl,
      fallbackPngUrl,
      width: targetWidth,
      height: targetHeight,
      bytes: webpBuffer.byteLength,
      provider: usedProvider,
      prompt: fullPrompt,
      alt: spec.alt,
      dominantColor,
      aiGenerated,
      createdAt: new Date().toISOString(),
    });
  }

  if (!params.outputRoot) {
    appendManifestEntries(manifestEntries);
  }

  return { assets, generatedCount };
}
