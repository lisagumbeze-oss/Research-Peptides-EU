/**
 * Generates an official Order Invoice PDF or Order Receipt PDF straight from the
 * canonical Neon `orders` database row (one-click attachment in Admin composer).
 */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { toWinAnsiSafe } from './wholesaleInvoicePdf.js';

const NAVY = rgb(15 / 255, 39 / 255, 68 / 255);
const TEAL = rgb(45 / 255, 181 / 255, 163 / 255);
const MIST = rgb(244 / 255, 250 / 255, 249 / 255);
const BORDER = rgb(208 / 255, 232 / 255, 228 / 255);
const TEXT_MAIN = rgb(15 / 255, 23 / 255, 42 / 255);
const TEXT_MUTED = rgb(74 / 255, 97 / 255, 112 / 255);
const WHITE = rgb(1, 1, 1);

function symForCurrency(currency: string): string {
  const c = String(currency || 'EUR').toUpperCase();
  if (c === 'GBP') return '£';
  if (c === 'EUR') return '€';
  if (c === 'USD') return '$';
  return `${c} `;
}

export async function generateOrderDocumentPdf(
  order: Record<string, any>,
  kind: 'invoice' | 'receipt',
): Promise<{ filename: string; bytes: Uint8Array }> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([595.28, 841.89]);
  const [w, h] = [595.28, 841.89];
  const mx = 40;
  const cw = w - mx * 2;

  const shortId = String(order.id || '').slice(0, 8).toUpperCase();
  const currency = String(order.currency || 'EUR').toUpperCase();
  const sym = symForCurrency(currency);
  const docTitle = kind === 'receipt' ? 'PAYMENT RECEIPT' : 'ORDER INVOICE';
  const addr = order.shipping_address || {};

  // Header band
  page.drawRectangle({ x: 0, y: h - 82, width: w, height: 82, color: NAVY });
  page.drawRectangle({ x: 0, y: h - 86, width: w, height: 4, color: TEAL });
  page.drawText('Research Peptides EU', { x: mx, y: h - 38, size: 16, font: bold, color: WHITE });
  page.drawText('Vivaldistraat 19, 5283 KP Boxtel, Netherlands', { x: mx, y: h - 54, size: 8, font, color: rgb(0.8, 0.9, 0.88) });
  page.drawText('info@researchpeptide.eu', { x: mx, y: h - 66, size: 8, font, color: rgb(0.8, 0.9, 0.88) });

  const tw = bold.widthOfTextAtSize(docTitle, 13);
  page.drawText(docTitle, { x: w - mx - tw, y: h - 38, size: 13, font: bold, color: TEAL });
  const refStr = `Order #${shortId}`;
  const rw = bold.widthOfTextAtSize(refStr, 10);
  page.drawText(refStr, { x: w - mx - rw, y: h - 54, size: 10, font: bold, color: WHITE });
  const dateStr = `Date: ${String(order.created_at || new Date().toISOString()).slice(0, 10)}`;
  const dw = font.widthOfTextAtSize(dateStr, 8);
  page.drawText(dateStr, { x: w - mx - dw, y: h - 66, size: 8, font, color: rgb(0.8, 0.9, 0.88) });

  // Customer block
  let y = h - 108;
  page.drawRectangle({ x: mx, y: y - 64, width: cw, height: 64, color: MIST, borderColor: BORDER, borderWidth: 0.75 });
  page.drawText('BILL / SHIP TO', { x: mx + 12, y: y - 16, size: 7, font: bold, color: NAVY });
  page.drawText(toWinAnsiSafe(addr.fullName || 'Customer'), { x: mx + 12, y: y - 30, size: 9, font: bold, color: TEXT_MAIN });
  page.drawText(toWinAnsiSafe(addr.email || ''), { x: mx + 12, y: y - 42, size: 8, font, color: TEXT_MUTED });
  const cityLine = [addr.address, addr.postalCode, addr.city, addr.country].filter(Boolean).join(', ');
  page.drawText(toWinAnsiSafe(cityLine), { x: mx + 12, y: y - 54, size: 8, font, color: TEXT_MUTED });

  y -= 86;
  // Table header
  page.drawRectangle({ x: mx, y: y - 22, width: cw, height: 22, color: NAVY });
  page.drawText('ITEM', { x: mx + 10, y: y - 14, size: 8, font: bold, color: WHITE });
  page.drawText('QTY', { x: mx + cw - 170, y: y - 14, size: 8, font: bold, color: WHITE });
  page.drawText('UNIT', { x: mx + cw - 120, y: y - 14, size: 8, font: bold, color: WHITE });
  page.drawText('LINE TOTAL', { x: mx + cw - 65, y: y - 14, size: 8, font: bold, color: WHITE });
  y -= 22;

  const items = Array.isArray(order.items) ? order.items : [];
  for (const item of items) {
    const qty = Number(item.quantity || 1);
    const unit = Number(item.price || 0);
    const lineTotal = qty * unit;
    const label = toWinAnsiSafe(`${item.title || item.name || 'Item'}${item.specification ? ` (${item.specification})` : ''}`).slice(0, 68);
    y -= 22;
    page.drawLine({ start: { x: mx, y }, end: { x: mx + cw, y }, thickness: 0.4, color: BORDER });
    page.drawText(label, { x: mx + 10, y: y + 7, size: 8, font, color: TEXT_MAIN });
    page.drawText(String(qty), { x: mx + cw - 170, y: y + 7, size: 8, font, color: TEXT_MAIN });
    page.drawText(toWinAnsiSafe(`${sym}${unit.toFixed(2)}`), { x: mx + cw - 120, y: y + 7, size: 8, font, color: TEXT_MAIN });
    page.drawText(toWinAnsiSafe(`${sym}${lineTotal.toFixed(2)}`), { x: mx + cw - 65, y: y + 7, size: 8, font: bold, color: TEXT_MAIN });
    if (y < 140) break;
  }

  y -= 34;
  page.drawRectangle({ x: mx + cw - 200, y: y - 28, width: 200, height: 28, color: NAVY });
  page.drawText(`TOTAL (${currency})`, { x: mx + cw - 190, y: y - 18, size: 9, font: bold, color: WHITE });
  const totalTxt = toWinAnsiSafe(`${sym}${Number(order.total_amount || 0).toFixed(2)}`);
  const gtw = bold.widthOfTextAtSize(totalTxt, 10.5);
  page.drawText(totalTxt, { x: mx + cw - gtw - 10, y: y - 18.5, size: 10.5, font: bold, color: TEAL });

  page.drawText(
    toWinAnsiSafe(
      kind === 'receipt'
        ? `Status: ${String(order.status || 'paid').toUpperCase()} · Thank you for your order. Laboratory research use only.`
        : `Status: ${String(order.status || 'pending').toUpperCase()} · Official order invoice from Research Peptides EU. Laboratory research use only.`,
    ),
    { x: mx, y: 36, size: 7.5, font, color: TEXT_MUTED },
  );

  const bytes = await pdf.save();
  return {
    filename: `${kind === 'receipt' ? 'Receipt' : 'Invoice'}-RPEU-${shortId}.pdf`,
    bytes,
  };
}
