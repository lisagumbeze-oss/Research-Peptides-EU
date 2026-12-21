import fs from 'fs';
import path from 'path';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import QRCode from 'qrcode';
import type { WholesaleInvoiceSettings } from '../../shared/wholesalePricing.js';
import type { ProformaInvoiceSnapshot } from './wholesaleInvoiceService.js';

const NAVY = rgb(15 / 255, 39 / 255, 68 / 255); // #0F2744
const TEAL = rgb(45 / 255, 181 / 255, 163 / 255); // #2DB5A3
const TEAL_DARK = rgb(18 / 255, 128 / 255, 114 / 255);
const MIST = rgb(244 / 255, 250 / 255, 249 / 255);
const BORDER = rgb(208 / 255, 232 / 255, 228 / 255);
const TEXT_MAIN = rgb(15 / 255, 23 / 255, 42 / 255);
const TEXT_MUTED = rgb(74 / 255, 97 / 255, 112 / 255);
const SUCCESS = rgb(5 / 255, 122 / 255, 85 / 255);
const WHITE = rgb(1, 1, 1);

/**
 * Sanitize text for PDF StandardFonts (WinAnsi encoding).
 * Preserves EUR (€), GBP (£), and Western European accented letters.
 * Gracefully maps unsupported Unicode symbols (e.g., ₦ -> NGN ) so pdf-lib never throws.
 */
export function toWinAnsiSafe(input: string | null | undefined): string {
  if (input == null) return '';
  let s = String(input)
    .replace(/₦/g, 'NGN ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2212/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, ' ');
  // Strip any remaining characters outside Latin-1 / WinAnsi safe range (except € U+20AC, £ U+00A3, etc.)
  s = s.replace(/[^\x20-\x7E\xA0-\xFF\u20AC]/g, '?');
  return s;
}

function currencySymbol(currency: string): string {
  const c = String(currency || 'EUR').toUpperCase();
  if (c === 'EUR') return '€';
  if (c === 'GBP') return '£';
  if (c === 'USD') return '$';
  if (c === 'NGN') return 'NGN ';
  return `${c} `;
}

function formatMoneySafe(amount: number, currency: string): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const sym = currencySymbol(currency);
  return toWinAnsiSafe(`${sym}${safe.toFixed(2)}`);
}

function formatDateSafe(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      timeZone: 'UTC',
    }).format(new Date(iso));
  } catch {
    return String(iso).slice(0, 10);
  }
}

function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const safe = toWinAnsiSafe(text);
  if (!safe) return [];
  const paragraphs = safe.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        // Break oversized single tokens (e.g., long URLs or SKUs)
        if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            if (font.widthOfTextAtSize(chunk + ch, fontSize) > maxWidth && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function readBrandLogoBytes(): Buffer | null {
  const candidates = [
    path.resolve(process.cwd(), 'public', 'brand_logo.png'),
    path.resolve(process.cwd(), 'dist', 'brand_logo.png'),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        return fs.readFileSync(p);
      }
    } catch {
      // continue
    }
  }
  return null;
}

async function fetchImageBytesSafe(url: string, timeoutMs = 1500): Promise<Uint8Array | null> {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const contentType = String(res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('png') && !contentType.includes('jpeg') && !contentType.includes('jpg')) {
      return null;
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    return buf.length > 0 && buf.length < 400_000 ? buf : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function generateProformaInvoicePdf(
  snapshot: ProformaInvoiceSnapshot,
  settings: WholesaleInvoiceSettings,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(toWinAnsiSafe(`Proforma Invoice ${snapshot.invoiceNumber} - ${settings.tradingName}`));
  pdfDoc.setAuthor(toWinAnsiSafe(settings.legalName || settings.tradingName));
  pdfDoc.setSubject(toWinAnsiSafe(`Proforma Invoice for ${snapshot.totals.totalUnits} units`));
  pdfDoc.setCreator('Research Peptides EU Wholesale Engine');

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageSize: [number, number] =
    settings.paperSize === 'LETTER' ? [612, 792] : [595.28, 841.89];
  const [pageW, pageH] = pageSize;
  const marginX = 36;
  const contentW = pageW - marginX * 2;
  const footerH = 38;
  const bottomLimit = footerH + 14;

  // Optional embedded logo
  let logoImage: Awaited<ReturnType<typeof pdfDoc.embedPng>> | null = null;
  const logoBytes = readBrandLogoBytes();
  if (logoBytes) {
    try {
      logoImage = await pdfDoc.embedPng(logoBytes);
    } catch {
      logoImage = null;
    }
  }

  // Optional QR code for "Resume your order" link
  let qrImage: Awaited<ReturnType<typeof pdfDoc.embedPng>> | null = null;
  try {
    const qrBuf = await QRCode.toBuffer(snapshot.resumeUrl, {
      type: 'png',
      width: 140,
      margin: 1,
      color: { dark: '#0F2744', light: '#FFFFFF' },
    });
    qrImage = await pdfDoc.embedPng(qrBuf);
  } catch {
    qrImage = null;
  }

  // Fetch line item thumbnails only when enabled and order is compact (<= 15 lines) to stay fast.
  const thumbMap = new Map<string, Awaited<ReturnType<typeof pdfDoc.embedPng>>>();
  if (settings.showImages && snapshot.items.length <= 15) {
    await Promise.all(
      snapshot.items.map(async (line) => {
        if (!line.imageUrl) return;
        const bytes = await fetchImageBytesSafe(line.imageUrl);
        if (!bytes) return;
        try {
          const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
          const img = isPng ? await pdfDoc.embedPng(bytes) : await pdfDoc.embedJpg(bytes);
          thumbMap.set(`${line.lineNumber}`, img);
        } catch {
          // ignore unsupported image data
        }
      }),
    );
  }

  const pages: PDFPage[] = [];
  let page = pdfDoc.addPage(pageSize);
  pages.push(page);
  let y = pageH - 32;

  const colWidths = {
    num: 24,
    item: contentW - (24 + 42 + 64 + 66 + 70),
    qty: 42,
    unit: 64,
    tier: 66,
    total: 70,
  };
  const colX = {
    num: marginX,
    item: marginX + colWidths.num,
    qty: marginX + colWidths.num + colWidths.item,
    unit: marginX + colWidths.num + colWidths.item + colWidths.qty,
    tier: marginX + colWidths.num + colWidths.item + colWidths.qty + colWidths.unit,
    total: marginX + colWidths.num + colWidths.item + colWidths.qty + colWidths.unit + colWidths.tier,
  };

  const drawTableHeader = () => {
    const headerH = 22;
    page.drawRectangle({
      x: marginX,
      y: y - headerH,
      width: contentW,
      height: headerH,
      color: NAVY,
    });
    const ty = y - 14.5;
    page.drawText('#', { x: colX.num + 6, y: ty, size: 7.5, font: fontBold, color: WHITE });
    page.drawText('PRODUCT / VARIANT / SKU', {
      x: colX.item + 4,
      y: ty,
      size: 7.5,
      font: fontBold,
      color: WHITE,
    });
    page.drawText('QTY', { x: colX.qty + 10, y: ty, size: 7.5, font: fontBold, color: WHITE });
    page.drawText('UNIT PRICE', { x: colX.unit + 4, y: ty, size: 7.5, font: fontBold, color: WHITE });
    page.drawText('TIER', { x: colX.tier + 6, y: ty, size: 7.5, font: fontBold, color: WHITE });
    const totalLabel = 'LINE TOTAL';
    const totalW = fontBold.widthOfTextAtSize(totalLabel, 7.5);
    page.drawText(totalLabel, {
      x: colX.total + colWidths.total - totalW - 6,
      y: ty,
      size: 7.5,
      font: fontBold,
      color: WHITE,
    });
    y -= headerH;
  };

  const addNewPage = (withTableHeader = false) => {
    page = pdfDoc.addPage(pageSize);
    pages.push(page);
    y = pageH - 36;
    page.drawText(
      toWinAnsiSafe(`PROFORMA INVOICE ${snapshot.invoiceNumber}  ·  ${settings.tradingName}`),
      { x: marginX, y, size: 8, font: fontBold, color: TEXT_MUTED },
    );
    y -= 14;
    if (withTableHeader) {
      drawTableHeader();
    }
  };

  // --- Header Band ---
  const bannerH = 84;
  page.drawRectangle({
    x: 0,
    y: pageH - bannerH,
    width: pageW,
    height: bannerH,
    color: NAVY,
  });
  page.drawRectangle({
    x: 0,
    y: pageH - bannerH - 4,
    width: pageW,
    height: 4,
    color: TEAL,
  });

  let brandX = marginX;
  if (logoImage) {
    const logoSize = 46;
    page.drawRectangle({
      x: marginX,
      y: pageH - 65,
      width: logoSize,
      height: logoSize,
      color: WHITE,
    });
    page.drawImage(logoImage, {
      x: marginX + 2,
      y: pageH - 63,
      width: logoSize - 4,
      height: logoSize - 4,
    });
    brandX = marginX + logoSize + 12;
  }

  page.drawText(toWinAnsiSafe(settings.tradingName || 'Wholesale Store'), {
    x: brandX,
    y: pageH - 38,
    size: 15,
    font: fontBold,
    color: WHITE,
  });
  if (settings.legalName && settings.legalName !== settings.tradingName) {
    page.drawText(toWinAnsiSafe(settings.legalName), {
      x: brandX,
      y: pageH - 52,
      size: 8.5,
      font: fontRegular,
      color: rgb(200 / 255, 224 / 255, 220 / 255),
    });
  }
  const sellerSub = [settings.email, settings.website].filter(Boolean).join('  ·  ');
  if (sellerSub) {
    page.drawText(toWinAnsiSafe(sellerSub), {
      x: brandX,
      y: pageH - 64,
      size: 7.5,
      font: fontRegular,
      color: rgb(180 / 255, 210 / 255, 206 / 255),
    });
  }

  // Right side: Document badge + Invoice number
  const titleText = 'PROFORMA INVOICE';
  const titleW = fontBold.widthOfTextAtSize(titleText, 13);
  page.drawText(titleText, {
    x: pageW - marginX - titleW,
    y: pageH - 36,
    size: 13,
    font: fontBold,
    color: TEAL,
  });
  const numText = toWinAnsiSafe(snapshot.invoiceNumber);
  const numW = fontBold.widthOfTextAtSize(numText, 10);
  page.drawText(numText, {
    x: pageW - marginX - numW,
    y: pageH - 52,
    size: 10,
    font: fontBold,
    color: WHITE,
  });
  const dateLine = `Issued: ${formatDateSafe(snapshot.issueDateIso)}  ·  Valid until: ${formatDateSafe(snapshot.validUntilIso)}`;
  const dateW = fontRegular.widthOfTextAtSize(dateLine, 7.5);
  page.drawText(dateLine, {
    x: pageW - marginX - dateW,
    y: pageH - 64,
    size: 7.5,
    font: fontRegular,
    color: rgb(200 / 255, 224 / 255, 220 / 255),
  });

  y = pageH - bannerH - 22;

  // --- Seller & Buyer Blocks ---
  const blockW = (contentW - 14) / 2;
  const sellerLines: string[] = [];
  if (settings.legalName) sellerLines.push(settings.legalName);
  if (settings.address) sellerLines.push(...wrapText(settings.address, fontRegular, 8, blockW - 20));
  if (settings.phone) sellerLines.push(`Tel: ${settings.phone}`);
  if (settings.email) sellerLines.push(`Email: ${settings.email}`);
  if (settings.taxId) sellerLines.push(`VAT / Tax ID: ${settings.taxId}`);

  const buyerLines: string[] = [];
  const b = snapshot.buyer;
  if (b.company) buyerLines.push(b.company);
  if (b.name) buyerLines.push(b.name);
  if (b.email) buyerLines.push(b.email);
  if (b.phone) buyerLines.push(`Tel: ${b.phone}`);
  if (b.address) buyerLines.push(...wrapText(b.address, fontRegular, 8, blockW - 20));
  if (b.taxId) buyerLines.push(`Tax ID: ${b.taxId}`);
  if (b.poNumber) buyerLines.push(`PO #: ${b.poNumber}`);
  if (b.notes) buyerLines.push(...wrapText(`Notes: ${b.notes}`, fontRegular, 7.5, blockW - 20));
  if (buyerLines.length === 0) {
    buyerLines.push('Wholesale Buyer (details optional)');
    buyerLines.push('Complete delivery details at checkout.');
  }

  const boxH = Math.max(sellerLines.length, buyerLines.length) * 11 + 26;
  page.drawRectangle({
    x: marginX,
    y: y - boxH,
    width: blockW,
    height: boxH,
    color: MIST,
    borderColor: BORDER,
    borderWidth: 0.75,
  });
  page.drawRectangle({
    x: marginX + blockW + 14,
    y: y - boxH,
    width: blockW,
    height: boxH,
    color: MIST,
    borderColor: BORDER,
    borderWidth: 0.75,
  });

  page.drawText('FROM (SELLER)', {
    x: marginX + 10,
    y: y - 14,
    size: 7,
    font: fontBold,
    color: TEAL_DARK,
  });
  sellerLines.forEach((line, i) => {
    page.drawText(toWinAnsiSafe(line), {
      x: marginX + 10,
      y: y - 26 - i * 11,
      size: 8,
      font: i === 0 ? fontBold : fontRegular,
      color: TEXT_MAIN,
    });
  });

  page.drawText('PREPARED FOR (BUYER)', {
    x: marginX + blockW + 24,
    y: y - 14,
    size: 7,
    font: fontBold,
    color: TEAL_DARK,
  });
  buyerLines.forEach((line, i) => {
    page.drawText(toWinAnsiSafe(line), {
      x: marginX + blockW + 24,
      y: y - 26 - i * 11,
      size: 8,
      font: i === 0 && (b.company || b.name) ? fontBold : fontRegular,
      color: TEXT_MAIN,
    });
  });

  y -= boxH + 16;

  // --- Items Table ---
  drawTableHeader();

  for (let idx = 0; idx < snapshot.items.length; idx += 1) {
    const line = snapshot.items[idx];
    const thumb = thumbMap.get(`${line.lineNumber}`);
    const thumbOffset = thumb ? 28 : 0;
    const textColW = colWidths.item - 10 - thumbOffset;

    const titleLines = wrapText(line.title, fontBold, 8.2, textColW);
    const metaParts: string[] = [];
    if (settings.showSku && line.sku) metaParts.push(`SKU: ${line.sku}`);
    if (line.variantLabel) metaParts.push(`Size/Variant: ${line.variantLabel}`);
    if (line.attributes.length > 0) {
      metaParts.push(line.attributes.map((a) => `${a.key}: ${a.value}`).join(' · '));
    }
    metaParts.push(line.availability);
    const metaLines = wrapText(metaParts.join('  |  '), fontRegular, 6.8, textColW);
    const descLines =
      settings.showDescription && line.description
        ? wrapText(line.description, fontRegular, 6.5, textColW).slice(0, 2)
        : [];

    const rowH = Math.max(
      thumb ? 32 : 24,
      titleLines.length * 10 + metaLines.length * 8.5 + descLines.length * 8 + 10,
    );

    if (y - rowH < bottomLimit) {
      addNewPage(true);
    }

    if (idx % 2 === 1) {
      page.drawRectangle({
        x: marginX,
        y: y - rowH,
        width: contentW,
        height: rowH,
        color: MIST,
      });
    }
    page.drawLine({
      start: { x: marginX, y: y - rowH },
      end: { x: marginX + contentW, y: y - rowH },
      thickness: 0.4,
      color: BORDER,
    });

    const topTextY = y - 12;
    page.drawText(String(line.lineNumber), {
      x: colX.num + 6,
      y: topTextY,
      size: 7.5,
      font: fontRegular,
      color: TEXT_MUTED,
    });

    if (thumb) {
      page.drawImage(thumb, {
        x: colX.item + 4,
        y: y - 28,
        width: 22,
        height: 22,
      });
    }

    let cursorY = topTextY;
    for (const tl of titleLines) {
      page.drawText(tl, {
        x: colX.item + 4 + thumbOffset,
        y: cursorY,
        size: 8.2,
        font: fontBold,
        color: TEXT_MAIN,
      });
      cursorY -= 10;
    }
    for (const ml of metaLines) {
      page.drawText(ml, {
        x: colX.item + 4 + thumbOffset,
        y: cursorY,
        size: 6.8,
        font: fontRegular,
        color: TEXT_MUTED,
      });
      cursorY -= 8.5;
    }
    for (const dl of descLines) {
      page.drawText(dl, {
        x: colX.item + 4 + thumbOffset,
        y: cursorY,
        size: 6.5,
        font: fontRegular,
        color: TEXT_MUTED,
      });
      cursorY -= 8;
    }

    page.drawText(String(line.quantity), {
      x: colX.qty + 10,
      y: topTextY,
      size: 8.2,
      font: fontBold,
      color: TEXT_MAIN,
    });

    page.drawText(formatMoneySafe(line.unitPrice, snapshot.totals.currency), {
      x: colX.unit + 4,
      y: topTextY,
      size: 8,
      font: fontBold,
      color: TEXT_MAIN,
    });
    if (line.unitSavings > 0) {
      page.drawText(`Was ${formatMoneySafe(line.retailUnitPrice, snapshot.totals.currency)}`, {
        x: colX.unit + 4,
        y: topTextY - 9.5,
        size: 6.3,
        font: fontRegular,
        color: TEXT_MUTED,
      });
    }

    page.drawText(toWinAnsiSafe(line.tierLabel), {
      x: colX.tier + 6,
      y: topTextY,
      size: 7.4,
      font: line.discountPercent > 0 ? fontBold : fontRegular,
      color: line.discountPercent > 0 ? SUCCESS : TEXT_MUTED,
    });
    if (line.discountPercent > 0) {
      page.drawText(toWinAnsiSafe(`-${line.discountPercent}%`), {
        x: colX.tier + 6,
        y: topTextY - 9.5,
        size: 6.6,
        font: fontBold,
        color: SUCCESS,
      });
    }

    const totalStr = formatMoneySafe(line.lineTotal, snapshot.totals.currency);
    const totalStrW = fontBold.widthOfTextAtSize(totalStr, 8.2);
    page.drawText(totalStr, {
      x: colX.total + colWidths.total - totalStrW - 6,
      y: topTextY,
      size: 8.2,
      font: fontBold,
      color: TEXT_MAIN,
    });

    y -= rowH;
  }

  // --- Totals & Resume QR Section ---
  const summaryBlockH = 132;
  if (y - summaryBlockH < bottomLimit) {
    addNewPage(false);
  }
  y -= 14;

  // Left: Resume Order QR block
  const leftW = contentW * 0.52;
  page.drawRectangle({
    x: marginX,
    y: y - 102,
    width: leftW,
    height: 102,
    color: MIST,
    borderColor: BORDER,
    borderWidth: 0.75,
  });
  let resumeTextX = marginX + 12;
  if (qrImage) {
    page.drawImage(qrImage, { x: marginX + 10, y: y - 88, width: 74, height: 74 });
    resumeTextX = marginX + 94;
  }
  page.drawText('RESUME YOUR ORDER', {
    x: resumeTextX,
    y: y - 22,
    size: 8,
    font: fontBold,
    color: NAVY,
  });
  const resumeDesc = wrapText(
    `Scan this QR code or open the link below to restore these ${snapshot.totals.totalUnits} units in the bulk builder and continue to checkout.`,
    fontRegular,
    7.2,
    leftW - (resumeTextX - marginX) - 12,
  );
  resumeDesc.forEach((l, i) => {
    page.drawText(l, {
      x: resumeTextX,
      y: y - 35 - i * 9.5,
      size: 7.2,
      font: fontRegular,
      color: TEXT_MUTED,
    });
  });
  const urlLines = wrapText(
    snapshot.resumeUrl,
    fontRegular,
    6.2,
    leftW - (resumeTextX - marginX) - 12,
  ).slice(0, 3);
  urlLines.forEach((l, i) => {
    page.drawText(l, {
      x: resumeTextX,
      y: y - 68 - i * 8,
      size: 6.2,
      font: fontRegular,
      color: TEAL_DARK,
    });
  });

  // Right: Totals box
  const rightX = marginX + leftW + 14;
  const rightW = contentW - leftW - 14;
  page.drawRectangle({
    x: rightX,
    y: y - 102,
    width: rightW,
    height: 102,
    color: WHITE,
    borderColor: BORDER,
    borderWidth: 0.75,
  });

  const drawTotalRow = (label: string, val: string, rowY: number, opts?: { bold?: boolean; color?: ReturnType<typeof rgb> }) => {
    const f = opts?.bold ? fontBold : fontRegular;
    const c = opts?.color ?? TEXT_MAIN;
    page.drawText(toWinAnsiSafe(label), { x: rightX + 10, y: rowY, size: 8, font: f, color: TEXT_MUTED });
    const w = f.widthOfTextAtSize(val, 8.2);
    page.drawText(val, { x: rightX + rightW - w - 10, y: rowY, size: 8.2, font: f, color: c });
  };

  drawTotalRow(
    `Retail subtotal (${snapshot.totals.totalUnits} units)`,
    formatMoneySafe(snapshot.totals.retailSubtotal, snapshot.totals.currency),
    y - 18,
  );
  drawTotalRow(
    'Bulk tier savings',
    snapshot.totals.wholesaleSavings > 0
      ? `-${formatMoneySafe(snapshot.totals.wholesaleSavings, snapshot.totals.currency)}`
      : formatMoneySafe(0, snapshot.totals.currency),
    y - 32,
    { bold: snapshot.totals.wholesaleSavings > 0, color: snapshot.totals.wholesaleSavings > 0 ? SUCCESS : TEXT_MUTED },
  );
  drawTotalRow(
    'Net subtotal',
    formatMoneySafe(snapshot.totals.netSubtotal, snapshot.totals.currency),
    y - 46,
    { bold: true },
  );
  drawTotalRow(
    'Shipping',
    snapshot.totals.shippingCost === 0
      ? 'Free'
      : toWinAnsiSafe(snapshot.totals.shippingLabel),
    y - 60,
  );
  drawTotalRow('Taxes / VAT', toWinAnsiSafe(snapshot.totals.taxLabel), y - 72);

  page.drawRectangle({
    x: rightX,
    y: y - 102,
    width: rightW,
    height: 24,
    color: NAVY,
  });
  page.drawText(`TOTAL (${snapshot.totals.currency})`, {
    x: rightX + 10,
    y: y - 93.5,
    size: 9,
    font: fontBold,
    color: WHITE,
  });
  const grandStr = formatMoneySafe(snapshot.totals.grandTotal, snapshot.totals.currency);
  const grandW = fontBold.widthOfTextAtSize(grandStr, 10.5);
  page.drawText(grandStr, {
    x: rightX + rightW - grandW - 10,
    y: y - 94,
    size: 10.5,
    font: fontBold,
    color: TEAL,
  });

  y -= 116;

  // Optional Bank Instructions (ONLY when configured by the owner)
  if (settings.bankInstructions) {
    const bankLines = wrapText(settings.bankInstructions, fontRegular, 7.2, contentW - 20);
    const bankH = bankLines.length * 9.5 + 22;
    if (y - bankH < bottomLimit) addNewPage(false);
    page.drawRectangle({
      x: marginX,
      y: y - bankH,
      width: contentW,
      height: bankH,
      color: MIST,
      borderColor: BORDER,
      borderWidth: 0.75,
    });
    page.drawText('PAYMENT / BANK INSTRUCTIONS', {
      x: marginX + 10,
      y: y - 13,
      size: 7,
      font: fontBold,
      color: NAVY,
    });
    bankLines.forEach((l, i) => {
      page.drawText(l, {
        x: marginX + 10,
        y: y - 24 - i * 9.5,
        size: 7.2,
        font: fontRegular,
        color: TEXT_MAIN,
      });
    });
    y -= bankH + 10;
  }

  // Proforma Terms & Disclaimer
  if (settings.termsText) {
    const termsLines = wrapText(settings.termsText, fontRegular, 6.8, contentW);
    const termsH = termsLines.length * 8.8 + 16;
    if (y - termsH < bottomLimit) addNewPage(false);
    page.drawText('TERMS & PROFORMA NOTICE', {
      x: marginX,
      y: y - 8,
      size: 7,
      font: fontBold,
      color: NAVY,
    });
    termsLines.forEach((l, i) => {
      page.drawText(l, {
        x: marginX,
        y: y - 19 - i * 8.8,
        size: 6.8,
        font: fontRegular,
        color: TEXT_MUTED,
      });
    });
  }

  // --- Footer + Page numbers on every page ---
  const totalPages = pages.length;
  pages.forEach((pg, index) => {
    pg.drawLine({
      start: { x: marginX, y: footerH - 8 },
      end: { x: pageW - marginX, y: footerH - 8 },
      thickness: 0.5,
      color: BORDER,
    });
    const footerTxt = toWinAnsiSafe(
      settings.footerText || `${settings.tradingName} · ${settings.email}`,
    );
    pg.drawText(footerTxt.slice(0, 125), {
      x: marginX,
      y: 16,
      size: 6.5,
      font: fontRegular,
      color: TEXT_MUTED,
    });
    const pageNumStr = `Page ${index + 1} of ${totalPages}`;
    const pW = fontRegular.widthOfTextAtSize(pageNumStr, 6.8);
    pg.drawText(pageNumStr, {
      x: pageW - marginX - pW,
      y: 16,
      size: 6.8,
      font: fontRegular,
      color: TEXT_MUTED,
    });
  });

  return pdfDoc.save();
}
