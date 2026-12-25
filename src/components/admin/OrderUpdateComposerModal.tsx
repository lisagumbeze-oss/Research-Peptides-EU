import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Eye,
  HelpCircle,
  Loader2,
  Mail,
  MessageSquare,
  Monitor,
  Paperclip,
  Send,
  Smartphone,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { supabase } from '../../supabase';
import { useToastStore } from '../../store/useToastStore';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { cn, formatCurrency } from '../../lib/utils';
import {
  buildCarrierTrackingUrl,
  CONFIGURED_CARRIERS,
  defaultSubjectForUpdate,
  getSuggestedLinkedStatuses,
  ORDER_UPDATE_RATE_LIMITS,
  UPDATE_SUBTYPES,
  UPDATE_TYPE_LABELS,
  type OrderUpdateType,
} from '../../../shared/orderUpdates';

type OrderUpdateComposerModalProps = {
  isOpen: boolean;
  onClose: () => void;
  order: Record<string, any>;
  lastPaymentBaseline?: Record<string, any> | null;
  onSent: (opts: { statusChangedTo?: string | null }) => void;
};

type LocalUpload = {
  filename: string;
  contentType: string;
  size: number;
  contentBase64: string;
};

type PreviewResult = {
  previewId: string;
  updateId: string;
  subject: string;
  html: string;
  text: string;
  recipient: string;
  maskedRecipient: string;
  warnings: string[];
  blockedReason: string | null;
  requiresPaidOverride: boolean;
  requiresDuplicateOverride: boolean;
  bankDetailsDiffWarning: string | null;
  attachmentsMeta: Array<{ name: string; contentType: string; size: number; generated?: boolean }>;
  suggestedStatuses: string[];
};

const TYPE_ICONS: Record<OrderUpdateType, typeof Mail> = {
  payment: CreditCard,
  tracking: Truck,
  message: MessageSquare,
  request: HelpCircle,
};

async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

export function OrderUpdateComposerModal({
  isOpen,
  onClose,
  order,
  lastPaymentBaseline,
  onSent,
}: OrderUpdateComposerModalProps) {
  const addToast = useToastStore((s) => s.addToast);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(isOpen, dialogRef, onClose);

  const shortId = String(order?.id || '').slice(0, 8);
  const orderItems: any[] = Array.isArray(order?.items) ? order.items : [];
  const addr = order?.shipping_address || {};

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [updateId, setUpdateId] = useState(() => crypto.randomUUID());
  const [type, setType] = useState<OrderUpdateType>('tracking');
  const [subtype, setSubtype] = useState<string>('shipped');
  const [subject, setSubject] = useState(() => defaultSubjectForUpdate('tracking', shortId));
  const [note, setNote] = useState('');
  const [linkedStatus, setLinkedStatus] = useState<string>('');
  const [copyToAdmin, setCopyToAdmin] = useState(false);

  // Payment fields
  const [paymentMethod, setPaymentMethod] = useState('Bank Transfer');
  const [bankName, setBankName] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [iban, setIban] = useState('');
  const [swift, setSwift] = useState('');
  const [reference, setReference] = useState(`#${shortId}`);
  const [dueDate, setDueDate] = useState('');
  const [instructions, setInstructions] = useState('');
  const [proofOfPayment, setProofOfPayment] = useState('');
  const [paymentLink, setPaymentLink] = useState('');

  // Tracking fields
  const [carrierCode, setCarrierCode] = useState('postnl');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [trackingUrl, setTrackingUrl] = useState('');
  const [shippedDate, setShippedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [estimatedDelivery, setEstimatedDelivery] = useState('');
  const [includedIdx, setIncludedIdx] = useState<number[]>(() => orderItems.map((_, i) => i));
  const [pickupLocation, setPickupLocation] = useState('');
  const [pickupHours, setPickupHours] = useState('');
  const [delayReason, setDelayReason] = useState('');

  // Message fields
  const [headline, setHeadline] = useState('');
  const [body, setBody] = useState('');
  const [ctaLabel, setCtaLabel] = useState('');
  const [ctaUrl, setCtaUrl] = useState('');

  // Request fields
  const [requestCategory, setRequestCategory] = useState('Address confirmation');
  const [question, setQuestion] = useState('');
  const [deadline, setDeadline] = useState('');

  // Attachments
  const [attachInvoicePdf, setAttachInvoicePdf] = useState(false);
  const [attachReceiptPdf, setAttachReceiptPdf] = useState(false);
  const [uploads, setUploads] = useState<LocalUpload[]>([]);

  // Preview & confirm
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [previewMode, setPreviewMode] = useState<'desktop' | 'mobile' | 'text'>('desktop');
  const [revealRecipient, setRevealRecipient] = useState(false);
  const [confirmBankDetails, setConfirmBankDetails] = useState(false);
  const [overridePaidWarning, setOverridePaidWarning] = useState(false);
  const [overrideDuplicate, setOverrideDuplicate] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setUpdateId(crypto.randomUUID());
    setPreview(null);
    setErrorMsg('');
    setConfirmBankDetails(false);
    setOverridePaidWarning(false);
    setOverrideDuplicate(false);
    setRevealRecipient(false);
    setCopyToAdmin(false);
    setLinkedStatus('');
    setIncludedIdx(orderItems.map((_, i) => i));
    setReference(`#${shortId}`);
    if (lastPaymentBaseline) {
      setBankName((v) => v || String(lastPaymentBaseline.bankName || ''));
      setAccountName((v) => v || String(lastPaymentBaseline.accountName || ''));
      setAccountNumber((v) => v || String(lastPaymentBaseline.accountNumber || ''));
      setIban((v) => v || String(lastPaymentBaseline.iban || ''));
      setSwift((v) => v || String(lastPaymentBaseline.swift || ''));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, order?.id]);

  // Changing tracking number/carrier auto-builds tracking URL
  useEffect(() => {
    if (type !== 'tracking' || carrierCode === 'other') return;
    const auto = buildCarrierTrackingUrl(carrierCode, trackingNumber);
    if (auto) setTrackingUrl(auto);
  }, [carrierCode, trackingNumber, type]);

  if (!isOpen) return null;

  const suggestedStatuses = getSuggestedLinkedStatuses(type, subtype, order.status || 'pending');

  const pickType = (nextType: OrderUpdateType) => {
    setType(nextType);
    const firstSub = UPDATE_SUBTYPES[nextType][0].id;
    setSubtype(firstSub);
    setSubject(defaultSubjectForUpdate(nextType, shortId));
    setLinkedStatus('');
    setPreview(null);
    setErrorMsg('');
    setStep(2);
  };

  const buildStructuredFields = () => {
    if (type === 'payment') {
      return {
        paymentMethod,
        bankName,
        accountName,
        accountNumber,
        iban,
        swift,
        reference,
        dueDate,
        instructions,
        proofOfPayment,
        paymentLink,
      };
    }
    if (type === 'tracking') {
      return {
        carrierCode,
        trackingNumber,
        trackingUrl,
        shippedDate,
        estimatedDelivery,
        includedItemIndexes: includedIdx,
        pickupLocation,
        pickupHours,
        delayReason,
      };
    }
    if (type === 'message') {
      return { headline, body, ctaLabel, ctaUrl };
    }
    return { requestCategory, question, deadline };
  };

  const handleFileAdd = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    for (const file of files) {
      if (file.size > ORDER_UPDATE_RATE_LIMITS.maxFileBytes) {
        addToast(`"${file.name}" exceeds 5 MB limit.`, 'error');
        continue;
      }
      const b64 = await fileToBase64(file);
      setUploads((prev) => [
        ...prev,
        {
          filename: file.name,
          contentType: file.type || 'application/octet-stream',
          size: file.size,
          contentBase64: b64,
        },
      ]);
      setPreview(null);
    }
  };

  const handleGeneratePreview = async (subjectOverride?: string) => {
    setLoadingPreview(true);
    setErrorMsg('');
    setConfirmBankDetails(false);
    setOverridePaidWarning(false);
    setOverrideDuplicate(false);
    try {
      const res = await fetch(
        `/api/orders/${encodeURIComponent(order.id)}?scope=updates&action=preview`,
        {
          method: 'POST',
          headers: await authHeaders(),
          body: JSON.stringify({
            updateId,
            type,
            subtype,
            subject: (subjectOverride ?? subject).trim(),
            note: note.trim(),
            structuredFields: buildStructuredFields(),
            linkedStatusChange: linkedStatus || null,
            copyToAdmin,
            attachInvoicePdf,
            attachReceiptPdf,
            attachments: uploads,
          }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Preview failed (${res.status})`);
      }
      setPreview(json as PreviewResult);
      setSubject(json.subject);
      setStep(3);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not generate preview');
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleSendTest = async () => {
    if (!preview || sendingTest) return;
    setSendingTest(true);
    try {
      const res = await fetch(
        `/api/orders/${encodeURIComponent(order.id)}?scope=updates&action=test`,
        {
          method: 'POST',
          headers: await authHeaders(),
          body: JSON.stringify({ previewId: preview.previewId }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Test send failed');
      addToast(`Test email sent to ${json.sentTo}`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Test email failed', 'error');
    } finally {
      setSendingTest(false);
    }
  };

  const handleFinalSend = async () => {
    if (!preview || sending) return;
    setSending(true);
    setErrorMsg('');
    try {
      const res = await fetch(
        `/api/orders/${encodeURIComponent(order.id)}?scope=updates&action=send`,
        {
          method: 'POST',
          headers: await authHeaders(),
          body: JSON.stringify({
            previewId: preview.previewId,
            confirmBankDetails,
            overridePaidWarning,
            overrideDuplicate,
          }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Send failed (${res.status})`);
      }
      addToast(
        json.statusChangedTo
          ? `Update sent and order moved to ${json.statusChangedTo}`
          : 'Order update email sent to customer',
        'success',
      );
      onSent({ statusChangedTo: json.statusChangedTo || null });
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to send email');
    } finally {
      setSending(false);
    }
  };

  const needsBankConfirm = type === 'payment' && subtype !== 'payment_received';
  const canConfirmSend =
    Boolean(preview) &&
    !preview?.blockedReason &&
    (!needsBankConfirm || confirmBankDetails) &&
    (!preview?.requiresPaidOverride || overridePaidWarning) &&
    (!preview?.requiresDuplicateOverride || overrideDuplicate);

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-update-composer-title"
        className="bg-white rounded-[1.75rem] shadow-2xl border border-brand-100 max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-brand-100 bg-mist-50/70">
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-brand-600">
              Send update to customer · Order #{shortId}
            </p>
            <h2 id="order-update-composer-title" className="text-lg font-black text-navy-950">
              {step === 1
                ? '1. Choose update type'
                : step === 2
                  ? `2. Edit ${UPDATE_TYPE_LABELS[type].title.toLowerCase()}`
                  : '3. Preview & confirm send'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-brand-100 text-steel-600"
            aria-label="Close composer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto flex-1 p-5 sm:p-6 space-y-5">
          {errorMsg ? (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-bold text-red-800">
              {errorMsg}
            </div>
          ) : null}

          {/* Step 1: Choose type */}
          {step === 1 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {(['payment', 'tracking', 'message', 'request'] as OrderUpdateType[]).map((tKey) => {
                const Icon = TYPE_ICONS[tKey];
                const meta = UPDATE_TYPE_LABELS[tKey];
                return (
                  <button
                    key={tKey}
                    type="button"
                    onClick={() => pickType(tKey)}
                    className="text-left p-5 rounded-2xl border-2 border-brand-100 bg-white hover:border-brand-500 hover:bg-brand-50/40 transition-all space-y-2"
                  >
                    <div className="h-10 w-10 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center">
                      <Icon className="h-5 w-5" aria-hidden />
                    </div>
                    <h3 className="font-black text-navy-950 text-base">{meta.title}</h3>
                    <p className="text-xs text-steel-600 leading-relaxed">{meta.description}</p>
                  </button>
                );
              })}
            </div>
          ) : null}

          {/* Step 2: Fields */}
          {step === 2 ? (
            <div className="space-y-5">
              {/* Locked DB summary */}
              <div className="rounded-2xl border border-brand-100 bg-mist-50 px-4 py-3 text-xs flex flex-wrap justify-between gap-2">
                <span>
                  <strong>Recipient (locked):</strong> {addr.fullName || 'Customer'} &lt;{addr.email || '—'}&gt;
                </span>
                <span>
                  <strong>Total (locked):</strong> {formatCurrency(order.total_amount)} · Status:{' '}
                  <strong className="uppercase">{order.status}</strong>
                </span>
              </div>

              {/* Subtype pills */}
              <div className="flex flex-wrap gap-2">
                {UPDATE_SUBTYPES[type].map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => {
                      setSubtype(sub.id);
                      setLinkedStatus('');
                      setPreview(null);
                    }}
                    className={cn(
                      'px-3 py-1.5 rounded-full text-xs font-bold border transition-colors',
                      subtype === sub.id
                        ? 'bg-navy-950 text-white border-navy-950'
                        : 'bg-white text-steel-600 border-brand-100 hover:border-brand-300',
                    )}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>

              {/* Subject */}
              <div>
                <div className="flex justify-between text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1.5">
                  <label htmlFor="update-subject">Email subject</label>
                  <span>{subject.length}/180</span>
                </div>
                <input
                  id="update-subject"
                  maxLength={180}
                  value={subject}
                  onChange={(e) => {
                    setSubject(e.target.value);
                    setPreview(null);
                  }}
                  className="w-full p-3 rounded-xl border border-brand-100 bg-mist-50 text-sm font-semibold"
                />
              </div>

              {/* Type-specific fields */}
              {type === 'payment' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">Payment method</label>
                    <input value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm" />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">Reference</label>
                    <input value={reference} onChange={(e) => setReference(e.target.value)} className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm font-mono" />
                  </div>
                  {subtype !== 'payment_received' ? (
                    <>
                      <div>
                        <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">Bank name</label>
                        <input value={bankName} onChange={(e) => setBankName(e.target.value)} className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm" />
                      </div>
                      <div>
                        <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">Account name</label>
                        <input value={accountName} onChange={(e) => setAccountName(e.target.value)} className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm" />
                      </div>
                      <div>
                        <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">Account number</label>
                        <input value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm font-mono" />
                      </div>
                      <div>
                        <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">IBAN (checksum validated)</label>
                        <input value={iban} onChange={(e) => setIban(e.target.value)} placeholder="NL00 BANK 0000 0000 00" className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm font-mono" />
                      </div>
                      <div>
                        <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">SWIFT / BIC</label>
                        <input value={swift} onChange={(e) => setSwift(e.target.value)} className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm font-mono" />
                      </div>
                      <div>
                        <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">Due date</label>
                        <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm" />
                      </div>
                      {subtype === 'payment_link' ? (
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">Validated HTTPS payment link</label>
                          <input value={paymentLink} onChange={(e) => setPaymentLink(e.target.value)} placeholder="https://checkout.stripe.com/..." className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm font-mono" />
                        </div>
                      ) : null}
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">Instructions</label>
                        <textarea rows={2} value={instructions} onChange={(e) => setInstructions(e.target.value)} className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm" />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">How to send proof of payment</label>
                        <input value={proofOfPayment} onChange={(e) => setProofOfPayment(e.target.value)} placeholder="Reply to this email with your transfer receipt." className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm" />
                      </div>
                    </>
                  ) : null}
                </div>
              ) : null}

              {type === 'tracking' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">Carrier</label>
                      <select value={carrierCode} onChange={(e) => setCarrierCode(e.target.value)} className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm font-semibold">
                        {CONFIGURED_CARRIERS.map((c) => (
                          <option key={c.code} value={c.code}>{c.label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">Tracking number</label>
                      <input value={trackingNumber} onChange={(e) => setTrackingNumber(e.target.value)} placeholder="3SABCD123456789" className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm font-mono" />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">Tracking URL (auto-built, HTTPS)</label>
                      <input value={trackingUrl} onChange={(e) => setTrackingUrl(e.target.value)} placeholder="https://..." className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-xs font-mono" />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">Shipped date</label>
                      <input type="date" value={shippedDate} onChange={(e) => setShippedDate(e.target.value)} className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm" />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">Estimated delivery</label>
                      <input value={estimatedDelivery} onChange={(e) => setEstimatedDelivery(e.target.value)} placeholder="e.g. 28–30 Dec 2026" className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm" />
                    </div>
                    {subtype === 'pickup_ready' ? (
                      <>
                        <input placeholder="Pickup location" value={pickupLocation} onChange={(e) => setPickupLocation(e.target.value)} className="p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm" />
                        <input placeholder="Pickup hours" value={pickupHours} onChange={(e) => setPickupHours(e.target.value)} className="p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm" />
                      </>
                    ) : null}
                    {subtype === 'delivery_delay' ? (
                      <div className="sm:col-span-2">
                        <input placeholder="Delay reason" value={delayReason} onChange={(e) => setDelayReason(e.target.value)} className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm" />
                      </div>
                    ) : null}
                  </div>

                  {orderItems.length > 0 ? (
                    <div className="rounded-xl border border-brand-100 bg-mist-50/70 p-3 space-y-1.5">
                      <p className="text-[10px] font-black uppercase tracking-widest text-silver-400">
                        Items included in this shipment (uncheck for partial shipment)
                      </p>
                      {orderItems.map((it, idx) => (
                        <label key={idx} className="flex items-center gap-2 text-xs font-medium text-navy-950 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={includedIdx.includes(idx)}
                            onChange={(e) =>
                              setIncludedIdx((prev) =>
                                e.target.checked ? [...prev, idx] : prev.filter((x) => x !== idx),
                              )
                            }
                          />
                          <span>
                            {it.title || it.name || 'Item'}
                            {it.specification ? ` — ${it.specification}` : ''} × {it.quantity || 1}
                          </span>
                        </label>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {type === 'message' ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">Headline</label>
                    <input value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder={`An update on your order #${shortId}`} className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm" />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">
                      Body (plain text or safe HTML: &lt;strong&gt;, &lt;em&gt;, &lt;ul&gt;&lt;li&gt;, &lt;a href=&quot;https://...&quot;&gt;)
                    </label>
                    <textarea rows={5} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write your message to the customer…" className="w-full p-3 rounded-xl border border-brand-100 bg-mist-50 text-sm" />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input placeholder="Optional button label" value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} className="p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm" />
                    <input placeholder="Optional HTTPS button URL" value={ctaUrl} onChange={(e) => setCtaUrl(e.target.value)} className="p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm font-mono" />
                  </div>
                </div>
              ) : null}

              {type === 'request' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">What is needed</label>
                      <input value={requestCategory} onChange={(e) => setRequestCategory(e.target.value)} className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm" />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">Response deadline (optional)</label>
                      <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">Question for customer</label>
                    <textarea rows={4} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Please confirm your delivery phone number or preferred vial strength…" className="w-full p-3 rounded-xl border border-brand-100 bg-mist-50 text-sm" />
                  </div>
                </div>
              ) : null}

              {/* Personal note */}
              <div>
                <div className="flex justify-between text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1">
                  <label htmlFor="update-personal-note">Optional personal note (plain text)</label>
                  <span>{note.length}/{ORDER_UPDATE_RATE_LIMITS.maxNoteLength}</span>
                </div>
                <textarea
                  id="update-personal-note"
                  rows={2}
                  maxLength={ORDER_UPDATE_RATE_LIMITS.maxNoteLength}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-sm"
                />
              </div>

              {/* Attachments */}
              <div className="rounded-2xl border border-brand-100 bg-mist-50/70 p-4 space-y-3">
                <p className="text-[10px] font-black uppercase tracking-widest text-silver-400 flex items-center gap-1.5">
                  <Paperclip className="h-3.5 w-3.5" aria-hidden />
                  Attachments (PDF, PNG, JPG · max 5 MB each / 10 MB total)
                </p>
                <div className="flex flex-wrap gap-3 text-xs font-semibold">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={attachInvoicePdf} onChange={(e) => setAttachInvoicePdf(e.target.checked)} />
                    Attach invoice (PDF)
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={attachReceiptPdf} onChange={(e) => setAttachReceiptPdf(e.target.checked)} />
                    Attach receipt (PDF)
                  </label>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-brand-200 bg-white text-brand-700 cursor-pointer hover:bg-brand-50">
                    <Paperclip className="h-3.5 w-3.5" aria-hidden />
                    Upload file
                    <input type="file" accept=".pdf,.png,.jpg,.jpeg" multiple className="sr-only" onChange={handleFileAdd} />
                  </label>
                </div>
                {uploads.length > 0 ? (
                  <ul className="space-y-1 text-xs">
                    {uploads.map((u, i) => (
                      <li key={i} className="flex items-center justify-between bg-white px-3 py-1.5 rounded-lg border border-brand-100">
                        <span className="truncate">{u.filename} ({Math.round(u.size / 1024)} KB)</span>
                        <button type="button" onClick={() => setUploads((prev) => prev.filter((_, x) => x !== i))} className="text-red-500 p-1" aria-label="Remove attachment">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>

              {/* Optional status link + admin copy */}
              <div className="flex flex-wrap gap-4 text-xs font-semibold text-navy-950">
                {suggestedStatuses.map((st) => (
                  <label key={st} className="inline-flex items-center gap-2 cursor-pointer rounded-xl border border-brand-200 bg-brand-50/60 px-3 py-2">
                    <input
                      type="checkbox"
                      checked={linkedStatus === st}
                      onChange={(e) => setLinkedStatus(e.target.checked ? st : '')}
                    />
                    Also update status to <strong className="uppercase">{st}</strong> (no double email)
                  </label>
                ))}
                <label className="inline-flex items-center gap-2 cursor-pointer rounded-xl border border-brand-100 bg-mist-50 px-3 py-2">
                  <input type="checkbox" checked={copyToAdmin} onChange={(e) => setCopyToAdmin(e.target.checked)} />
                  Send me a copy ([Copy])
                </label>
              </div>
            </div>
          ) : null}

          {/* Step 3: Preview & confirm */}
          {step === 3 && preview ? (
            <div className="space-y-4">
              {preview.blockedReason ? (
                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs font-bold text-red-800 flex gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
                  <span>{preview.blockedReason}</span>
                </div>
              ) : null}
              {preview.bankDetailsDiffWarning ? (
                <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs font-bold text-amber-900 flex gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
                  <span>{preview.bankDetailsDiffWarning}</span>
                </div>
              ) : null}
              {preview.warnings.map((w, i) => (
                <div key={i} className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
                  {w}
                </div>
              ))}

              <div className="rounded-xl border border-brand-100 bg-mist-50 p-3.5 text-xs flex flex-wrap justify-between gap-2">
                <span>
                  <strong>To:</strong> {addr.fullName || 'Customer'}{' '}
                  <button
                    type="button"
                    onClick={() => setRevealRecipient((r) => !r)}
                    className="underline font-mono text-brand-700"
                  >
                    {revealRecipient ? preview.recipient : preview.maskedRecipient}
                  </button>
                </span>
                <span><strong>Subject:</strong> {preview.subject}</span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-1.5">
                  <button type="button" onClick={() => setPreviewMode('desktop')} className={cn('inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold', previewMode === 'desktop' ? 'bg-navy-950 text-white' : 'bg-mist-50 text-steel-600')}>
                    <Monitor className="h-3.5 w-3.5" /> Desktop
                  </button>
                  <button type="button" onClick={() => setPreviewMode('mobile')} className={cn('inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold', previewMode === 'mobile' ? 'bg-navy-950 text-white' : 'bg-mist-50 text-steel-600')}>
                    <Smartphone className="h-3.5 w-3.5" /> Mobile
                  </button>
                  <button type="button" onClick={() => setPreviewMode('text')} className={cn('inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold', previewMode === 'text' ? 'bg-navy-950 text-white' : 'bg-mist-50 text-steel-600')}>
                    Plain text
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleSendTest}
                  disabled={sendingTest}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-brand-200 text-xs font-bold text-navy-950 hover:bg-brand-50 disabled:opacity-50"
                >
                  {sendingTest ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
                  Send test to me
                </button>
              </div>

              <div className="rounded-2xl border border-brand-100 bg-mist-50 p-3 flex justify-center">
                {previewMode === 'text' ? (
                  <pre className="w-full whitespace-pre-wrap text-xs font-mono bg-white p-4 rounded-xl border border-brand-100 max-h-[380px] overflow-auto">
                    {preview.text}
                  </pre>
                ) : (
                  <iframe
                    title="Order update email preview"
                    sandbox=""
                    srcDoc={preview.html}
                    className={cn(
                      'min-h-[420px] rounded-xl border border-brand-100 bg-white transition-all',
                      previewMode === 'mobile' ? 'w-[360px]' : 'w-full',
                    )}
                  />
                )}
              </div>

              {/* Mandatory confirmations */}
              <div className="rounded-2xl border border-brand-200 bg-brand-50/40 p-4 space-y-2 text-xs font-semibold text-navy-950">
                <p>
                  Send this <strong>{UPDATE_TYPE_LABELS[type].title.toLowerCase()}</strong> email to{' '}
                  <strong>{addr.fullName || 'Customer'}</strong> &lt;{preview.recipient}&gt; for order{' '}
                  <strong>#{shortId}</strong>?
                  {linkedStatus ? ` Order status will also move to ${linkedStatus.toUpperCase()}.` : ''}
                </p>
                {needsBankConfirm ? (
                  <label className="flex items-center gap-2 cursor-pointer text-brand-900">
                    <input type="checkbox" checked={confirmBankDetails} onChange={(e) => setConfirmBankDetails(e.target.checked)} />
                    I have checked the account details are correct.
                  </label>
                ) : null}
                {preview.requiresPaidOverride ? (
                  <label className="flex items-center gap-2 cursor-pointer text-amber-900">
                    <input type="checkbox" checked={overridePaidWarning} onChange={(e) => setOverridePaidWarning(e.target.checked)} />
                    Override warning: send payment details on an already-paid order.
                  </label>
                ) : null}
                {preview.requiresDuplicateOverride ? (
                  <label className="flex items-center gap-2 cursor-pointer text-amber-900">
                    <input type="checkbox" checked={overrideDuplicate} onChange={(e) => setOverrideDuplicate(e.target.checked)} />
                    Confirm resend (same update type was sent within 10 minutes).
                  </label>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-brand-100 bg-mist-50/70 flex flex-wrap justify-between gap-2">
          <div>
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="px-4 py-2.5 rounded-xl border border-brand-200 bg-white text-xs font-bold text-steel-600 hover:bg-mist-50"
              >
                Back
              </button>
            ) : null}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-brand-200 bg-white text-xs font-bold text-steel-600 hover:bg-mist-50"
            >
              Cancel
            </button>
            {step === 2 ? (
              <button
                type="button"
                onClick={() => handleGeneratePreview()}
                disabled={loadingPreview}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-navy-950 text-white text-xs font-black uppercase tracking-wider hover:bg-black disabled:opacity-50"
              >
                {loadingPreview ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}
                Preview email
              </button>
            ) : null}
            {step === 3 ? (
              <button
                type="button"
                onClick={handleFinalSend}
                disabled={!canConfirmSend || sending}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-500 text-white text-xs font-black uppercase tracking-wider hover:bg-brand-600 disabled:opacity-50"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {sending ? 'Sending…' : 'Confirm & Send'}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
