import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  Mail,
  Paperclip,
  RefreshCw,
  Send,
  Truck,
  X,
} from 'lucide-react';
import { supabase } from '../../supabase';
import { useToastStore } from '../../store/useToastStore';
import { cn } from '../../lib/utils';

type CommEntry = {
  id: string;
  source: string;
  order_update_id: string | null;
  email_type: string;
  subject: string;
  recipient_masked: string;
  sent_by: string;
  status: string;
  last_error: string | null;
  created_at: string;
};

type ShipmentEntry = {
  id: string;
  carrier_label: string | null;
  tracking_number: string | null;
  tracking_url: string | null;
  shipped_date: string | null;
  estimated_delivery: string | null;
  created_at: string;
};

type ViewedEmail = {
  subject: string;
  recipient: string;
  status: string;
  rendered_html: string;
  rendered_text: string;
  created_at: string;
  attachments?: Array<{ name: string; size?: number }>;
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

function statusPillClass(status: string): string {
  const s = String(status || '').toLowerCase();
  if (s === 'delivered') return 'bg-emerald-100 text-emerald-700';
  if (s === 'sent') return 'bg-brand-100 text-brand-700';
  if (s === 'bounced' || s === 'failed' || s === 'complained') return 'bg-red-100 text-red-700';
  return 'bg-amber-100 text-amber-800';
}

export function OrderCommunicationsPanel({
  orderId,
  refreshKey,
  onOpenComposer,
  onLoadedMeta,
}: {
  orderId: string;
  refreshKey: number;
  onOpenComposer: () => void;
  onLoadedMeta?: (meta: {
    lastPaymentBaseline: Record<string, any> | null;
    recipientBounced: boolean;
    bounceReason: string | null;
  }) => void;
}) {
  const addToast = useToastStore((s) => s.addToast);
  const [communications, setCommunications] = useState<CommEntry[]>([]);
  const [shipments, setShipments] = useState<ShipmentEntry[]>([]);
  const [bounced, setBounced] = useState(false);
  const [bounceReason, setBounceReason] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [viewed, setViewed] = useState<ViewedEmail | null>(null);
  const [viewMode, setViewMode] = useState<'html' | 'text'>('html');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}?scope=updates&action=list`, {
        headers: await authHeaders(),
      });
      if (!res.ok) return;
      const json = await res.json();
      setCommunications(Array.isArray(json.communications) ? json.communications : []);
      setShipments(Array.isArray(json.shipments) ? json.shipments : []);
      setBounced(Boolean(json.recipientBounced));
      setBounceReason(json.bounceReason || null);
      onLoadedMeta?.({
        lastPaymentBaseline: json.lastPaymentBaseline || null,
        recipientBounced: Boolean(json.recipientBounced),
        bounceReason: json.bounceReason || null,
      });
    } catch (err) {
      console.error('OrderCommunicationsPanel load error:', err);
    } finally {
      setLoading(false);
    }
  }, [orderId, onLoadedMeta]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const handleViewEmail = async (updateId: string) => {
    try {
      const res = await fetch(
        `/api/orders/${encodeURIComponent(orderId)}?scope=updates&action=view&updateId=${encodeURIComponent(updateId)}`,
        { headers: await authHeaders() },
      );
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Could not load email');
      setViewed(json.update);
      setViewMode('html');
    } catch (err: any) {
      addToast(err?.message || 'Unable to load email content', 'error');
    }
  };

  const handleRetry = async (updateId: string) => {
    setRetryingId(updateId);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}?scope=updates&action=retry`, {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ updateId }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Retry failed');
      addToast('Email retry sent successfully', 'success');
      await load();
    } catch (err: any) {
      addToast(err?.message || 'Retry failed', 'error');
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <div className="space-y-4 border-t border-brand-100 pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Mail className="h-4 w-4 text-brand-600" aria-hidden />
          <p className="text-[10px] font-black uppercase tracking-widest text-silver-400">
            Customer communications ({communications.length})
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenComposer}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand-500 text-white text-[10px] font-black uppercase tracking-wider hover:bg-brand-600 transition-colors"
        >
          <Send className="h-3.5 w-3.5" aria-hidden />
          Send update
        </button>
      </div>

      {bounced ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800 flex items-start gap-2"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
          <span>
            This customer&apos;s email is flagged as bounced{bounceReason ? ` (${bounceReason})` : ''}. Contact them by phone or WhatsApp instead.
          </span>
        </div>
      ) : null}

      {shipments.length > 0 ? (
        <div className="rounded-xl border border-brand-100 bg-brand-50/40 p-3 space-y-1.5">
          <p className="text-[10px] font-black uppercase tracking-widest text-brand-700 flex items-center gap-1.5">
            <Truck className="h-3.5 w-3.5" aria-hidden />
            Recorded shipments ({shipments.length})
          </p>
          {shipments.map((sh) => (
            <div key={sh.id} className="text-xs text-navy-950 flex flex-wrap items-center gap-x-3 gap-y-0.5">
              <span className="font-bold">{sh.carrier_label || 'Carrier'}</span>
              {sh.tracking_number ? <span className="font-mono">{sh.tracking_number}</span> : null}
              {sh.tracking_url ? (
                <a
                  href={sh.tracking_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-brand-700 underline font-semibold"
                >
                  Track
                </a>
              ) : null}
              {sh.estimated_delivery ? (
                <span className="text-steel-600">ETA: {sh.estimated_delivery}</span>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {loading ? (
        <p className="text-xs text-steel-600">Loading communications timeline…</p>
      ) : communications.length === 0 ? (
        <p className="text-xs text-silver-400">No emails logged for this order yet.</p>
      ) : (
        <ul className="space-y-2">
          {communications.map((entry) => (
            <li
              key={entry.id}
              className="rounded-xl border border-brand-100 bg-mist-50/70 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={cn(
                      'px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider',
                      statusPillClass(entry.status),
                    )}
                  >
                    {entry.status}
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-steel-600">
                    {entry.source === 'automatic' ? 'Automatic' : entry.source === 'test' ? 'Test' : entry.source === 'copy' ? 'Admin copy' : 'Manual'} · {entry.email_type.replace(/[:_]/g, ' ')}
                  </span>
                </div>
                <p className="text-xs font-bold text-navy-950 truncate">{entry.subject}</p>
                <p className="text-[10px] text-silver-400">
                  To {entry.recipient_masked} · by {entry.sent_by} ·{' '}
                  {new Date(entry.created_at).toLocaleString()}
                </p>
                {entry.last_error ? (
                  <p className="text-[10px] font-semibold text-red-700">{entry.last_error}</p>
                ) : null}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {entry.order_update_id ? (
                  <button
                    type="button"
                    onClick={() => handleViewEmail(entry.order_update_id!)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-brand-200 bg-white text-[10px] font-bold text-navy-950 hover:bg-brand-50"
                  >
                    <Eye className="h-3 w-3" aria-hidden />
                    View
                  </button>
                ) : null}
                {entry.order_update_id && entry.status === 'failed' ? (
                  <button
                    type="button"
                    onClick={() => handleRetry(entry.order_update_id!)}
                    disabled={retryingId === entry.order_update_id}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-[10px] font-bold hover:bg-red-700 disabled:opacity-50"
                  >
                    <RefreshCw className={cn('h-3 w-3', retryingId === entry.order_update_id && 'animate-spin')} aria-hidden />
                    Retry
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      {viewed ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Sent email viewer"
            className="bg-white rounded-3xl shadow-2xl border border-brand-100 max-w-3xl w-full max-h-[88vh] flex flex-col overflow-hidden"
          >
            <div className="flex items-start justify-between gap-4 p-5 border-b border-brand-100">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-widest text-silver-400">
                  Sent email snapshot · {viewed.status}
                </p>
                <h3 className="text-base font-black text-navy-950 truncate">{viewed.subject}</h3>
                <p className="text-xs text-steel-600">
                  To {viewed.recipient} · {new Date(viewed.created_at).toLocaleString()}
                </p>
                {Array.isArray(viewed.attachments) && viewed.attachments.length > 0 ? (
                  <p className="text-[11px] text-brand-700 font-semibold mt-1 inline-flex items-center gap-1">
                    <Paperclip className="h-3 w-3" aria-hidden />
                    {viewed.attachments.map((a) => a.name).join(', ')}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setViewed(null)}
                className="p-2 rounded-xl hover:bg-brand-50 text-steel-600"
                aria-label="Close email viewer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="px-5 pt-3 flex gap-2 border-b border-brand-50 pb-2">
              <button
                type="button"
                onClick={() => setViewMode('html')}
                className={cn(
                  'px-3 py-1 rounded-lg text-xs font-bold',
                  viewMode === 'html' ? 'bg-navy-950 text-white' : 'bg-mist-50 text-steel-600',
                )}
              >
                HTML View
              </button>
              <button
                type="button"
                onClick={() => setViewMode('text')}
                className={cn(
                  'px-3 py-1 rounded-lg text-xs font-bold',
                  viewMode === 'text' ? 'bg-navy-950 text-white' : 'bg-mist-50 text-steel-600',
                )}
              >
                Plain Text
              </button>
            </div>
            <div className="flex-1 overflow-auto p-4 bg-mist-50">
              {viewMode === 'html' ? (
                <iframe
                  title="Sent email preview"
                  sandbox=""
                  srcDoc={viewed.rendered_html}
                  className="w-full min-h-[460px] rounded-xl border border-brand-100 bg-white"
                />
              ) : (
                <pre className="whitespace-pre-wrap text-xs font-mono bg-white p-4 rounded-xl border border-brand-100 text-navy-950">
                  {viewed.rendered_text}
                </pre>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
