import { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Layers, Mail, Plus, Save, Search, Trash2 } from 'lucide-react';
import { supabase } from '../../supabase';
import { useWholesaleStore } from '../../store/useWholesaleStore';
import { useToastStore } from '../../store/useToastStore';
import {
  DEFAULT_WHOLESALE_CONFIG,
  sanitizeWholesaleConfig,
  type TierCountingMode,
  type WholesaleConfig,
  type WholesaleInvoiceSettings,
  type WholesaleTierRule,
} from '../../../shared/wholesalePricing';
import { Button } from '../../design-system';

type WholesaleInquiry = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  product_interest: string;
  estimated_quantity: number;
  message: string;
  locale: string | null;
  status: 'new' | 'contacted' | 'quoted' | 'archived';
  created_at: string;
};

type CategoryRow = { name: string; slug: string };
type ProductRow = { id: string; title: string; slug?: string | null };

type SavedInvoiceRow = {
  id: string;
  invoice_number: string;
  status: 'generated' | 'emailed' | 'converted' | 'expired';
  currency: string;
  totals: { totalUnits?: number; grandTotal?: number; wholesaleSavings?: number };
  buyer: { name?: string; company?: string; email?: string };
  email_sent_to: string | null;
  copy_sent_to_store: boolean;
  expires_at: string;
  created_at: string;
};

async function getBearerHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export function WholesaleAdminTab({ products }: { products: ProductRow[] }) {
  const { config, setConfig } = useWholesaleStore();
  const addToast = useToastStore((s) => s.addToast);

  const [draft, setDraft] = useState<WholesaleConfig>(() => sanitizeWholesaleConfig(config));
  const [saving, setSaving] = useState(false);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [inquiries, setInquiries] = useState<WholesaleInquiry[]>([]);
  const [loadingInquiries, setLoadingInquiries] = useState(true);
  const [invoices, setInvoices] = useState<SavedInvoiceRow[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(true);
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState('all');

  // Quick override builders
  const [overrideCatSlug, setOverrideCatSlug] = useState('');
  const [overrideCatOptOut, setOverrideCatOptOut] = useState(false);
  const [overrideCatMaxPct, setOverrideCatMaxPct] = useState('20');

  const [overrideProdId, setOverrideProdId] = useState('');
  const [overrideProdOptOut, setOverrideProdOptOut] = useState(false);
  const [overrideProdMaxPct, setOverrideProdMaxPct] = useState('20');

  useEffect(() => {
    setDraft(sanitizeWholesaleConfig(config));
  }, [config]);

  useEffect(() => {
    void (async () => {
      try {
        const [catRes, headers] = await Promise.all([
          supabase.from('categories').select('name, slug').order('name'),
          getBearerHeaders(),
        ]);
        if (catRes.data) setCategories(catRes.data as CategoryRow[]);

        const [inqRes, invRes] = await Promise.all([
          fetch('/api/wholesale/inquiries', { headers }),
          fetch('/api/wholesale/invoices?action=list', { headers }),
        ]);
        if (inqRes.ok) {
          const json = (await inqRes.json()) as { inquiries?: WholesaleInquiry[] };
          setInquiries(json.inquiries ?? []);
        }
        if (invRes.ok) {
          const json = (await invRes.json()) as { invoices?: SavedInvoiceRow[] };
          setInvoices(json.invoices ?? []);
        }
      } catch (err) {
        console.error('WholesaleAdminTab init error:', err);
      } finally {
        setLoadingInquiries(false);
        setLoadingInvoices(false);
      }
    })();
  }, []);

  const updateTier = (index: number, patch: Partial<WholesaleTierRule>) => {
    setDraft((prev) => ({
      ...prev,
      defaultTiers: prev.defaultTiers.map((t, idx) => (idx === index ? { ...t, ...patch } : t)),
    }));
  };

  const addTier = () => {
    const last = draft.defaultTiers[draft.defaultTiers.length - 1];
    const nextMin = last ? last.minQty + 50 : 100;
    const nextPct = last ? Math.min(50, last.discountPercent + 5) : 15;
    setDraft((prev) => ({
      ...prev,
      defaultTiers: [
        ...prev.defaultTiers,
        {
          id: `bulk-${prev.defaultTiers.length}`,
          label: `Bulk ${prev.defaultTiers.length}`,
          minQty: nextMin,
          maxQty: null,
          discountPercent: nextPct,
        },
      ],
    }));
  };

  const removeTier = (index: number) => {
    if (draft.defaultTiers.length <= 2) return;
    setDraft((prev) => ({
      ...prev,
      defaultTiers: prev.defaultTiers.filter((_, idx) => idx !== index),
    }));
  };

  const addCategoryRule = () => {
    if (!overrideCatSlug) return;
    const pct = Math.max(0, Math.min(80, Number(overrideCatMaxPct) || 0));
    setDraft((prev) => ({
      ...prev,
      categoryRules: {
        ...prev.categoryRules,
        [overrideCatSlug]: overrideCatOptOut
          ? { optOut: true }
          : {
              optOut: false,
              tiers: [
                { id: 'retail', label: 'Retail', minQty: 1, maxQty: prev.globalMoq - 1, discountPercent: 0 },
                { id: 'cat-bulk', label: 'Category Bulk', minQty: prev.globalMoq, maxQty: null, discountPercent: pct },
              ],
            },
      },
    }));
    setOverrideCatSlug('');
  };

  const addProductOverride = () => {
    if (!overrideProdId) return;
    const pct = Math.max(0, Math.min(80, Number(overrideProdMaxPct) || 0));
    setDraft((prev) => ({
      ...prev,
      productOverrides: {
        ...prev.productOverrides,
        [overrideProdId]: overrideProdOptOut
          ? { optOut: true }
          : {
              optOut: false,
              tiers: [
                { id: 'retail', label: 'Retail', minQty: 1, maxQty: prev.globalMoq - 1, discountPercent: 0 },
                { id: 'prod-bulk', label: 'Custom Bulk', minQty: prev.globalMoq, maxQty: null, discountPercent: pct },
              ],
            },
      },
    }));
    setOverrideProdId('');
  };

  const handleSaveSettings = async () => {
    setSaving(true);
    try {
      const sanitized = sanitizeWholesaleConfig(draft);
      const res = await fetch('/api/wholesale/settings', {
        method: 'PUT',
        headers: await getBearerHeaders(),
        body: JSON.stringify({ config: sanitized }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed (${res.status})`);
      }
      setConfig(json.config);
      setDraft(json.config);
      addToast('Wholesale settings saved', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to save wholesale settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleInquiryStatus = async (
    id: string,
    status: 'new' | 'contacted' | 'quoted' | 'archived',
  ) => {
    try {
      const res = await fetch('/api/wholesale/inquiries', {
        method: 'PATCH',
        headers: await getBearerHeaders(),
        body: JSON.stringify({ id, status }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Update failed');
      setInquiries((prev) => prev.map((row) => (row.id === id ? { ...row, status } : row)));
      addToast('Inquiry status updated', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to update inquiry', 'error');
    }
  };

  const updateInvoiceSetting = <K extends keyof WholesaleInvoiceSettings>(
    key: K,
    value: WholesaleInvoiceSettings[K],
  ) => {
    setDraft((prev) => ({
      ...prev,
      invoice: { ...prev.invoice, [key]: value },
    }));
  };

  const handleInvoiceStatus = async (
    id: string,
    status: 'generated' | 'emailed' | 'converted' | 'expired',
  ) => {
    try {
      const res = await fetch('/api/wholesale/invoices', {
        method: 'PATCH',
        headers: await getBearerHeaders(),
        body: JSON.stringify({ id, status }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Update failed');
      setInvoices((prev) => prev.map((row) => (row.id === id ? { ...row, status } : row)));
      addToast('Invoice status updated', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to update invoice status', 'error');
    }
  };

  const handleAdminDownloadInvoice = async (inv: SavedInvoiceRow) => {
    try {
      const headers = await getBearerHeaders();
      delete headers['Content-Type'];
      const res = await fetch(
        `/api/wholesale/invoices?action=download&id=${encodeURIComponent(inv.id)}`,
        { headers },
      );
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Invoice-${inv.invoice_number}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err: any) {
      addToast(err?.message || 'Unable to download invoice PDF', 'error');
    }
  };

  const handleAdminExportInvoicesCsv = async () => {
    try {
      const headers = await getBearerHeaders();
      delete headers['Content-Type'];
      const res = await fetch('/api/wholesale/invoices?action=export-csv', { headers });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'wholesale-invoices.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err: any) {
      addToast(err?.message || 'Unable to export CSV', 'error');
    }
  };

  const filteredInvoices = invoices.filter((inv) => {
    if (invoiceStatusFilter !== 'all' && inv.status !== invoiceStatusFilter) return false;
    const q = invoiceSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      inv.invoice_number.toLowerCase().includes(q) ||
      String(inv.buyer?.name || '').toLowerCase().includes(q) ||
      String(inv.buyer?.company || '').toLowerCase().includes(q) ||
      String(inv.email_sent_to || inv.buyer?.email || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-8">
      {/* Settings Card */}
      <div className="bg-white rounded-[2rem] border border-brand-100 p-6 sm:p-8 shadow-sm space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-brand-100 pb-6">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-2xl bg-brand-50 text-brand-600 flex items-center justify-center">
              <Layers className="h-5 w-5" aria-hidden />
            </div>
            <div>
              <h2 className="text-xl font-black text-navy-950">Wholesale &amp; Bulk Settings</h2>
              <p className="text-xs text-steel-600">
                Configure public quantity tiers, MOQ, stacking rules, and inquiry routing.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDraft({ ...DEFAULT_WHOLESALE_CONFIG })}
            >
              Reset defaults
            </Button>
            <Button type="button" size="md" onClick={handleSaveSettings} disabled={saving} className="gap-2">
              <Save className="h-4 w-4" />
              {saving ? 'Saving…' : 'Save Wholesale Settings'}
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div>
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-2">
              Global Bulk MOQ (Units)
            </label>
            <input
              type="number"
              min={2}
              value={draft.globalMoq}
              onChange={(e) => setDraft((d) => ({ ...d, globalMoq: Math.max(2, Number(e.target.value) || 10) }))}
              className="w-full p-3 rounded-xl bg-mist-50 border border-brand-100 text-sm font-bold"
            />
          </div>
          <div>
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-2">
              Inquiry Notification Email
            </label>
            <input
              type="email"
              value={draft.inquiryNotificationEmail}
              onChange={(e) => setDraft((d) => ({ ...d, inquiryNotificationEmail: e.target.value }))}
              className="w-full p-3 rounded-xl bg-mist-50 border border-brand-100 text-sm"
            />
          </div>
          <div>
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-2">
              WhatsApp Number (International)
            </label>
            <input
              type="text"
              value={draft.whatsappNumber}
              onChange={(e) => setDraft((d) => ({ ...d, whatsappNumber: e.target.value }))}
              className="w-full p-3 rounded-xl bg-mist-50 border border-brand-100 text-sm font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div>
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-2">
              Tier Counting Mode (Mix &amp; Match)
            </label>
            <select
              value={draft.tierCountingMode}
              onChange={(e) =>
                setDraft((d) => ({ ...d, tierCountingMode: e.target.value as TierCountingMode }))
              }
              className="w-full p-3 rounded-xl bg-mist-50 border border-brand-100 text-sm font-bold"
            >
              <option value="wholeCart">Whole Cart (eligible items combine)</option>
              <option value="perCategory">Per Category (same category combines)</option>
              <option value="perProduct">Per Product (with variant option)</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-2">
              Bulk Free EU/UK Shipping (Min Units)
            </label>
            <input
              type="number"
              min={0}
              value={draft.bulkFreeShippingMinUnits}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  bulkFreeShippingMinUnits: Math.max(0, Number(e.target.value) || 0),
                }))
              }
              className="w-full p-3 rounded-xl bg-mist-50 border border-brand-100 text-sm font-bold"
            />
          </div>
          <div>
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-2">
              Net Margin Floor (%)
            </label>
            <input
              type="number"
              min={0}
              max={80}
              value={draft.marginFloorPercent}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  marginFloorPercent: Math.max(0, Math.min(80, Number(e.target.value) || 0)),
                }))
              }
              className="w-full p-3 rounded-xl bg-mist-50 border border-brand-100 text-sm font-bold"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { key: 'enabled', label: 'Wholesale Pricing Enabled' },
            { key: 'stackWithSale', label: 'Stack Tiers with Sale Price' },
            { key: 'stackPromoWithBulk', label: 'Stack Promo Codes with Bulk' },
            { key: 'countAcrossVariants', label: 'Count Quantity Across Variants' },
          ].map(({ key, label }) => (
            <label
              key={key}
              className="flex items-center gap-3 p-3.5 rounded-xl bg-mist-50 border border-brand-100 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={Boolean((draft as any)[key])}
                onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.checked }))}
                className="h-4 w-4 rounded border-brand-300 text-brand-600"
              />
              <span className="text-xs font-bold text-navy-950">{label}</span>
            </label>
          ))}
        </div>

        {/* Default Tiers */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black uppercase tracking-wider text-navy-950">Default Quantity Tiers</h3>
            <Button type="button" variant="outline" size="sm" onClick={addTier} className="gap-1">
              <Plus className="h-3.5 w-3.5" /> Add Tier
            </Button>
          </div>
          <div className="space-y-2">
            {draft.defaultTiers.map((tier, idx) => (
              <div key={tier.id + idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-mist-50 p-3 rounded-xl border border-brand-100">
                <input
                  value={tier.label}
                  onChange={(e) => updateTier(idx, { label: e.target.value })}
                  placeholder="Label"
                  className="sm:col-span-4 p-2 rounded-lg border border-brand-100 bg-white text-sm font-semibold"
                />
                <input
                  type="number"
                  min={1}
                  value={tier.minQty}
                  onChange={(e) => updateTier(idx, { minQty: Math.max(1, Number(e.target.value) || 1) })}
                  aria-label="Min quantity"
                  className="sm:col-span-3 p-2 rounded-lg border border-brand-100 bg-white text-sm font-mono"
                />
                <input
                  type="number"
                  min={0}
                  max={95}
                  step="0.5"
                  value={tier.discountPercent}
                  onChange={(e) => updateTier(idx, { discountPercent: Math.max(0, Number(e.target.value) || 0) })}
                  aria-label="Discount percent"
                  className="sm:col-span-3 p-2 rounded-lg border border-brand-100 bg-white text-sm font-mono"
                />
                <div className="sm:col-span-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => removeTier(idx)}
                    disabled={draft.defaultTiers.length <= 2}
                    className="p-2 text-red-500 hover:bg-red-50 rounded-lg disabled:opacity-30"
                    aria-label="Remove tier"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Category & Product Overrides */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-4 border-t border-brand-100">
          <div className="space-y-3">
            <h3 className="text-sm font-black uppercase tracking-wider text-navy-950">Category Rules</h3>
            <div className="flex flex-wrap gap-2">
              <select
                value={overrideCatSlug}
                onChange={(e) => setOverrideCatSlug(e.target.value)}
                className="flex-1 min-w-[160px] p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-xs font-semibold"
              >
                <option value="">Select category…</option>
                {categories.map((c) => (
                  <option key={c.slug} value={c.slug}>{c.name}</option>
                ))}
              </select>
              <label className="flex items-center gap-1.5 text-xs font-semibold px-2">
                <input
                  type="checkbox"
                  checked={overrideCatOptOut}
                  onChange={(e) => setOverrideCatOptOut(e.target.checked)}
                />
                Opt out
              </label>
              {!overrideCatOptOut && (
                <input
                  type="number"
                  min={0}
                  max={80}
                  value={overrideCatMaxPct}
                  onChange={(e) => setOverrideCatMaxPct(e.target.value)}
                  className="w-20 p-2 rounded-xl border border-brand-100 bg-mist-50 text-xs font-mono"
                  aria-label="Category bulk discount percent"
                />
              )}
              <Button type="button" size="sm" onClick={addCategoryRule}>Add</Button>
            </div>
            {Object.entries(draft.categoryRules).map(([slug, rule]) => (
              <div key={slug} className="flex items-center justify-between bg-mist-50 px-3 py-2 rounded-xl text-xs">
                <span>
                  <strong>{slug}</strong>: {rule.optOut ? 'Opted out' : `${rule.tiers?.[1]?.discountPercent ?? 0}% at ${rule.tiers?.[1]?.minQty ?? draft.globalMoq}+`}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setDraft((d) => {
                      const copy = { ...d.categoryRules };
                      delete copy[slug];
                      return { ...d, categoryRules: copy };
                    })
                  }
                  className="text-red-500 font-bold"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-black uppercase tracking-wider text-navy-950">Product Overrides</h3>
            <div className="flex flex-wrap gap-2">
              <select
                value={overrideProdId}
                onChange={(e) => setOverrideProdId(e.target.value)}
                className="flex-1 min-w-[160px] p-2.5 rounded-xl border border-brand-100 bg-mist-50 text-xs font-semibold"
              >
                <option value="">Select product…</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </select>
              <label className="flex items-center gap-1.5 text-xs font-semibold px-2">
                <input
                  type="checkbox"
                  checked={overrideProdOptOut}
                  onChange={(e) => setOverrideProdOptOut(e.target.checked)}
                />
                Opt out
              </label>
              {!overrideProdOptOut && (
                <input
                  type="number"
                  min={0}
                  max={80}
                  value={overrideProdMaxPct}
                  onChange={(e) => setOverrideProdMaxPct(e.target.value)}
                  className="w-20 p-2 rounded-xl border border-brand-100 bg-mist-50 text-xs font-mono"
                  aria-label="Product bulk discount percent"
                />
              )}
              <Button type="button" size="sm" onClick={addProductOverride}>Add</Button>
            </div>
            {Object.entries(draft.productOverrides).map(([pid, rule]) => {
              const title = products.find((p) => p.id === pid)?.title || pid;
              const updateInvoiceSetting = <K extends keyof WholesaleInvoiceSettings>(
    key: K,
    value: WholesaleInvoiceSettings[K],
  ) => {
    setDraft((prev) => ({
      ...prev,
      invoice: { ...prev.invoice, [key]: value },
    }));
  };

  const handleInvoiceStatus = async (
    id: string,
    status: 'generated' | 'emailed' | 'converted' | 'expired',
  ) => {
    try {
      const res = await fetch('/api/wholesale/invoices', {
        method: 'PATCH',
        headers: await getBearerHeaders(),
        body: JSON.stringify({ id, status }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Update failed');
      setInvoices((prev) => prev.map((row) => (row.id === id ? { ...row, status } : row)));
      addToast('Invoice status updated', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to update invoice status', 'error');
    }
  };

  const handleAdminDownloadInvoice = async (inv: SavedInvoiceRow) => {
    try {
      const headers = await getBearerHeaders();
      delete headers['Content-Type'];
      const res = await fetch(
        `/api/wholesale/invoices?action=download&id=${encodeURIComponent(inv.id)}`,
        { headers },
      );
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Invoice-${inv.invoice_number}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err: any) {
      addToast(err?.message || 'Unable to download invoice PDF', 'error');
    }
  };

  const handleAdminExportInvoicesCsv = async () => {
    try {
      const headers = await getBearerHeaders();
      delete headers['Content-Type'];
      const res = await fetch('/api/wholesale/invoices?action=export-csv', { headers });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'wholesale-invoices.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err: any) {
      addToast(err?.message || 'Unable to export CSV', 'error');
    }
  };

  const filteredInvoices = invoices.filter((inv) => {
    if (invoiceStatusFilter !== 'all' && inv.status !== invoiceStatusFilter) return false;
    const q = invoiceSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      inv.invoice_number.toLowerCase().includes(q) ||
      String(inv.buyer?.name || '').toLowerCase().includes(q) ||
      String(inv.buyer?.company || '').toLowerCase().includes(q) ||
      String(inv.email_sent_to || inv.buyer?.email || '').toLowerCase().includes(q)
    );
  });

  return (
                <div key={pid} className="flex items-center justify-between bg-mist-50 px-3 py-2 rounded-xl text-xs">
                  <span className="truncate pr-2">
                    <strong>{title}</strong>: {rule.optOut ? 'Opted out' : `${rule.tiers?.[1]?.discountPercent ?? 0}% at ${rule.tiers?.[1]?.minQty ?? draft.globalMoq}+`}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((d) => {
                        const copy = { ...d.productOverrides };
                        delete copy[pid];
                        return { ...d, productOverrides: copy };
                      })
                    }
                    className="text-red-500 font-bold shrink-0"
                  >
                    Remove
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Proforma Invoice Settings Card */}
      <div className="bg-white rounded-[2rem] border border-brand-100 p-6 sm:p-8 shadow-sm space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-brand-100 pb-5">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-2xl bg-brand-50 text-brand-600 flex items-center justify-center">
              <FileText className="h-5 w-5" aria-hidden />
            </div>
            <div>
              <h2 className="text-xl font-black text-navy-950">Proforma Invoice Settings</h2>
              <p className="text-xs text-steel-600">
                Seller details, PDF layout, numbering, rate limits, and email lead defaults. Leave tax ID or bank instructions blank to omit them.
              </p>
            </div>
          </div>
          <Button type="button" size="sm" onClick={handleSaveSettings} disabled={saving} className="gap-2">
            <Save className="h-4 w-4" />
            {saving ? 'Saving…' : 'Save Settings'}
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { key: 'enabled', label: 'Enable Proforma Invoices' },
            { key: 'showImages', label: 'Show Product Images' },
            { key: 'showSku', label: 'Show SKUs / Slugs' },
            { key: 'allowSpreadsheetExport', label: 'Allow Excel/CSV Export' },
            { key: 'showDescription', label: 'Show Short Descriptions' },
            { key: 'copyStoreDefault', label: 'Default "Copy to Store" ON' },
          ].map(({ key, label }) => (
            <label
              key={key}
              className="flex items-center gap-2.5 p-3 rounded-xl bg-mist-50 border border-brand-100 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={Boolean((draft.invoice as any)?.[key])}
                onChange={(e) =>
                  updateInvoiceSetting(key as keyof WholesaleInvoiceSettings, e.target.checked as any)
                }
                className="h-4 w-4 rounded border-brand-300 text-brand-600"
              />
              <span className="text-xs font-bold text-navy-950">{label}</span>
            </label>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1.5">Legal Name</label>
            <input
              value={draft.invoice.legalName}
              onChange={(e) => updateInvoiceSetting('legalName', e.target.value)}
              className="w-full p-2.5 rounded-xl bg-mist-50 border border-brand-100 text-sm"
            />
          </div>
          <div>
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1.5">Trading Name</label>
            <input
              value={draft.invoice.tradingName}
              onChange={(e) => updateInvoiceSetting('tradingName', e.target.value)}
              className="w-full p-2.5 rounded-xl bg-mist-50 border border-brand-100 text-sm"
            />
          </div>
          <div>
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1.5">Seller VAT / Tax ID (optional)</label>
            <input
              value={draft.invoice.taxId}
              onChange={(e) => updateInvoiceSetting('taxId', e.target.value)}
              placeholder="Leave blank if omitted"
              className="w-full p-2.5 rounded-xl bg-mist-50 border border-brand-100 text-sm font-mono"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1.5">Business Address</label>
            <input
              value={draft.invoice.address}
              onChange={(e) => updateInvoiceSetting('address', e.target.value)}
              className="w-full p-2.5 rounded-xl bg-mist-50 border border-brand-100 text-sm"
            />
          </div>
          <div>
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1.5">Phone (optional)</label>
            <input
              value={draft.invoice.phone}
              onChange={(e) => updateInvoiceSetting('phone', e.target.value)}
              placeholder="Leave blank to omit"
              className="w-full p-2.5 rounded-xl bg-mist-50 border border-brand-100 text-sm"
            />
          </div>
          <div>
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1.5">Invoice Prefix</label>
            <input
              value={draft.invoice.numberPrefix}
              onChange={(e) => updateInvoiceSetting('numberPrefix', e.target.value)}
              className="w-full p-2.5 rounded-xl bg-mist-50 border border-brand-100 text-sm font-mono uppercase"
            />
          </div>
          <div>
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1.5">Starting Number</label>
            <input
              type="number"
              min={1}
              value={draft.invoice.startingNumber}
              onChange={(e) => updateInvoiceSetting('startingNumber', Math.max(1, Number(e.target.value) || 1001))}
              className="w-full p-2.5 rounded-xl bg-mist-50 border border-brand-100 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1.5">Paper Size</label>
            <select
              value={draft.invoice.paperSize}
              onChange={(e) => updateInvoiceSetting('paperSize', e.target.value === 'LETTER' ? 'LETTER' : 'A4')}
              className="w-full p-2.5 rounded-xl bg-mist-50 border border-brand-100 text-sm font-bold"
            >
              <option value="A4">A4 (EU / UK / Intl)</option>
              <option value="LETTER">Letter (US / CA)</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1.5">Validity (Days)</label>
            <input
              type="number"
              min={1}
              max={90}
              value={draft.invoice.validityDays}
              onChange={(e) => updateInvoiceSetting('validityDays', Math.max(1, Math.min(90, Number(e.target.value) || 7)))}
              className="w-full p-2.5 rounded-xl bg-mist-50 border border-brand-100 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1.5">Email Rate Limit / Hour</label>
            <input
              type="number"
              min={1}
              max={30}
              value={draft.invoice.emailRateLimitPerHour}
              onChange={(e) => updateInvoiceSetting('emailRateLimitPerHour', Math.max(1, Math.min(30, Number(e.target.value) || 3)))}
              className="w-full p-2.5 rounded-xl bg-mist-50 border border-brand-100 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1.5">Retention (Days)</label>
            <input
              type="number"
              min={7}
              max={3650}
              value={draft.invoice.retentionDays}
              onChange={(e) => updateInvoiceSetting('retentionDays', Math.max(7, Number(e.target.value) || 90))}
              className="w-full p-2.5 rounded-xl bg-mist-50 border border-brand-100 text-sm font-mono"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1.5">Lead Notification Email</label>
            <input
              type="email"
              value={draft.invoice.leadNotificationEmail}
              onChange={(e) => updateInvoiceSetting('leadNotificationEmail', e.target.value)}
              className="w-full p-2.5 rounded-xl bg-mist-50 border border-brand-100 text-sm"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1.5">Bank / Payment Instructions (optional — omit to hide)</label>
            <textarea
              rows={2}
              value={draft.invoice.bankInstructions}
              onChange={(e) => updateInvoiceSetting('bankInstructions', e.target.value)}
              placeholder="Leave blank if payment instructions are provided only after checkout."
              className="w-full p-2.5 rounded-xl bg-mist-50 border border-brand-100 text-xs"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1.5">Proforma Terms Text</label>
            <textarea
              rows={2}
              value={draft.invoice.termsText}
              onChange={(e) => updateInvoiceSetting('termsText', e.target.value)}
              className="w-full p-2.5 rounded-xl bg-mist-50 border border-brand-100 text-xs"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-[10px] font-black uppercase tracking-widest text-silver-400 mb-1.5">PDF Footer Text</label>
            <input
              value={draft.invoice.footerText}
              onChange={(e) => updateInvoiceSetting('footerText', e.target.value)}
              className="w-full p-2.5 rounded-xl bg-mist-50 border border-brand-100 text-xs"
            />
          </div>
        </div>
      </div>

      {/* Saved Invoices List */}
      <div className="bg-white rounded-[2rem] border border-brand-100 p-6 sm:p-8 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center">
              <FileSpreadsheet className="h-5 w-5" aria-hidden />
            </div>
            <div>
              <h3 className="text-lg font-black text-navy-950">Proforma Invoices ({filteredInvoices.length})</h3>
              <p className="text-xs text-steel-600">Saved quotes generated or emailed from /wholesale</p>
            </div>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={handleAdminExportInvoicesCsv} className="gap-1.5">
            <Download className="h-4 w-4" /> Export CSV
          </Button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-silver-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden />
            <input
              type="search"
              value={invoiceSearch}
              onChange={(e) => setInvoiceSearch(e.target.value)}
              placeholder="Search by invoice #, buyer, company, or email…"
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-brand-100 bg-mist-50 text-xs"
            />
          </div>
          <select
            value={invoiceStatusFilter}
            onChange={(e) => setInvoiceStatusFilter(e.target.value)}
            aria-label="Filter invoices by status"
            className="px-3 py-2 rounded-xl border border-brand-100 bg-mist-50 text-xs font-bold"
          >
            <option value="all">All statuses</option>
            <option value="generated">Generated</option>
            <option value="emailed">Emailed</option>
            <option value="converted">Converted</option>
            <option value="expired">Expired</option>
          </select>
        </div>

        {loadingInvoices ? (
          <p className="text-sm text-steel-600">Loading invoices…</p>
        ) : filteredInvoices.length === 0 ? (
          <p className="text-sm text-steel-600">No proforma invoices match the current filter.</p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-brand-100">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-mist-50 border-b border-brand-100 uppercase tracking-wider text-steel-600">
                  <th className="px-3 py-2.5">Invoice #</th>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Buyer</th>
                  <th className="px-3 py-2.5 text-right">Units</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">PDF</th>
                </tr>
              </thead>
              <tbody>
                {filteredInvoices.map((inv) => (
                  <tr key={inv.id} className="border-b last:border-b-0 border-brand-50">
                    <td className="px-3 py-2.5 font-mono font-bold text-navy-950 whitespace-nowrap">
                      {inv.invoice_number}
                    </td>
                    <td className="px-3 py-2.5 text-steel-600 whitespace-nowrap">
                      {new Date(inv.created_at).toLocaleDateString()}
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-navy-950">
                        {inv.buyer?.company || inv.buyer?.name || 'Anonymous'}
                      </p>
                      {(inv.email_sent_to || inv.buyer?.email) ? (
                        <p className="text-[11px] text-steel-600">{inv.email_sent_to || inv.buyer?.email}</p>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{inv.totals?.totalUnits ?? '—'}</td>
                    <td className="px-3 py-2.5 text-right font-bold tabular-nums whitespace-nowrap">
                      {inv.currency} {Number(inv.totals?.grandTotal ?? 0).toFixed(2)}
                    </td>
                    <td className="px-3 py-2.5">
                      <select
                        value={inv.status}
                        onChange={(e) =>
                          handleInvoiceStatus(
                            inv.id,
                            e.target.value as 'generated' | 'emailed' | 'converted' | 'expired',
                          )
                        }
                        aria-label={`Status for ${inv.invoice_number}`}
                        className="px-2 py-1 rounded-lg border border-brand-100 bg-white text-[11px] font-bold uppercase"
                      >
                        <option value="generated">Generated</option>
                        <option value="emailed">Emailed</option>
                        <option value="converted">Converted</option>
                        <option value="expired">Expired</option>
                      </select>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleAdminDownloadInvoice(inv)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-brand-200 text-brand-700 font-bold hover:bg-brand-50"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden />
                        PDF
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Inquiries List */}
      <div className="bg-white rounded-[2rem] border border-brand-100 p-6 sm:p-8 shadow-sm space-y-5">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center">
            <Mail className="h-5 w-5" aria-hidden />
          </div>
          <div>
            <h3 className="text-lg font-black text-navy-950">Wholesale Inquiries ({inquiries.length})</h3>
            <p className="text-xs text-steel-600">Submissions from /wholesale#wholesale-inquiry</p>
          </div>
        </div>

        {loadingInquiries ? (
          <p className="text-sm text-steel-600">Loading inquiries…</p>
        ) : inquiries.length === 0 ? (
          <p className="text-sm text-steel-600">No wholesale inquiries submitted yet.</p>
        ) : (
          <div className="space-y-3">
            {inquiries.map((inq) => (
              <div
                key={inq.id}
                className="rounded-2xl border border-brand-100 bg-mist-50/70 p-4 flex flex-col md:flex-row md:items-start justify-between gap-4"
              >
                <div className="space-y-1 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-navy-950">{inq.name}</span>
                    <span className="text-xs text-brand-700 font-semibold">{inq.email}</span>
                    {inq.phone ? <span className="text-xs text-steel-600">· {inq.phone}</span> : null}
                  </div>
                  <p className="text-xs font-bold text-navy-950">
                    {inq.product_interest} — <span className="text-brand-700">{inq.estimated_quantity} units</span>
                  </p>
                  <p className="text-xs text-steel-600 whitespace-pre-wrap">{inq.message}</p>
                  <p className="text-[10px] text-silver-400">
                    {new Date(inq.created_at).toLocaleString()} · Locale: {inq.locale || 'en'}
                  </p>
                </div>

                <div className="shrink-0">
                  <select
                    value={inq.status}
                    onChange={(e) =>
                      handleInquiryStatus(
                        inq.id,
                        e.target.value as 'new' | 'contacted' | 'quoted' | 'archived',
                      )
                    }
                    aria-label={`Status for inquiry from ${inq.name}`}
                    className="px-3 py-2 rounded-xl border border-brand-100 bg-white text-xs font-bold uppercase tracking-wider"
                  >
                    <option value="new">New</option>
                    <option value="contacted">Contacted</option>
                    <option value="quoted">Quoted</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
