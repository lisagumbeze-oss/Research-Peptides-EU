import { useEffect, useState } from 'react';
import { Layers, Mail, Plus, Save, Trash2 } from 'lucide-react';
import { supabase } from '../../supabase';
import { useWholesaleStore } from '../../store/useWholesaleStore';
import { useToastStore } from '../../store/useToastStore';
import {
  DEFAULT_WHOLESALE_CONFIG,
  sanitizeWholesaleConfig,
  type WholesaleConfig,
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

        const inqRes = await fetch('/api/wholesale/inquiries', { headers });
        if (inqRes.ok) {
          const json = (await inqRes.json()) as { inquiries?: WholesaleInquiry[] };
          setInquiries(json.inquiries ?? []);
        }
      } catch (err) {
        console.error('WholesaleAdminTab init error:', err);
      } finally {
        setLoadingInquiries(false);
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
