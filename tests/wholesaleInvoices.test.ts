import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  buildProformaInvoiceSnapshot,
  buildSafeInvoiceFilename,
  computeResumeDiff,
  InvoiceValidationError,
  signFallbackResumeToken,
  validateRecipientEmail,
  verifyFallbackResumeToken,
} from '../api/_lib/wholesaleInvoiceService.js';
import { generateProformaInvoicePdf, toWinAnsiSafe } from '../api/_lib/wholesaleInvoicePdf.js';
import {
  DEFAULT_WHOLESALE_CONFIG,
  type WholesaleProductLike,
} from '../shared/wholesalePricing.js';

const products: Record<string, WholesaleProductLike & { description?: string; images?: string[] }> = {
  p1: {
    id: 'p1',
    slug: 'bpc-157',
    title: 'BPC-157 Lyophilized Research Peptide (Extended Title for Wrapping Verification — EU Batch)',
    price: 50,
    inventory: 120,
    categories: ['peptides'],
    description: 'High-purity lyophilized research compound for in-vitro laboratory use.',
    variants: [
      {
        variation_id: 'SKU-BPC-5MG',
        display_name: '5mg Vial',
        display_price: 50,
        attributes: { attribute_pa_peptides: '5mg' },
      },
      {
        variation_id: 'SKU-BPC-10MG',
        display_name: '10mg Vial',
        display_price: 90,
        attributes: { attribute_pa_peptides: '10mg' },
      },
    ],
  },
  p2: {
    id: 'p2',
    slug: 'tb-500',
    title: 'TB-500 5mg Research Vial — Café & Résumé Special Characters Test',
    price: 60,
    inventory: 0,
    categories: ['peptides'],
  },
};

test('invoice snapshot excludes zero-qty lines, includes full SKU/variant details, and ignores tampered prices', () => {
  const snapshot = buildProformaInvoiceSnapshot({
    rawItems: [
      { productId: 'p1', specification: '10mg', quantity: 10, price: 0.01, total: 0.1 },
      { productId: 'p2', quantity: 0 }, // Must be excluded!
      { productId: 'p2', quantity: 2, price: 1 }, // 10 + 2 = 12 total -> Bulk 2 (-15%) via wholeCart!
    ],
    buyer: { name: 'Dr. Anna de Vries', company: 'BioLab NL', poNumber: 'PO-2026-88' },
    productsById: products,
    wholesaleConfig: DEFAULT_WHOLESALE_CONFIG,
    invoiceNumber: 'PI-2026-1001',
    resumeToken: 'tok_abc123',
    siteOrigin: 'https://www.researchpeptide.eu',
    now: new Date('2026-12-21T10:00:00Z'),
  });

  // Zero-qty line excluded -> exactly 2 lines
  assert.equal(snapshot.items.length, 2);
  assert.equal(snapshot.totals.totalUnits, 12);

  // Variant SKU & attributes captured, tampered client price ignored (90 * 0.85 = 76.50)
  assert.equal(snapshot.items[0].sku, 'SKU-BPC-10MG');
  assert.equal(snapshot.items[0].variantLabel, '10mg Vial');
  assert.equal(snapshot.items[0].unitPrice, 76.5);
  assert.equal(snapshot.items[0].lineTotal, 765);
  assert.equal(snapshot.items[0].discountPercent, 15);
  assert.equal(snapshot.items[0].availability, 'In stock');

  // p2: 60 * 0.85 = 51.00 * 2 = 102.00; inventory 0 reported honestly
  assert.equal(snapshot.items[1].unitPrice, 51);
  assert.equal(snapshot.items[1].lineTotal, 102);
  assert.equal(snapshot.items[1].availability, 'Made / allocated to order');

  // Totals exact match
  assert.equal(snapshot.totals.retailSubtotal, 1020);
  assert.equal(snapshot.totals.wholesaleSavings, 153);
  assert.equal(snapshot.totals.netSubtotal, 867);
  assert.equal(snapshot.totals.grandTotal, 867);
  assert.ok(snapshot.resumeUrl.includes('/wholesale?invoice=tok_abc123'));
});

test('PDF generator produces valid multi-page PDF for 110+ lines and handles €, £, ₦ & accents', async () => {
  // Verify WinAnsi helper preserves € / £ / accents and safely maps ₦
  assert.equal(toWinAnsiSafe('€100 £50 Café'), '€100 £50 Café');
  assert.equal(toWinAnsiSafe('₦5000'), 'NGN 5000');

  const manyProducts: Record<string, WholesaleProductLike> = {};
  const manyItems: Array<{ productId: string; quantity: number }> = [];
  for (let i = 1; i <= 110; i += 1) {
    const id = `bulk-prod-${i}`;
    manyProducts[id] = {
      id,
      slug: `compound-${i}`,
      title: `Research Compound #${i} — Lyophilized Analytical Grade Peptide (5mg Vial)`,
      price: 40 + (i % 10),
      inventory: 50,
    };
    manyItems.push({ productId: id, quantity: 1 });
  }

  const snapshot = buildProformaInvoiceSnapshot({
    rawItems: manyItems,
    buyer: { name: 'Lab Buyer', company: 'Müller Research GmbH' },
    productsById: manyProducts,
    wholesaleConfig: DEFAULT_WHOLESALE_CONFIG,
    invoiceNumber: 'PI-2026-1100',
    resumeToken: 'tok_big_110',
    siteOrigin: 'https://www.researchpeptide.eu',
  });

  const pdfBytes = await generateProformaInvoicePdf(snapshot, {
    ...DEFAULT_WHOLESALE_CONFIG.invoice,
    showImages: false,
  });
  const header = Buffer.from(pdfBytes.slice(0, 5)).toString('ascii');
  assert.equal(header, '%PDF-');

  const parsed = await PDFDocument.load(pdfBytes);
  assert.ok(parsed.getPageCount() >= 3, `Expected >= 3 pages for 110 lines, got ${parsed.getPageCount()}`);
});

test('HMAC fallback resume token verifies valid tokens, rejects expired or tampered tokens', () => {
  const valid = signFallbackResumeToken({
    inv: 'PI-20261221-ABCD',
    exp: Date.now() + 60_000,
    items: [{ p: 'p1', q: 10, s: '5mg' }],
  });
  const decoded = verifyFallbackResumeToken(valid);
  assert.ok(decoded);
  assert.equal(decoded.inv, 'PI-20261221-ABCD');
  assert.equal(decoded.items[0].q, 10);

  // Tampered token fails
  assert.equal(verifyFallbackResumeToken(`${valid}X`), null);

  // Expired token fails
  const expired = signFallbackResumeToken({
    inv: 'PI-OLD',
    exp: Date.now() - 1000,
    items: [{ p: 'p1', q: 1 }],
  });
  assert.equal(verifyFallbackResumeToken(expired), null);
});

test('computeResumeDiff detects live price changes and skipped products', () => {
  const diff = computeResumeDiff({
    savedItems: [
      { productId: 'p1', specification: '5mg', quantity: 6, unitPrice: 40 }, // live is 45 (50 * 0.9)
      { productId: 'missing-id', quantity: 3, unitPrice: 20 },
    ],
    productsById: products,
    wholesaleConfig: DEFAULT_WHOLESALE_CONFIG,
  });
  assert.equal(diff.items.length, 1);
  assert.equal(diff.priceChanged, true);
  assert.equal(diff.notices.length, 2);
});

test('email validation blocks header injection and multiple recipients; filename is sanitized', () => {
  assert.equal(validateRecipientEmail('Lab@Example.EU'), 'lab@example.eu');
  assert.throws(() => validateRecipientEmail('a@b.com\r\nBcc:evil@x.com'), InvoiceValidationError);
  assert.throws(() => validateRecipientEmail('a@b.com, c@d.com'), InvoiceValidationError);
  assert.throws(() => validateRecipientEmail('Name <a@b.com>'), InvoiceValidationError);

  const fn = buildSafeInvoiceFilename('Research/Peptides*EU', 'PI-2026-1001', '2026-12-21T12:00:00Z');
  assert.equal(fn, 'Invoice-ResearchPeptidesEU-PI-2026-1001-2026-12-21.pdf');
});
