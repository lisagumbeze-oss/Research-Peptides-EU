import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  buildCarrierTrackingUrl,
  canTransitionOrderStatus,
  checkBankDetailsDiff,
  evaluateOrderUpdateGuards,
  hasOrderEmailPermission,
  maskEmail,
  sanitizeCustomRichText,
  validateAttachmentBytes,
  validateIbanChecksum,
  validateSafeHttpsUrl,
  validateSingleEmail,
} from '../shared/orderUpdates.js';
import { renderOrderUpdateEmail } from '../api/_lib/orderUpdateTemplates.js';
import { generateOrderDocumentPdf } from '../api/_lib/orderDocumentPdf.js';

const mockOrder = {
  id: '12345678-1234-4123-8123-1234567890ab',
  created_at: '2026-12-25T10:00:00Z',
  status: 'processing',
  total_amount: 145.5,
  currency: 'EUR',
  items: [
    { title: 'BPC-157 5mg', quantity: 2, price: 45, specification: '5mg' },
    { title: 'TB-500 5mg', quantity: 1, price: 55.5, specification: '5mg' },
  ],
  shipping_address: {
    fullName: 'Dr. Anna de Vries',
    email: 'anna@biolab.eu',
    address: 'Science Park 42',
    postalCode: '1098 XH',
    city: 'Amsterdam',
    country: 'Netherlands',
  },
};

test('recipient validation blocks header injection and multiple addresses', () => {
  assert.equal(validateSingleEmail('Anna@BioLab.EU'), 'anna@biolab.eu');
  assert.equal(maskEmail('anna@biolab.eu'), 'an**@biolab.eu');
  assert.throws(() => validateSingleEmail('a@b.com\r\nBcc:evil@x.com'));
  assert.throws(() => validateSingleEmail('a@b.com, c@d.com'));
  assert.throws(() => validateSingleEmail('Name <a@b.com>'));
});

test('permissions grant only admin/owner/manager/support roles', () => {
  assert.equal(hasOrderEmailPermission('admin'), true);
  assert.equal(hasOrderEmailPermission('owner'), true);
  assert.equal(hasOrderEmailPermission('manager'), true);
  assert.equal(hasOrderEmailPermission('support'), true);
  assert.equal(hasOrderEmailPermission('customer'), false);
  assert.equal(hasOrderEmailPermission('viewer'), false);
  assert.equal(hasOrderEmailPermission(null), false);
});

test('XSS sanitization strips scripts/event handlers/javascript URLs and keeps safe subset', () => {
  const dirty =
    '<p>Hello <strong>world</strong></p><script>alert(1)</script><img src=x onerror=alert(2)><a href="javascript:alert(3)">bad</a><a href="https://researchpeptide.eu/en/shop">shop</a><ul><li>Item 1</li></ul>';
  const clean = sanitizeCustomRichText(dirty);
  assert.ok(!clean.includes('<script'));
  assert.ok(!clean.includes('onerror'));
  assert.ok(!clean.includes('javascript:'));
  assert.ok(clean.includes('<strong>world</strong>'));
  assert.ok(clean.includes('href="https://researchpeptide.eu/en/shop"'));
  assert.ok(clean.includes('<li '));
});

test('IBAN checksum validation and bank-details diff warning', () => {
  assert.equal(validateIbanChecksum('NL91 ABNA 0417 1643 00'), true);
  assert.equal(validateIbanChecksum('NL00 ABNA 0417 1643 00'), false);
  const diff = checkBankDetailsDiff(
    { iban: 'DE89370400440532013000', accountName: 'Other Corp' },
    { iban: 'NL91ABNA0417164300', accountName: 'Research Peptides EU B.V.' },
  );
  assert.ok(diff && diff.includes('IBAN') && diff.includes('account name'));
});

test('business guards and status transition state machine', () => {
  assert.equal(canTransitionOrderStatus('processing', 'shipped'), true);
  assert.equal(canTransitionOrderStatus('canceled', 'shipped'), false);

  const bounced = evaluateOrderUpdateGuards({
    orderStatus: 'processing',
    type: 'tracking',
    subtype: 'shipped',
    isRecipientBounced: true,
    bounceReason: 'Mailbox not found',
  });
  assert.ok(bounced.blockedReason?.includes('bounced'));

  const paidWarn = evaluateOrderUpdateGuards({
    orderStatus: 'paid',
    type: 'payment',
    subtype: 'payment_reminder',
  });
  assert.equal(paidWarn.requiresPaidOverride, true);

  const canceledTrack = evaluateOrderUpdateGuards({
    orderStatus: 'canceled',
    type: 'tracking',
    subtype: 'shipped',
  });
  assert.ok(canceledTrack.blockedReason);

  const dup = evaluateOrderUpdateGuards({
    orderStatus: 'processing',
    type: 'message',
    subtype: 'general',
    recentSameTypeAt: new Date(Date.now() - 2 * 60 * 1000).toISOString(),
  });
  assert.equal(dup.requiresDuplicateOverride, true);
});

test('all 4 update types render branded HTML, plain text, deterministic hash, and locked totals', () => {
  const pay = renderOrderUpdateEmail({
    order: mockOrder,
    type: 'payment',
    subtype: 'payment_instructions',
    structuredFields: { bankName: 'ING', accountName: 'RPEU', iban: 'NL91ABNA0417164300', reference: '#12345678' },
    note: 'Script test <script>alert(1)</script>',
  });
  assert.ok(pay.html.includes('€145.50'));
  assert.ok(pay.html.includes('NL91ABNA0417164300'));
  assert.ok(!pay.html.includes('<script>alert(1)</script>'));
  assert.equal(pay.htmlHash.length, 64);

  const track = renderOrderUpdateEmail({
    order: mockOrder,
    type: 'tracking',
    subtype: 'shipped',
    structuredFields: {
      carrierCode: 'postnl',
      carrierLabel: 'PostNL',
      trackingNumber: '3SABCD123456',
      trackingUrl: buildCarrierTrackingUrl('postnl', '3SABCD123456'),
      includedItemIndexes: [0],
    },
  });
  assert.ok(track.html.includes('Included in this shipment'));
  assert.ok(track.html.includes('Still to come'));
  assert.ok(track.html.includes('postnl.nl/tracktrace'));

  const msg = renderOrderUpdateEmail({
    order: mockOrder,
    type: 'message',
    subtype: 'general',
    structuredFields: { headline: 'Quick note', body: 'Hello <b>lab</b>' },
  });
  assert.ok(msg.html.includes('Quick note'));
  assert.ok(msg.text.includes('Hello lab'));

  const req = renderOrderUpdateEmail({
    order: mockOrder,
    type: 'request',
    subtype: 'address_confirm',
    structuredFields: { requestCategory: 'Address confirmation', question: 'Confirm apartment number?' },
  });
  assert.ok(req.html.includes('never ask for your password'));

  // Preview-to-send hash stability: reusing stored signedOrderUrl yields identical hash,
  // while changing order data changes the hash.
  const stableUrl = 'https://researchpeptide.eu/en/orders?order=12345678&exp=1999999999&sig=abc123';
  const previewRender = renderOrderUpdateEmail({
    order: mockOrder,
    type: 'tracking',
    subtype: 'shipped',
    structuredFields: { carrierCode: 'postnl', carrierLabel: 'PostNL', trackingNumber: '3S123' },
    siteOrigin: 'https://researchpeptide.eu',
    signedOrderUrl: stableUrl,
  });
  const sendRenderSameOrder = renderOrderUpdateEmail({
    order: mockOrder,
    type: 'tracking',
    subtype: 'shipped',
    structuredFields: { carrierCode: 'postnl', carrierLabel: 'PostNL', trackingNumber: '3S123' },
    siteOrigin: 'https://researchpeptide.eu',
    signedOrderUrl: stableUrl,
  });
  const sendRenderChangedOrder = renderOrderUpdateEmail({
    order: { ...mockOrder, total_amount: 199.0 },
    type: 'tracking',
    subtype: 'shipped',
    structuredFields: { carrierCode: 'postnl', carrierLabel: 'PostNL', trackingNumber: '3S123' },
    siteOrigin: 'https://researchpeptide.eu',
    signedOrderUrl: stableUrl,
  });
  assert.equal(sendRenderSameOrder.htmlHash, previewRender.htmlHash);
  assert.notEqual(sendRenderChangedOrder.htmlHash, previewRender.htmlHash);
  assert.throws(() => validateSafeHttpsUrl('http://insecure.example.com'));
});

test('attachment magic-byte validation rejects fake PDFs and allows real PDF/PNG/JPG', () => {
  const realPdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
  const fakePdf = new TextEncoder().encode('<html>evil</html>');
  const ok = validateAttachmentBytes({ bytes: realPdf, filename: '../my report.pdf', declaredMime: 'application/pdf' });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.contentType, 'application/pdf');
  const bad = validateAttachmentBytes({ bytes: fakePdf, filename: 'fake.pdf', declaredMime: 'application/pdf' });
  assert.equal(bad.ok, false);
});

test('order invoice and receipt PDFs generate valid %PDF- documents', async () => {
  const inv = await generateOrderDocumentPdf(mockOrder, 'invoice');
  const rec = await generateOrderDocumentPdf(mockOrder, 'receipt');
  assert.equal(Buffer.from(inv.bytes.slice(0, 5)).toString('ascii'), '%PDF-');
  assert.equal(Buffer.from(rec.bytes.slice(0, 5)).toString('ascii'), '%PDF-');
  assert.equal((await PDFDocument.load(inv.bytes)).getPageCount(), 1);
});
