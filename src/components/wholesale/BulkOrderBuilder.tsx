import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ClipboardPaste,
  Download,
  Eye,
  FileSpreadsheet,
  Layers,
  Loader2,
  Mail,
  Minus,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { LocaleLink } from '../../i18n/LocaleLink';
import { useLocaleNavigate } from '../../i18n/useLocaleNavigate';
import { Button, GlassPanel } from '../../design-system';
import { cn, formatCurrency } from '../../lib/utils';
import { productPath } from '../../lib/productUrl';
import { localizedCategoryName } from '../../lib/localizedCategory';
import { localizedProductTitle } from '../../lib/localizedProduct';
import type { LocaleCode } from '../../i18n/locales';
import type { CatalogProduct } from '../products/ProductCard';
import type { CategoryOption } from '../catalog/types';
import { useCartStore } from '../../store/useCartStore';
import { useToastStore } from '../../store/useToastStore';
import { useWholesaleStore } from '../../store/useWholesaleStore';
import { useAuthStore } from '../../store/useAuthStore';
import {
  isProductWholesaleEligible,
  priceCartLines,
  type WholesaleProductLike,
} from '../../../shared/wholesalePricing';
import { MIN_ORDER_AMOUNT_EUR } from '../../../shared/checkoutPricing';
import { trackWholesaleEvent } from '../../lib/analytics';
import { ContactChannelButtons } from '../contact/ContactChannelButtons';
import { useContactContextStore } from '../../lib/contactChannels';
import {
  EmailInvoiceModal,
  InvoicePreviewModal,
  type BuyerDetailsForm,
  type PreviewInvoiceSnapshot,
} from './InvoiceModals';

type BulkRowSelection = {
  quantity: number;
  specification?: string;
};

export type RestoredInvoiceItem = {
  productId: string;
  specification?: string;
  quantity: number;
};

type BulkOrderBuilderProps = {
  products: CatalogProduct[];
  categories: CategoryOption[];
  loading: boolean;
  locale: LocaleCode;
  restoredItems?: RestoredInvoiceItem[] | null;
  resumedFromInvoiceNumber?: string | null;
};

function variantOptionsForProduct(product: CatalogProduct) {
  if (!Array.isArray(product.variants) || product.variants.length === 0) return [];
  return product.variants.map((v: any, idx: number) => {
    const label =
      v?.attributes?.attribute_pa_peptides ||
      v?.display_name ||
      `Variant ${idx + 1}`;
    return {
      label: String(label),
      price: Number(v?.display_price ?? product.price ?? 0),
    };
  });
}

function csvCell(val: unknown): string {
  return `"${String(val ?? '').replace(/"/g, '""')}"`;
}

const EMPTY_BUYER: BuyerDetailsForm = {
  name: '',
  company: '',
  email: '',
  phone: '',
  address: '',
  taxId: '',
  poNumber: '',
  notes: '',
};

export default function BulkOrderBuilder({
  products,
  categories,
  loading,
  locale,
  restoredItems,
  resumedFromInvoiceNumber,
}: BulkOrderBuilderProps) {
  const wholesaleConfig = useWholesaleStore((s) => s.config);
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const addItem = useCartStore((s) => s.addItem);
  const addToast = useToastStore((s) => s.addToast);
  const navigate = useLocaleNavigate();
  const setActiveContactContext = useContactContextStore((s) => s.setActiveContext);

  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selections, setSelections] = useState<Record<string, BulkRowSelection>>({});
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [csvInput, setCsvInput] = useState('');
  const [csvNotice, setCsvNotice] = useState<string | null>(null);

  // Invoice controls state
  const [showBuyerFields, setShowBuyerFields] = useState(false);
  const [buyer, setBuyer] = useState<BuyerDetailsForm>(EMPTY_BUYER);
  const [invoiceStatusMsg, setInvoiceStatusMsg] = useState<string | null>(null);
  const [invoiceErrorMsg, setInvoiceErrorMsg] = useState<string | null>(null);
  const [downloadingInvoice, setDownloadingInvoice] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewSnapshot, setPreviewSnapshot] = useState<PreviewInvoiceSnapshot | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [emailModalOpen, setEmailModalOpen] = useState(false);

  // Apply restored selection from ?invoice={token}
  useEffect(() => {
    if (!restoredItems || restoredItems.length === 0) return;
    const next: Record<string, BulkRowSelection> = {};
    for (const item of restoredItems) {
      if (!item.productId || item.quantity <= 0) continue;
      next[item.productId] = {
        quantity: Math.floor(item.quantity),
        specification: item.specification,
      };
    }
    if (Object.keys(next).length > 0) {
      setSelections(next);
    }
  }, [restoredItems]);

  const eligibleProducts = useMemo(
    () => products.filter((p) => isProductWholesaleEligible(p, wholesaleConfig)),
    [products, wholesaleConfig],
  );

  const productsById = useMemo(() => {
    const map: Record<string, WholesaleProductLike> = {};
    for (const p of eligibleProducts) {
      map[p.id] = p;
    }
    return map;
  }, [eligibleProducts]);

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return eligibleProducts.filter((p) => {
      if (
        selectedCategory !== 'all' &&
        !(p.categories ?? []).some((c) => String(c).toLowerCase() === selectedCategory.toLowerCase())
      ) {
        return false;
      }
      if (!q) return true;
      const title = localizedProductTitle(p, locale).toLowerCase();
      const slug = String(p.slug || '').toLowerCase();
      return title.includes(q) || slug.includes(q);
    });
  }, [eligibleProducts, selectedCategory, query, locale]);

  const setProductQuantity = (productId: string, rawQty: number, defaultSpec?: string) => {
    const qty = Math.max(0, Math.floor(Number.isFinite(rawQty) ? rawQty : 0));
    setInvoiceErrorMsg(null);
    setSelections((prev) => {
      const existing = prev[productId];
      if (qty === 0) {
        if (!existing) return prev;
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return {
        ...prev,
        [productId]: {
          quantity: qty,
          specification: existing?.specification ?? defaultSpec,
        },
      };
    });
  };

  const setProductSpec = (productId: string, spec: string) => {
    setSelections((prev) => {
      const existing = prev[productId] ?? { quantity: 0 };
      return {
        ...prev,
        [productId]: { ...existing, specification: spec },
      };
    });
  };

  // Active cart-like selection array for centralized pricing (supports wholeCart / perCategory mix-and-match).
  const activeSelectionEntries = useMemo(() => {
    const out: Array<{
      product: CatalogProduct;
      selection: BulkRowSelection;
    }> = [];
    for (const p of eligibleProducts) {
      const sel = selections[p.id];
      if (!sel || sel.quantity <= 0) continue;
      const spec = sel.specification ?? variantOptionsForProduct(p)[0]?.label;
      out.push({ product: p, selection: { quantity: sel.quantity, specification: spec } });
    }
    return out;
  }, [eligibleProducts, selections]);

  const pricedSummary = useMemo(() => {
    return priceCartLines(
      activeSelectionEntries.map((e) => ({
        productId: e.product.id,
        title: e.product.title,
        price: e.product.price,
        quantity: e.selection.quantity,
        specification: e.selection.specification,
      })),
      productsById,
      wholesaleConfig,
    );
  }, [activeSelectionEntries, productsById, wholesaleConfig]);

  const pricedByProductId = useMemo(() => {
    const map: Record<string, (typeof pricedSummary.lines)[number]> = {};
    pricedSummary.lines.forEach((line) => {
      map[line.productId] = line;
    });
    return map;
  }, [pricedSummary.lines]);

  const wholesaleContactItems = useMemo(
    () =>
      activeSelectionEntries.slice(0, 10).map((e) => ({
        id: e.product.id,
        qty: e.selection.quantity,
        variant: e.selection.specification,
      })),
    [activeSelectionEntries],
  );

  useEffect(() => {
    setActiveContactContext({
      ctx: 'wholesale',
      items: wholesaleContactItems.length > 0 ? wholesaleContactItems : undefined,
      invoiceNumber: resumedFromInvoiceNumber || previewSnapshot?.invoiceNumber || undefined,
      category: selectedCategory !== 'all' ? selectedCategory : undefined,
    });
    return () => setActiveContactContext(null);
  }, [
    wholesaleContactItems,
    resumedFromInvoiceNumber,
    previewSnapshot?.invoiceNumber,
    selectedCategory,
    setActiveContactContext,
  ]);

  const previewPricingForProduct = (product: CatalogProduct, spec?: string) => {
    const existing = pricedByProductId[product.id];
    if (existing) return existing;
    // Preview single unit using current wholeCart unit count + 1 so buyers see mix-and-match impact
    const fakeCart = priceCartLines(
      [
        ...activeSelectionEntries.map((e) => ({
          productId: e.product.id,
          price: e.product.price,
          quantity: e.selection.quantity,
          specification: e.selection.specification,
        })),
        { productId: product.id, price: product.price, quantity: 1, specification: spec },
      ],
      productsById,
      wholesaleConfig,
    );
    return fakeCart.lines[fakeCart.lines.length - 1];
  };

  const summary = {
    lineCount: activeSelectionEntries.length,
    totalUnits: pricedSummary.totalUnits,
    subtotal: pricedSummary.subtotal,
    retailTotal: pricedSummary.retailSubtotal,
    savings: pricedSummary.wholesaleSavings,
    nextCartTier: pricedSummary.nextCartTier,
    meetsMinOrder: pricedSummary.subtotal >= MIN_ORDER_AMOUNT_EUR,
    amountToMinOrder: Math.max(0, Math.round((MIN_ORDER_AMOUNT_EUR - pricedSummary.subtotal) * 100) / 100),
  };

  const invoiceFeatureEnabled = wholesaleConfig.enabled && wholesaleConfig.invoice?.enabled !== false;
  const hasValidSelection = activeSelectionEntries.length > 0 && summary.totalUnits > 0;
  const bulkFreeShippingMin = wholesaleConfig.bulkFreeShippingMinUnits ?? 25;
  const qualifiesBulkFreeShipping = bulkFreeShippingMin > 0 && summary.totalUnits >= bulkFreeShippingMin;

  const buildApiItemsPayload = () =>
    activeSelectionEntries.map((e) => ({
      productId: e.product.id,
      specification: e.selection.specification,
      quantity: e.selection.quantity,
    }));

  const handleApplyCsv = () => {
    const lines = csvInput
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) {
      setCsvNotice('Paste lines formatted as "slug-or-name, quantity" (one per line).');
      return;
    }

    let matchedCount = 0;
    const nextSelections = { ...selections };

    for (const line of lines) {
      const parts = line.split(/[,\t;]+/).map((s) => s.trim());
      if (parts.length < 2) continue;
      const identifier = parts[0].toLowerCase();
      const qty = Math.max(0, Math.floor(Number(parts[1]) || 0));
      if (!identifier || qty <= 0) continue;

      const found = eligibleProducts.find(
        (p) =>
          String(p.slug || '').toLowerCase() === identifier ||
          p.title.toLowerCase() === identifier ||
          p.title.toLowerCase().includes(identifier),
      );
      if (found) {
        matchedCount += 1;
        const firstSpec = variantOptionsForProduct(found)[0]?.label;
        nextSelections[found.id] = {
          quantity: qty,
          specification: nextSelections[found.id]?.specification ?? firstSpec,
        };
      }
    }

    setSelections(nextSelections);
    setCsvNotice(
      matchedCount > 0
        ? `Added quantities for ${matchedCount} matching compound${matchedCount === 1 ? '' : 's'}.`
        : 'No matching compounds found. Try exact product slugs (e.g. bpc-157, 25).',
    );
  };

  const commitSelectionToCart = (source: string) => {
    activeSelectionEntries.forEach((entry, idx) => {
      const priced = pricedSummary.lines[idx];
      addItem({
        productId: entry.product.id,
        title: entry.product.title,
        slug: entry.product.slug ?? null,
        price: priced.unitPrice,
        retailPrice: priced.retailUnitPrice,
        quantity: entry.selection.quantity,
        imageUrl: entry.product.images?.[0] || '',
        specification: entry.selection.specification,
        categories: entry.product.categories ?? null,
        compare_at_price: entry.product.compare_at_price ?? null,
        inventory: entry.product.inventory ?? null,
        variants: entry.product.variants as any,
      });

      if (priced.isBulkApplied) {
        trackWholesaleEvent('bulk_tier_reached', {
          product_id: entry.product.id,
          tier: priced.tierLabel,
          discount_percent: priced.discountPercent,
          quantity: entry.selection.quantity,
        });
      }
    });

    trackWholesaleEvent('bulk_add_to_cart', {
      line_count: summary.lineCount,
      total_units: summary.totalUnits,
      subtotal: summary.subtotal,
      savings: summary.savings,
      source,
    });
  };

  const handleAddAllToCart = () => {
    if (!hasValidSelection) {
      addToast('Enter quantities for at least one compound first.', 'info');
      return;
    }
    commitSelectionToCart('wholesale_builder');
    addToast(
      `Added ${summary.totalUnits} units across ${summary.lineCount} product${summary.lineCount === 1 ? '' : 's'} to cart.`,
      'success',
    );
  };

  const handleCheckoutNow = () => {
    if (!hasValidSelection) {
      addToast('Select products before proceeding to checkout.', 'info');
      return;
    }
    commitSelectionToCart('wholesale_builder_checkout');
    if (resumedFromInvoiceNumber) {
      trackWholesaleEvent('invoice_to_checkout', {
        invoice_number: resumedFromInvoiceNumber,
        total_units: summary.totalUnits,
        subtotal: summary.subtotal,
      });
    }
    if (!summary.meetsMinOrder) {
      addToast(
        `Added to cart. Note: minimum order total is €${MIN_ORDER_AMOUNT_EUR.toFixed(2)} to complete checkout.`,
        'info',
      );
      navigate('/cart');
      return;
    }
    navigate('/checkout');
  };

  const handleDownloadInvoice = async () => {
    if (!hasValidSelection || downloadingInvoice) return;
    setDownloadingInvoice(true);
    setInvoiceErrorMsg(null);
    setInvoiceStatusMsg('Generating your proforma invoice PDF…');
    trackWholesaleEvent('invoice_download_click', {
      line_count: summary.lineCount,
      total_units: summary.totalUnits,
      subtotal: summary.subtotal,
    });

    try {
      const res = await fetch('/api/wholesale/invoices?action=generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/pdf' },
        body: JSON.stringify({
          items: buildApiItemsPayload(),
          buyer,
          locale,
        }),
      });
      if (!res.ok) {
        let errText = `Failed to generate invoice (${res.status})`;
        try {
          const json = await res.json();
          if (json?.error) errText = json.error;
        } catch {
          // ignore
        }
        throw new Error(errText);
      }
      const invNum = res.headers.get('X-Invoice-Number') || 'PI';
      const cd = res.headers.get('Content-Disposition') || '';
      const match = cd.match(/filename="?([^"]+)"?/i);
      const filename = match?.[1] || `Invoice-Research-Peptides-EU-${invNum}.pdf`;

      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);

      const isIosSafari =
        typeof navigator !== 'undefined' &&
        /iP(ad|hone|od)/.test(navigator.userAgent) &&
        /Safari/.test(navigator.userAgent) &&
        !/CriOS|FxiOS/.test(navigator.userAgent);

      if (isIosSafari) {
        window.open(blobUrl, '_blank', 'noopener,noreferrer');
      } else {
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);

      setInvoiceStatusMsg(`Invoice ${invNum} downloaded (${filename}).`);
      trackWholesaleEvent('invoice_generated', {
        invoice_number: invNum,
        total_units: summary.totalUnits,
        subtotal: summary.subtotal,
      });
      addToast(`Proforma invoice ${invNum} ready.`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not download invoice. Please retry.';
      setInvoiceStatusMsg(null);
      setInvoiceErrorMsg(msg);
      addToast(msg, 'error');
    } finally {
      setDownloadingInvoice(false);
    }
  };

  const handlePreviewInvoice = async () => {
    if (!hasValidSelection || previewLoading) return;
    setPreviewLoading(true);
    setInvoiceErrorMsg(null);
    try {
      const res = await fetch('/api/wholesale/invoices?action=preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          items: buildApiItemsPayload(),
          buyer,
          locale,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Preview failed (${res.status})`);
      }
      setPreviewSnapshot(json.snapshot);
      setPreviewOpen(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not load invoice preview.';
      setInvoiceErrorMsg(msg);
      addToast(msg, 'error');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleSendInvoiceEmail = async (payload: {
    recipientEmail: string;
    name: string;
    note: string;
    copyToStore: boolean;
    website: string;
  }) => {
    trackWholesaleEvent('invoice_email_submit', {
      line_count: summary.lineCount,
      total_units: summary.totalUnits,
      subtotal: summary.subtotal,
      copy_to_store: payload.copyToStore,
    });
    const res = await fetch('/api/wholesale/invoices?action=email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        items: buildApiItemsPayload(),
        buyer: { ...buyer, email: payload.recipientEmail, name: payload.name || buyer.name },
        recipientEmail: payload.recipientEmail,
        name: payload.name,
        note: payload.note,
        copyToStore: payload.copyToStore,
        website: payload.website,
        locale,
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(json.error || `Failed to send invoice (${res.status})`);
    }
    trackWholesaleEvent('invoice_email_sent', {
      invoice_number: json.invoiceNumber,
      total_units: summary.totalUnits,
      subtotal: summary.subtotal,
    });
    setInvoiceStatusMsg(`Invoice ${json.invoiceNumber} emailed to ${json.sentTo}.`);
    return {
      sentTo: json.sentTo,
      invoiceNumber: json.invoiceNumber,
      dryRun: json.dryRun,
    };
  };

  const handleExportSpreadsheet = () => {
    if (!hasValidSelection) return;
    const header = [
      'Line',
      'Product',
      'SKU / Slug',
      'Size / Variant',
      'Quantity',
      'Retail Unit Price (EUR)',
      'Bulk Unit Price (EUR)',
      'Tier',
      'Discount %',
      'Line Total (EUR)',
      'Line Savings (EUR)',
    ].join(',');
    const rows = activeSelectionEntries.map((entry, idx) => {
      const priced = pricedSummary.lines[idx];
      return [
        idx + 1,
        csvCell(entry.product.title),
        csvCell(entry.product.slug || entry.product.id),
        csvCell(entry.selection.specification || ''),
        priced.quantity,
        priced.retailUnitPrice.toFixed(2),
        priced.unitPrice.toFixed(2),
        csvCell(priced.tierLabel),
        priced.discountPercent,
        priced.lineTotal.toFixed(2),
        priced.lineSavings.toFixed(2),
      ].join(',');
    });
    const csv = `\uFEFF${[header, ...rows].join('\r\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bulk-selection-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const countingNote =
    wholesaleConfig.tierCountingMode === 'wholeCart'
      ? 'Mix-and-match active: units across all eligible compounds combine toward your tier.'
      : wholesaleConfig.tierCountingMode === 'perCategory'
        ? 'Category mix-and-match: units within each category combine toward your tier.'
        : 'Per-product tier counting.';

  const quickPresets = [6, 12, 25, 50, 100];

  return (
    <div className="space-y-6">
      {/* Controls bar */}
      <div className="flex flex-col md:flex-row gap-3 md:items-center justify-between bg-white p-4 rounded-2xl border border-brand-100 shadow-card">
        <div className="flex flex-1 flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-silver-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden />
            <label htmlFor="bulk-builder-search" className="sr-only">
              Search catalog compounds
            </label>
            <input
              id="bulk-builder-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter compounds by name or slug…"
              className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl border border-brand-100 bg-mist-50 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:bg-white"
            />
          </div>

          <div className="sm:w-56">
            <label htmlFor="bulk-builder-category" className="sr-only">
              Filter by category
            </label>
            <select
              id="bulk-builder-category"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-brand-100 bg-mist-50 text-sm font-medium text-navy-950 focus:outline-none focus:ring-2 focus:ring-brand-400"
            >
              <option value="all">All categories ({eligibleProducts.length})</option>
              {categories.map((cat) => (
                <option key={cat.slug} value={cat.slug}>
                  {localizedCategoryName(cat, locale)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setShowCsvModal((s) => !s);
              setCsvNotice(null);
            }}
            className="min-h-[44px] gap-1.5"
          >
            <ClipboardPaste className="h-4 w-4" aria-hidden />
            Paste SKU / CSV
          </Button>
          {hasValidSelection ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setSelections({})}
              className="min-h-[44px] text-steel-600 hover:text-error hover:bg-red-50 gap-1.5"
            >
              <Trash2 className="h-4 w-4" aria-hidden />
              Clear ({summary.totalUnits})
            </Button>
          ) : null}
        </div>
      </div>

      {showCsvModal ? (
        <GlassPanel variant="light" padding="md" className="border-brand-200 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="bulk-csv-paste" className="text-sm font-bold text-navy-950">
              Quick-add via SKU / Slug &amp; Quantity (one per line)
            </label>
            <button
              type="button"
              onClick={() => setShowCsvModal(false)}
              className="text-xs font-semibold text-steel-600 hover:text-navy-950"
            >
              Close
            </button>
          </div>
          <textarea
            id="bulk-csv-paste"
            rows={4}
            value={csvInput}
            onChange={(e) => setCsvInput(e.target.value)}
            placeholder={'bpc-157, 12\ntirzepatide, 25\nbacteriostatic-water, 50'}
            className="w-full p-3 rounded-xl border border-brand-100 bg-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-brand-400"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button type="button" size="sm" onClick={handleApplyCsv} className="min-h-[44px]">
              Apply list to builder
            </Button>
            {csvNotice ? (
              <p className="text-xs font-semibold text-brand-700" role="status">
                {csvNotice}
              </p>
            ) : null}
          </div>
        </GlassPanel>
      ) : null}

      {/* Main layout: table/cards + sticky summary */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8 min-w-0">
          {loading ? (
            <div className="space-y-3">
              {[...Array(6)].map((_, idx) => (
                <div key={idx} className="h-20 rounded-2xl bg-white border border-brand-100 animate-pulse" />
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="rounded-2xl bg-white border border-brand-100 p-10 text-center">
              <p className="font-display font-bold text-navy-950 mb-1">No matching compounds</p>
              <p className="text-sm text-steel-600">Try clearing your search or selecting another category.</p>
            </div>
          ) : (
            <>
              {/* Desktop table (md+) */}
              <div className="hidden md:block overflow-x-auto rounded-2xl border border-brand-100 bg-white shadow-card">
                <table className="w-full table-fixed text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-mist-50 border-b border-brand-100 text-[11px] font-bold uppercase tracking-wider text-steel-600">
                      <th scope="col" className="w-[36%] px-3.5 py-3">Compound</th>
                      <th scope="col" className="w-[20%] px-2.5 py-3">Quantity</th>
                      <th scope="col" className="w-[14%] px-2.5 py-3">Unit Price</th>
                      <th scope="col" className="w-[15%] px-2.5 py-3">Tier</th>
                      <th scope="col" className="w-[15%] px-3.5 py-3 text-right">Line Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredProducts.map((product) => {
                      const variants = variantOptionsForProduct(product);
                      const sel = selections[product.id];
                      const qty = sel?.quantity ?? 0;
                      const activeSpec = sel?.specification ?? variants[0]?.label;
                      const previewPricing = previewPricingForProduct(product, activeSpec);

                      return (
                        <tr
                          key={product.id}
                          className={cn(
                            'border-b last:border-b-0 border-brand-50 transition-colors',
                            qty > 0 ? 'bg-brand-50/40' : 'hover:bg-mist-50/60',
                          )}
                        >
                          <td className="px-3.5 py-3.5 align-top">
                            <div className="flex items-start gap-2.5 min-w-0">
                              {product.images?.[0] ? (
                                <img
                                  src={product.images[0]}
                                  alt=""
                                  width={40}
                                  height={40}
                                  loading="lazy"
                                  className="h-10 w-10 rounded-xl object-contain bg-mist-50 border border-brand-50 p-1 shrink-0"
                                />
                              ) : (
                                <div className="h-10 w-10 rounded-xl bg-mist-50 border border-brand-50 shrink-0" />
                              )}
                              <div className="min-w-0 flex-1">
                                <LocaleLink
                                  to={productPath(product)}
                                  className="font-display font-bold text-navy-950 hover:text-brand-600 line-clamp-2 text-xs leading-snug"
                                >
                                  {localizedProductTitle(product, locale)}
                                </LocaleLink>
                                {variants.length > 0 ? (
                                  <select
                                    aria-label={`Specification for ${product.title}`}
                                    value={activeSpec}
                                    onChange={(e) => setProductSpec(product.id, e.target.value)}
                                    className="mt-1.5 w-full max-w-full truncate px-2 py-1 rounded-lg border border-brand-100 bg-white text-xs text-steel-600"
                                  >
                                    {variants.map((v) => (
                                      <option key={v.label} value={v.label}>
                                        {v.label} ({formatCurrency(v.price)})
                                      </option>
                                    ))}
                                  </select>
                                ) : null}
                              </div>
                            </div>
                          </td>
                          <td className="px-2.5 py-3.5 align-top">
                            <div className="inline-flex items-center rounded-xl border border-brand-100 bg-white overflow-hidden max-w-full">
                              <button
                                type="button"
                                onClick={() => setProductQuantity(product.id, qty - 1, activeSpec)}
                                className="min-w-[32px] min-h-[38px] flex items-center justify-center text-steel-600 hover:bg-brand-50"
                                aria-label={`Decrease quantity of ${product.title}`}
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <input
                                type="number"
                                min={0}
                                value={qty}
                                onChange={(e) =>
                                  setProductQuantity(
                                    product.id,
                                    parseInt(e.target.value, 10) || 0,
                                    activeSpec,
                                  )
                                }
                                aria-label={`Quantity of ${product.title}`}
                                className="w-11 text-center text-xs font-bold text-navy-950 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setProductQuantity(
                                    product.id,
                                    qty === 0 ? wholesaleConfig.globalMoq : qty + 1,
                                    activeSpec,
                                  )
                                }
                                className="min-w-[32px] min-h-[38px] flex items-center justify-center text-steel-600 hover:bg-brand-50"
                                aria-label={`Increase quantity of ${product.title}`}
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                          <td className="px-2.5 py-3.5 align-top tabular-nums">
                            <span className="font-bold text-navy-950">
                              {formatCurrency(previewPricing.unitPrice)}
                            </span>
                            {qty > 0 && previewPricing.isBulkApplied ? (
                              <span className="block text-[11px] text-silver-400 line-through">
                                {formatCurrency(previewPricing.retailUnitPrice)}
                              </span>
                            ) : null}
                          </td>
                          <td className="px-2.5 py-3.5 align-top">
                            {qty > 0 && previewPricing.isBulkApplied ? (
                              <span className="inline-flex items-center rounded-full bg-success/15 text-success px-2 py-0.5 text-[11px] font-bold whitespace-nowrap">
                                {previewPricing.tierLabel} (-{previewPricing.discountPercent}%)
                              </span>
                            ) : (
                              <span className="text-xs text-silver-400 whitespace-nowrap">
                                {qty > 0 ? 'Retail' : `MOQ ${wholesaleConfig.globalMoq}`}
                              </span>
                            )}
                          </td>
                          <td className="px-3.5 py-3.5 align-top text-right tabular-nums font-bold text-navy-950 whitespace-nowrap">
                            {qty > 0 ? formatCurrency(previewPricing.lineTotal) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile stacked cards (< md) */}
              <div className="space-y-3 md:hidden">
                {filteredProducts.map((product) => {
                  const variants = variantOptionsForProduct(product);
                  const sel = selections[product.id];
                  const qty = sel?.quantity ?? 0;
                  const activeSpec = sel?.specification ?? variants[0]?.label;
                  const previewPricing = previewPricingForProduct(product, activeSpec);

                  return (
                    <div
                      key={product.id}
                      className={cn(
                        'rounded-2xl border p-4 bg-white space-y-3',
                        qty > 0 ? 'border-brand-500 bg-brand-50/30' : 'border-brand-100',
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <LocaleLink
                            to={productPath(product)}
                            className="font-display font-bold text-sm text-navy-950 hover:text-brand-600"
                          >
                            {localizedProductTitle(product, locale)}
                          </LocaleLink>
                          <p className="text-xs text-steel-600 mt-0.5 tabular-nums">
                            {formatCurrency(previewPricing.unitPrice)} / unit
                            {qty > 0 && previewPricing.isBulkApplied
                              ? ` · ${previewPricing.tierLabel} (-${previewPricing.discountPercent}%)`
                              : ''}
                          </p>
                        </div>
                        {qty > 0 ? (
                          <span className="text-sm font-bold text-navy-950 tabular-nums shrink-0">
                            {formatCurrency(previewPricing.lineTotal)}
                          </span>
                        ) : null}
                      </div>

                      {variants.length > 0 ? (
                        <select
                          aria-label={`Specification for ${product.title}`}
                          value={activeSpec}
                          onChange={(e) => setProductSpec(product.id, e.target.value)}
                          className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-brand-100 bg-mist-50 text-xs font-medium"
                        >
                          {variants.map((v) => (
                            <option key={v.label} value={v.label}>
                              {v.label} ({formatCurrency(v.price)})
                            </option>
                          ))}
                        </select>
                      ) : null}

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center rounded-xl border border-brand-100 bg-mist-50 overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setProductQuantity(product.id, qty - 1, activeSpec)}
                            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-steel-600"
                            aria-label={`Decrease quantity of ${product.title}`}
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <input
                            type="number"
                            min={0}
                            value={qty}
                            onChange={(e) =>
                              setProductQuantity(
                                product.id,
                                parseInt(e.target.value, 10) || 0,
                                activeSpec,
                              )
                            }
                            aria-label={`Quantity of ${product.title}`}
                            className="w-12 text-center font-bold text-sm text-navy-950 bg-transparent focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setProductQuantity(
                                product.id,
                                qty === 0 ? wholesaleConfig.globalMoq : qty + 1,
                                activeSpec,
                              )
                            }
                            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-steel-600"
                            aria-label={`Increase quantity of ${product.title}`}
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="flex flex-wrap gap-1">
                          {quickPresets.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setProductQuantity(product.id, preset, activeSpec)}
                              className={cn(
                                'min-h-[44px] min-w-[38px] px-2 rounded-xl border text-xs font-bold',
                                qty === preset
                                  ? 'border-brand-500 bg-brand-50 text-brand-700'
                                  : 'border-brand-100 text-steel-600',
                              )}
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Sticky order builder summary */}
        <aside className="xl:col-span-4 xl:sticky xl:top-24">
          <GlassPanel variant="light" padding="md" className="shadow-glow space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-brand-500 text-white flex items-center justify-center shrink-0">
                <Layers className="h-4 w-4" aria-hidden />
              </div>
              <div>
                <h3 className="font-display font-bold text-navy-950">Bulk Order Summary</h3>
                <p className="text-[11px] text-steel-600 leading-snug">{countingNote}</p>
              </div>
            </div>

            {summary.nextCartTier ? (
              <div className="rounded-xl bg-brand-50/80 border border-brand-200 px-3 py-2 text-xs font-semibold text-brand-800">
                Add <strong>{summary.nextCartTier.unitsNeeded}</strong> more{' '}
                {summary.nextCartTier.unitsNeeded === 1 ? 'unit' : 'units'} to unlock{' '}
                <strong>{summary.nextCartTier.discountPercent}% off</strong> ({summary.nextCartTier.tierLabel})!
              </div>
            ) : null}

            <dl className="space-y-2 text-sm border-t border-b border-brand-100 py-3.5" aria-live="polite">
              <div className="flex justify-between text-steel-600">
                <dt>Selected lines</dt>
                <dd className="font-semibold text-navy-950 tabular-nums">{summary.lineCount}</dd>
              </div>
              <div className="flex justify-between text-steel-600">
                <dt>Total units</dt>
                <dd className="font-semibold text-navy-950 tabular-nums">{summary.totalUnits}</dd>
              </div>
              <div className="flex justify-between text-steel-600">
                <dt>Retail equivalent</dt>
                <dd className="tabular-nums">{formatCurrency(summary.retailTotal)}</dd>
              </div>
              {summary.savings > 0 ? (
                <div className="flex justify-between text-success font-bold">
                  <dt>You save on this order</dt>
                  <dd className="tabular-nums">−{formatCurrency(summary.savings)}</dd>
                </div>
              ) : null}
              {qualifiesBulkFreeShipping ? (
                <div className="flex justify-between text-xs font-bold text-emerald-700">
                  <dt>EU / UK shipping ({bulkFreeShippingMin}+ units)</dt>
                  <dd>Free</dd>
                </div>
              ) : null}
              <div className="flex justify-between items-baseline pt-2 border-t border-brand-50">
                <dt className="font-display font-bold text-navy-950">Estimated subtotal</dt>
                <dd className="text-2xl font-display font-bold text-brand-600 tabular-nums">
                  {formatCurrency(summary.subtotal)}
                </dd>
              </div>
            </dl>

            {hasValidSelection && !summary.meetsMinOrder ? (
              <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                Minimum checkout order is {formatCurrency(MIN_ORDER_AMOUNT_EUR)} (€100 / £100). Add{' '}
                {formatCurrency(summary.amountToMinOrder)} more to check out.
              </p>
            ) : null}

            {/* Optional buyer details for invoice PDF */}
            {invoiceFeatureEnabled && hasValidSelection ? (
              <div className="rounded-xl border border-brand-100 bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowBuyerFields((s) => !s)}
                  aria-expanded={showBuyerFields}
                  className="w-full min-h-[40px] px-3 py-2 flex items-center justify-between text-xs font-bold text-steel-600 hover:bg-mist-50"
                >
                  <span>Add buyer details to invoice (optional)</span>
                  <ChevronDown
                    className={cn('h-4 w-4 transition-transform', showBuyerFields && 'rotate-180')}
                    aria-hidden
                  />
                </button>
                {showBuyerFields ? (
                  <div className="p-3 pt-1 space-y-2 border-t border-brand-50">
                    <input
                      type="text"
                      placeholder="Full name"
                      value={buyer.name}
                      onChange={(e) => setBuyer((b) => ({ ...b, name: e.target.value }))}
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-brand-100 bg-mist-50 text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Company / Institution"
                      value={buyer.company}
                      onChange={(e) => setBuyer((b) => ({ ...b, company: e.target.value }))}
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-brand-100 bg-mist-50 text-xs"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="PO number"
                        value={buyer.poNumber}
                        onChange={(e) => setBuyer((b) => ({ ...b, poNumber: e.target.value }))}
                        className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-brand-100 bg-mist-50 text-xs"
                      />
                      <input
                        type="text"
                        placeholder="VAT / Tax ID"
                        value={buyer.taxId}
                        onChange={(e) => setBuyer((b) => ({ ...b, taxId: e.target.value }))}
                        className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-brand-100 bg-mist-50 text-xs"
                      />
                    </div>
                    <input
                      type="text"
                      placeholder="Delivery address"
                      value={buyer.address}
                      onChange={(e) => setBuyer((b) => ({ ...b, address: e.target.value }))}
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-brand-100 bg-mist-50 text-xs"
                    />
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Primary action order per skill Phase 3B: 1. Checkout, 2. Download your invoice, 3. Send invoice by email */}
            <div className="space-y-2.5">
              <Button
                type="button"
                size="lg"
                fullWidth
                onClick={handleCheckoutNow}
                disabled={!hasValidSelection}
                className="min-h-[48px] gap-2"
              >
                <ShoppingCart className="h-5 w-5" aria-hidden />
                Checkout ({summary.totalUnits})
              </Button>

              {invoiceFeatureEnabled ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="md"
                    fullWidth
                    onClick={handleDownloadInvoice}
                    disabled={!hasValidSelection || downloadingInvoice}
                    className="min-h-[44px] gap-2 border-brand-200 text-navy-950 hover:bg-brand-50"
                  >
                    {downloadingInvoice ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    ) : (
                      <Download className="h-4 w-4 text-brand-600" aria-hidden />
                    )}
                    {downloadingInvoice ? 'Generating PDF…' : 'Download your invoice'}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="md"
                    fullWidth
                    onClick={() => setEmailModalOpen(true)}
                    disabled={!hasValidSelection}
                    className="min-h-[44px] gap-2 border-brand-200 text-navy-950 hover:bg-brand-50"
                  >
                    <Mail className="h-4 w-4 text-brand-600" aria-hidden />
                    Send invoice by email
                  </Button>

                  {!hasValidSelection ? (
                    <p className="text-[11px] text-center text-silver-400">
                      Select products to create your invoice
                    </p>
                  ) : (
                    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-0.5 text-[11px] font-semibold">
                      <button
                        type="button"
                        onClick={handlePreviewInvoice}
                        disabled={previewLoading}
                        className="inline-flex items-center gap-1 text-brand-700 hover:underline min-h-[32px]"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden />
                        {previewLoading ? 'Loading preview…' : 'Preview invoice'}
                      </button>
                      {wholesaleConfig.invoice?.allowSpreadsheetExport !== false ? (
                        <button
                          type="button"
                          onClick={handleExportSpreadsheet}
                          className="inline-flex items-center gap-1 text-steel-600 hover:text-navy-950 hover:underline min-h-[32px]"
                        >
                          <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden />
                          Export items as Excel
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={handleAddAllToCart}
                        className="inline-flex items-center gap-1 text-steel-600 hover:text-navy-950 hover:underline min-h-[32px]"
                      >
                        Add all to cart
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  fullWidth
                  onClick={handleAddAllToCart}
                  disabled={!hasValidSelection}
                  className="min-h-[44px]"
                >
                  Add all to cart
                </Button>
              )}
            </div>

            <div className="pt-3 border-t border-brand-100">
              <ContactChannelButtons
                variant="inline"
                location="wholesale"
                pageType="wholesale"
                caption="Questions about this bulk quote?"
                className="w-full justify-between"
                params={{
                  ctx: 'wholesale',
                  items: wholesaleContactItems.length > 0 ? wholesaleContactItems : undefined,
                  invoiceNumber:
                    resumedFromInvoiceNumber || previewSnapshot?.invoiceNumber || undefined,
                  category: selectedCategory !== 'all' ? selectedCategory : undefined,
                  path: '/wholesale',
                  title: 'Bulk Order Summary',
                }}
              />
            </div>

            <div aria-live="polite" className="text-xs">
              {invoiceStatusMsg ? (
                <p className="text-emerald-700 font-semibold">{invoiceStatusMsg}</p>
              ) : null}
              {invoiceErrorMsg ? (
                <p role="alert" className="text-red-700 font-semibold">
                  {invoiceErrorMsg}{' '}
                  <button
                    type="button"
                    onClick={handleDownloadInvoice}
                    className="underline font-bold"
                  >
                    Retry
                  </button>
                </p>
              ) : null}
            </div>

            <div className="flex items-start gap-2 text-xs text-steel-600 pt-1 border-t border-brand-50">
              <CheckCircle2 className="h-4 w-4 text-brand-600 shrink-0 mt-0.5" aria-hidden />
              <span>
                Uses your standard checkout with EU shipping, cryptocurrency (-10%), or bank transfer (€100+ minimum order).
              </span>
            </div>
          </GlassPanel>
        </aside>
      </div>

      <EmailInvoiceModal
        isOpen={emailModalOpen}
        onClose={() => setEmailModalOpen(false)}
        defaultEmail={buyer.email || user?.email || ''}
        defaultName={
          buyer.name ||
          profile?.display_name ||
          (typeof user?.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : '')
        }
        copyStoreDefault={Boolean(wholesaleConfig.invoice?.copyStoreDefault)}
        summaryUnits={summary.totalUnits}
        summaryTotal={summary.subtotal}
        onSubmit={handleSendInvoiceEmail}
      />

      <InvoicePreviewModal
        isOpen={previewOpen}
        onClose={() => setPreviewOpen(false)}
        snapshot={previewSnapshot}
        onDownload={handleDownloadInvoice}
        downloading={downloadingInvoice}
      />
    </div>
  );
}
