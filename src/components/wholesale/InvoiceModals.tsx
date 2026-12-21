import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CheckCircle2, Download, Loader2, Mail, X } from 'lucide-react';
import { Button } from '../../design-system';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { overlayMotion } from '../../design-system/motion';
import { formatCurrency } from '../../lib/utils';
import { BRAND_NAME } from '../../config/brand';

export type BuyerDetailsForm = {
  name: string;
  company: string;
  email: string;
  phone: string;
  address: string;
  taxId: string;
  poNumber: string;
  notes: string;
};

export type PreviewInvoiceLine = {
  lineNumber: number;
  productId: string;
  sku: string;
  title: string;
  variantLabel: string;
  availability: string;
  quantity: number;
  retailUnitPrice: number;
  unitPrice: number;
  unitSavings: number;
  tierLabel: string;
  discountPercent: number;
  lineTotal: number;
};

export type PreviewInvoiceSnapshot = {
  invoiceNumber: string;
  issueDateIso: string;
  validUntilIso: string;
  validityDays: number;
  buyer: BuyerDetailsForm;
  items: PreviewInvoiceLine[];
  totals: {
    currency: string;
    totalUnits: number;
    lineCount: number;
    retailSubtotal: number;
    wholesaleSavings: number;
    netSubtotal: number;
    shippingLabel: string;
    shippingCost: number | null;
    taxLabel: string;
    grandTotal: number;
  };
};

type EmailInvoiceModalProps = {
  isOpen: boolean;
  onClose: () => void;
  defaultEmail?: string;
  defaultName?: string;
  copyStoreDefault: boolean;
  summaryUnits: number;
  summaryTotal: number;
  onSubmit: (payload: {
    recipientEmail: string;
    name: string;
    note: string;
    copyToStore: boolean;
    website: string;
  }) => Promise<{ sentTo: string; invoiceNumber: string; dryRun?: boolean }>;
};

export function EmailInvoiceModal({
  isOpen,
  onClose,
  defaultEmail = '',
  defaultName = '',
  copyStoreDefault,
  summaryUnits,
  summaryTotal,
  onSubmit,
}: EmailInvoiceModalProps) {
  const reduceMotion = useReducedMotion();
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(isOpen, panelRef, onClose);

  const [email, setEmail] = useState(defaultEmail);
  const [name, setName] = useState(defaultName);
  const [note, setNote] = useState('');
  const [copyToStore, setCopyToStore] = useState(copyStoreDefault);
  const [website, setWebsite] = useState(''); // Honeypot
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setEmail(defaultEmail || '');
      setName(defaultName || '');
      setCopyToStore(copyStoreDefault);
      setError('');
      setSuccessMsg('');
    }
  }, [isOpen, defaultEmail, defaultName, copyStoreDefault]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    setSending(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await onSubmit({
        recipientEmail: email.trim(),
        name: name.trim(),
        note: note.trim(),
        copyToStore,
        website,
      });
      setSuccessMsg(
        `Invoice ${res.invoiceNumber} sent to ${res.sentTo}${res.dryRun ? ' (dry-run mode)' : ''}.`,
      );
      setNote('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to send invoice email right now.');
    } finally {
      setSending(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            {...overlayMotion(Boolean(reduceMotion))}
            onClick={onClose}
            className="absolute inset-0 bg-navy-950/50 backdrop-blur-sm"
            aria-hidden
          />
          <motion.div
            ref={panelRef}
            initial={reduceMotion ? { opacity: 1 } : { opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 12 }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="email-invoice-dialog-title"
            className="relative z-10 w-full max-w-md rounded-3xl bg-white border border-brand-100 shadow-elevated p-6 sm:p-7 space-y-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="h-10 w-10 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center shrink-0">
                  <Mail className="h-5 w-5" aria-hidden />
                </div>
                <div>
                  <h3
                    id="email-invoice-dialog-title"
                    className="font-display font-bold text-navy-950 text-lg leading-tight"
                  >
                    Send invoice by email
                  </h3>
                  <p className="text-xs text-steel-600">
                    {summaryUnits} units · {formatCurrency(summaryTotal)} proforma PDF
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-steel-600 hover:bg-brand-50"
                aria-label="Close dialog"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Honeypot */}
              <div className="hidden" aria-hidden="true">
                <label htmlFor="invoice-email-website">Website</label>
                <input
                  id="invoice-email-website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
              </div>

              <div>
                <label
                  htmlFor="invoice-recipient-email"
                  className="block text-xs font-bold uppercase tracking-wider text-steel-600 mb-1.5"
                >
                  Email address *
                </label>
                <input
                  id="invoice-recipient-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="procurement@lab.eu"
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:bg-white"
                />
              </div>

              <div>
                <label
                  htmlFor="invoice-recipient-name"
                  className="block text-xs font-bold uppercase tracking-wider text-steel-600 mb-1.5"
                >
                  Name (optional)
                </label>
                <input
                  id="invoice-recipient-name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Dr. Anna de Vries"
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:bg-white"
                />
              </div>

              <div>
                <label
                  htmlFor="invoice-email-note"
                  className="block text-xs font-bold uppercase tracking-wider text-steel-600 mb-1.5"
                >
                  Short note (optional)
                </label>
                <textarea
                  id="invoice-email-note"
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="PO reference, target delivery week, or questions…"
                  className="w-full px-4 py-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:bg-white"
                />
              </div>

              <label className="flex items-start gap-2.5 rounded-xl bg-mist-50 border border-brand-100 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={copyToStore}
                  onChange={(e) => setCopyToStore(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-brand-300 text-brand-600"
                />
                <span className="text-xs text-steel-600 leading-relaxed">
                  Send a copy of this request to <strong className="text-navy-950">{BRAND_NAME}</strong> so
                  they can contact me about this order.
                </span>
              </label>

              <div aria-live="polite" className="min-h-[20px]">
                {successMsg ? (
                  <p className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-bold text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
                    {successMsg}
                  </p>
                ) : null}
                {error ? (
                  <p
                    role="alert"
                    className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-bold text-red-700"
                  >
                    {error}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={onClose}
                  className="min-h-[44px] sm:flex-1"
                >
                  Close
                </Button>
                <Button
                  type="submit"
                  disabled={sending}
                  className="min-h-[44px] sm:flex-1 gap-2"
                >
                  {sending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      Sending…
                    </>
                  ) : (
                    <>
                      <Mail className="h-4 w-4" aria-hidden />
                      Send PDF invoice
                    </>
                  )}
                </Button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

type InvoicePreviewModalProps = {
  isOpen: boolean;
  onClose: () => void;
  snapshot: PreviewInvoiceSnapshot | null;
  onDownload: () => void;
  downloading: boolean;
};

export function InvoicePreviewModal({
  isOpen,
  onClose,
  snapshot,
  onDownload,
  downloading,
}: InvoicePreviewModalProps) {
  const reduceMotion = useReducedMotion();
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(isOpen, panelRef, onClose);

  return (
    <AnimatePresence>
      {isOpen && snapshot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            {...overlayMotion(Boolean(reduceMotion))}
            onClick={onClose}
            className="absolute inset-0 bg-navy-950/50 backdrop-blur-sm"
            aria-hidden
          />
          <motion.div
            ref={panelRef}
            initial={reduceMotion ? { opacity: 1 } : { opacity: 0, scale: 0.97, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 12 }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="invoice-preview-title"
            className="relative z-10 w-full max-w-3xl max-h-[88vh] flex flex-col rounded-3xl bg-white border border-brand-100 shadow-elevated overflow-hidden"
          >
            <div className="bg-navy-950 text-white px-6 py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-brand-300">
                  Proforma Invoice Preview
                </p>
                <h3 id="invoice-preview-title" className="font-display font-bold text-lg">
                  {BRAND_NAME} · Valid {snapshot.validityDays} days
                </h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-white/80 hover:bg-white/10"
                aria-label="Close preview"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="overflow-y-auto p-6 space-y-5 flex-1">
              <div className="overflow-x-auto rounded-2xl border border-brand-100">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-mist-50 border-b border-brand-100 uppercase tracking-wider text-steel-600">
                      <th className="px-3 py-2.5">#</th>
                      <th className="px-3 py-2.5">Product / SKU / Variant</th>
                      <th className="px-3 py-2.5 text-center">Qty</th>
                      <th className="px-3 py-2.5 text-right">Unit</th>
                      <th className="px-3 py-2.5">Tier</th>
                      <th className="px-3 py-2.5 text-right">Line Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {snapshot.items.map((item) => (
                      <tr key={`${item.lineNumber}-${item.productId}`} className="border-b last:border-b-0 border-brand-50">
                        <td className="px-3 py-2.5 text-steel-600 tabular-nums">{item.lineNumber}</td>
                        <td className="px-3 py-2.5">
                          <p className="font-bold text-navy-950">{item.title}</p>
                          <p className="text-[11px] text-steel-600">
                            SKU: {item.sku}
                            {item.variantLabel ? ` · ${item.variantLabel}` : ''} · {item.availability}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 text-center font-bold tabular-nums">{item.quantity}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatCurrency(item.unitPrice)}
                          {item.unitSavings > 0 ? (
                            <span className="block text-[10px] text-silver-400 line-through">
                              {formatCurrency(item.retailUnitPrice)}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5 text-success font-semibold whitespace-nowrap">
                          {item.discountPercent > 0 ? `${item.tierLabel} (-${item.discountPercent}%)` : item.tierLabel}
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold tabular-nums text-navy-950">
                          {formatCurrency(item.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <dl className="max-w-xs ml-auto space-y-1.5 text-sm">
                <div className="flex justify-between text-steel-600">
                  <dt>Retail subtotal ({snapshot.totals.totalUnits} units)</dt>
                  <dd className="tabular-nums">{formatCurrency(snapshot.totals.retailSubtotal)}</dd>
                </div>
                {snapshot.totals.wholesaleSavings > 0 ? (
                  <div className="flex justify-between text-success font-bold">
                    <dt>Bulk savings</dt>
                    <dd className="tabular-nums">−{formatCurrency(snapshot.totals.wholesaleSavings)}</dd>
                  </div>
                ) : null}
                <div className="flex justify-between text-steel-600">
                  <dt>Shipping</dt>
                  <dd>{snapshot.totals.shippingCost === 0 ? 'Free' : snapshot.totals.shippingLabel}</dd>
                </div>
                <div className="flex justify-between text-steel-600">
                  <dt>Taxes / VAT</dt>
                  <dd>{snapshot.totals.taxLabel}</dd>
                </div>
                <div className="flex justify-between border-t border-brand-100 pt-2 font-display font-bold text-navy-950 text-base">
                  <dt>Grand total</dt>
                  <dd className="text-brand-600 tabular-nums">{formatCurrency(snapshot.totals.grandTotal)}</dd>
                </div>
              </dl>

              <p className="text-[11px] text-steel-600">
                This preview is a proforma quotation (not a receipt or tax invoice). Final checkout validates live stock, shipping, and applicable taxes.
              </p>
            </div>

            <div className="px-6 py-4 bg-mist-50 border-t border-brand-100 flex flex-col-reverse sm:flex-row justify-end gap-2.5">
              <Button type="button" variant="outline" onClick={onClose} className="min-h-[44px]">
                Close
              </Button>
              <Button
                type="button"
                onClick={onDownload}
                disabled={downloading}
                className="min-h-[44px] gap-2"
              >
                <Download className="h-4 w-4" aria-hidden />
                {downloading ? 'Generating PDF…' : 'Download your invoice'}
              </Button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
