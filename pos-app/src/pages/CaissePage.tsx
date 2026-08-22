import { useEffect, useRef, useState, useCallback } from 'react';
import { useAuthStore } from '../store/authStore';
import { useCartStore } from '../store/cartStore';
import PaymentModal from '../components/PaymentModal';
import ProductThumb from '../components/ProductThumb';
import Modal from '../components/Modal';
import { useToast, ToastHost } from '../components/Toast';
import { buildReceiptHtml } from '../lib/receipt';
import { computeLine } from '../../shared/calc';
import type { PaymentInput } from '../../shared/types';
import { hasPermission, LARGE_DISCOUNT_THRESHOLD_PCT } from '../../shared/types';
import { DEFAULT_SHORTCUTS, loadShortcuts, type ShortcutMap } from '../lib/shortcuts';
import type { ManagerView } from '../components/ManagerDrawer';
import {
  IconBarcode,
  IconSearch,
  IconUser,
  IconPause,
  IconHistory,
  IconRefund,
  IconTag,
  IconEye,
  IconMoreHorizontal,
  IconX,
  IconStar,
  IconClock,
  IconAlertTriangle,
  IconCart,
  IconWifi,
  IconWifiOff,
  IconLock,
  IconMenu,
  IconTrash,
  IconPlus,
  IconMinus,
} from '../components/icons';

const round3 = (n: number) => Math.max(0, Math.round(n * 1000) / 1000);

interface Register {
  id: number;
  name: string;
}
interface CashSession {
  id: number;
  register_id: number;
  opening_amount: number;
  opened_at?: string;
}

const DISCOUNT_PRESETS = [5, 10, 15, 20];

export default function CaissePage({
  onOpenManagerMenu,
  onNavigate,
}: {
  onOpenManagerMenu: () => void;
  onNavigate?: (v: ManagerView) => void;
}) {
  const user = useAuthStore((s) => s.user)!;
  const cart = useCartStore();
  const [registers, setRegisters] = useState<Register[]>([]);
  const [register, setRegister] = useState<Register | null>(null);
  const [session, setSession] = useState<CashSession | null>(null);
  const [openingAmount, setOpeningAmount] = useState('0');
  const [barcode, setBarcode] = useState('');
  const [query, setQuery] = useState('');
  const [categories, setCategories] = useState<any[]>([]);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [results, setResults] = useState<any[]>([]);
  const [browseTab, setBrowseTab] = useState<'popular' | 'recent'>('popular');
  const [popularProducts, setPopularProducts] = useState<any[]>([]);
  const [recentProducts, setRecentProducts] = useState<any[]>([]);
  const [selectedProductId, setSelectedProductId] = useState<number | null>(null);
  const [showPayment, setShowPayment] = useState(false);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const { toast, show: showToast } = useToast();
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [suspendedList, setSuspendedList] = useState<any[]>([]);
  const [showSuspended, setShowSuspended] = useState(false);
  const [showCustomer, setShowCustomer] = useState(false);
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerResults, setCustomerResults] = useState<any[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<any | null>(null);
  const [showDiscount, setShowDiscount] = useState(false);
  const [discountInput, setDiscountInput] = useState('0');
  const [shortcuts, setShortcuts] = useState<ShortcutMap>(DEFAULT_SHORTCUTS);
  const [priceCheckMode, setPriceCheckMode] = useState(false);
  const [priceCheckProduct, setPriceCheckProduct] = useState<any | null>(null);
  const [notFoundBarcode, setNotFoundBarcode] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [online, setOnline] = useState(() => navigator.onLine);
  const [addedFlash, setAddedFlash] = useState<number | null>(null);
  const [lastRemoved, setLastRemoved] = useState<{ line: any } | null>(null);

  const barcodeRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  useEffect(() => {
    (async () => {
      const regs = await window.api.registers.list();
      setRegisters(regs);
      const reg = regs[0] ?? null;
      setRegister(reg);
      if (reg) {
        const s = await window.api.cash.currentSession(reg.id);
        setSession(s ?? null);
      }
      setCategories(await window.api.categories.list());
      const s = await window.api.settings.get();
      setSettings(s);
      setShortcuts(loadShortcuts(s.shortcuts));
      cart.setPromotions(await window.api.promotions.listActive());
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!session) return;
    (async () => {
      const to = new Date().toISOString();
      const from = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
      const top = await window.api.reports.byProduct(from, to, 10);
      const full = (await Promise.all(top.map((t: any) => window.api.products.getByBarcode(t.sku)))).filter(Boolean);
      setPopularProducts(full);
    })();
  }, [session]);

  const runSearch = useCallback(async (q: string, catId: number | null) => {
    const { rows } = await window.api.products.search({ query: q || undefined, categoryId: catId ?? undefined, limit: 40 });
    setResults(rows);
  }, []);

  useEffect(() => {
    if (!query && !categoryId) {
      setResults([]);
      return;
    }
    const t = setTimeout(() => runSearch(query, categoryId), 180);
    return () => clearTimeout(t);
  }, [query, categoryId, runSearch]);

  useEffect(() => {
    if (!showCustomer) return;
    const t = setTimeout(async () => {
      setCustomerResults(await window.api.customers.list(customerQuery || undefined));
    }, 150);
    return () => clearTimeout(t);
  }, [customerQuery, showCustomer]);

  function pickCustomer(c: any | null) {
    setSelectedCustomer(c);
    cart.setCustomerId(c ? c.id : null, c?.discount_rate ?? 0);
    setShowCustomer(false);
  }

  useEffect(() => {
    if (!showPayment) barcodeRef.current?.focus();
  }, [session, showPayment]);

  function rememberRecent(product: any) {
    setRecentProducts((prev) => [product, ...prev.filter((p) => p.id !== product.id)].slice(0, 10));
  }

  async function handleBarcodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    const code = barcode.trim();
    setBarcode('');
    setNotFoundBarcode(null);
    if (!code) return;
    const product = await window.api.products.getByBarcode(code);
    if (!product) {
      setNotFoundBarcode(code);
      return;
    }
    if (priceCheckMode) {
      setPriceCheckProduct(product);
      return;
    }
    addToCart(product);
  }

  function addToCart(product: any) {
    if (product.status === 'needs_price') {
      showToast(`"${product.name}" n'a pas de prix défini.`, 'error');
      return;
    }
    if (product.stock_qty <= 0) {
      showToast(`"${product.name}" est en rupture de stock.`, 'error');
      return;
    }
    cart.addProduct(product, 1);
    rememberRecent(product);
    setAddedFlash(product.id);
    setTimeout(() => setAddedFlash((id) => (id === product.id ? null : id)), 700);
    barcodeRef.current?.focus();
  }

  function handleTileClick(product: any) {
    if (priceCheckMode) {
      setPriceCheckProduct(product);
      return;
    }
    addToCart(product);
  }

  function removeLine(productId: number) {
    const line = cart.lines.find((l) => l.product_id === productId);
    if (line) setLastRemoved({ line });
    cart.removeLine(productId);
    if (selectedProductId === productId) setSelectedProductId(null);
  }

  function undoRemove() {
    if (!lastRemoved) return;
    cart.addProduct(
      {
        id: lastRemoved.line.product_id,
        sku: lastRemoved.line.sku,
        name: lastRemoved.line.name,
        selling_price: lastRemoved.line.unit_price,
        promo_price: null,
        vat_rate: lastRemoved.line.vat_rate,
        stock_qty: lastRemoved.line.stock_qty,
        display_image_url: lastRemoved.line.image_url,
        primary_category_id: lastRemoved.line.primary_category_id,
        is_weighted: lastRemoved.line.is_weighted,
        unit_label: lastRemoved.line.unit_label,
      },
      lastRemoved.line.qty
    );
    setLastRemoved(null);
  }

  async function suspendSale() {
    if (!register || !session || cart.lines.length === 0) return;
    await window.api.sales.suspend({
      lines: cart.lines,
      user_id: user.id,
      session_id: session.id,
      register_id: register.id,
      customer_id: cart.customerId,
    });
    cart.clear();
    setSelectedCustomer(null);
    setIdempotencyKey(crypto.randomUUID());
    showToast('Vente suspendue.', 'success');
  }

  async function loadSuspended() {
    if (!register) return;
    setSuspendedList(await window.api.sales.listSuspended(register.id));
    setShowSuspended(true);
  }

  async function resumeSale(saleId: number) {
    const lines = await window.api.sales.resume(saleId, user.id);
    cart.loadLines(
      lines.map((l: any) => ({
        product_id: l.product_id,
        sku: l.sku,
        name: l.product_name,
        qty: l.qty,
        unit_price: l.unit_price,
        vat_rate: l.vat_rate,
        line_discount_pct: l.line_discount_pct,
        line_discount_amount: l.line_discount_amount,
        stock_qty: 9999,
      }))
    );
    setShowSuspended(false);
  }

  async function completeSale(payments: PaymentInput[]) {
    if (!register || !session) throw new Error('Session de caisse fermée.');
    const result = await window.api.sales.complete({
      lines: cart.lines,
      payments,
      customer_id: cart.customerId,
      session_id: session.id,
      user_id: user.id,
      register_id: register.id,
      idempotency_key: idempotencyKey,
      overall_discount_pct: cart.overallDiscountPct,
    });
    // The sale is safely recorded at this point — clear the cart and let the
    // payment modal show its own success confirmation. Printing continues in
    // the background so it never blocks that feedback or the next scan.
    cart.clear();
    setSelectedCustomer(null);
    setIdempotencyKey(crypto.randomUUID());

    const html = buildReceiptHtml({
      storeName: settings.store_name ?? 'Mon Supermarché',
      storeAddress: settings.store_address,
      storePhone: settings.store_phone,
      saleNumber: result.sale.sale_number,
      createdAt: new Date(result.sale.completed_at ?? Date.now()).toLocaleString('fr-TN'),
      cashierName: user.full_name,
      registerName: register.name,
      lines: result.lines,
      subtotal: result.sale.subtotal,
      discountTotal: result.sale.discount_total,
      vatTotal: result.sale.vat_total,
      grandTotal: result.sale.grand_total,
      payments: result.payments,
      currency: settings.currency,
      footer: settings.receipt_footer,
    });
    window.api.print.receipt(html).catch(() => showToast('Impression du ticket impossible.', 'error'));
    showToast(`Vente ${result.sale.sale_number} terminée.`, 'success');
  }

  async function switchRegister(regId: number) {
    const reg = registers.find((r) => r.id === regId) ?? null;
    setRegister(reg);
    if (reg) {
      const s = await window.api.cash.currentSession(reg.id);
      setSession(s ?? null);
    }
  }

  async function openSession(e: React.FormEvent) {
    e.preventDefault();
    if (!register) return;
    const amount = parseFloat(openingAmount) || 0;
    const res = await window.api.cash.openSession({ register_id: register.id, user_id: user.id, opening_amount: amount });
    setSession({ id: res.id, register_id: register.id, opening_amount: amount, opened_at: new Date().toISOString() });
  }

  function applyDiscount(pct: number) {
    if (pct > LARGE_DISCOUNT_THRESHOLD_PCT && !hasPermission(user.role, 'sale.discount.large')) {
      showToast('Remise élevée : autorisation manager requise.', 'error');
      return;
    }
    cart.setOverallDiscountPct(pct);
    setShowDiscount(false);
  }

  // Keyboard shortcuts (configurable in Réglages; see src/lib/shortcuts.ts)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const blocking = showPayment || showCustomer || showSuspended || showDiscount || priceCheckProduct || notFoundBarcode;
      if (blocking) {
        if (e.key === shortcuts.cancel) {
          setShowCustomer(false);
          setShowSuspended(false);
          setShowDiscount(false);
          setPriceCheckProduct(null);
          setNotFoundBarcode(null);
        }
        return;
      }
      if (e.key === shortcuts.search) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === shortcuts.customer) {
        e.preventDefault();
        setShowCustomer(true);
      } else if (e.key === shortcuts.payment || e.key === shortcuts.complete) {
        e.preventDefault();
        if (cart.lines.length > 0) setShowPayment(true);
      } else if (e.key === shortcuts.suspend) {
        e.preventDefault();
        suspendSale();
      } else if (e.key === shortcuts.removeLine && selectedProductId != null) {
        e.preventDefault();
        removeLine(selectedProductId);
      } else if (e.key === shortcuts.cancel) {
        if (priceCheckMode) setPriceCheckMode(false);
        barcodeRef.current?.focus();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showPayment, showCustomer, showSuspended, showDiscount, priceCheckProduct, notFoundBarcode, priceCheckMode, selectedProductId, cart.lines, session, register, shortcuts]);

  if (!register) {
    return (
      <div className="h-full flex items-center justify-center text-ink-faint text-sm">Chargement de la caisse…</div>
    );
  }

  const currency = settings.currency ?? 'TND';

  if (!session) {
    return (
      <div className="h-full flex items-center justify-center bg-canvas">
        <form onSubmit={openSession} className="modal-panel w-[420px] p-8">
          <div className="w-11 h-11 rounded-xl bg-brand-600 text-white flex items-center justify-center mb-4">
            <IconLock size={20} />
          </div>
          <h2 className="text-xl font-bold mb-1">Ouverture de caisse</h2>
          <p className="text-sm text-ink-soft mb-5">Comptez le fond de caisse avant de commencer la journée.</p>
          {registers.length > 1 ? (
            <>
              <label className="label">Caisse</label>
              <select value={register.id} onChange={(e) => switchRegister(parseInt(e.target.value))} className="select mb-4">
                {registers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </>
          ) : (
            <div className="badge-neutral mb-4">{register.name}</div>
          )}
          <label className="label">Fond de caisse initial</label>
          <input
            autoFocus
            type="number"
            step="0.001"
            value={openingAmount}
            onChange={(e) => setOpeningAmount(e.target.value)}
            className="input-lg mb-5 tabular-nums"
          />
          <button className="btn-primary btn-xl w-full">Ouvrir la caisse</button>
        </form>
      </div>
    );
  }

  const suspendedCount = suspendedList.length;
  const rightPanelProducts = query || categoryId ? results : browseTab === 'popular' ? popularProducts : recentProducts;
  const showingBrowseTabs = !query && !categoryId;

  return (
    <div className="h-full flex flex-col min-h-0">
      {/* ---------- HEADER ---------- */}
      <header className="h-14 shrink-0 border-b border-line bg-surface flex items-center justify-between pl-2 pr-4 gap-4 z-20">
        <div className="flex items-center gap-2 min-w-0">
          <button onClick={onOpenManagerMenu} className="btn-ghost btn-sm !px-2" title="Menu">
            <IconMenu size={17} />
          </button>
          <div className="min-w-0">
            <div className="text-sm font-bold text-ink truncate leading-tight">{settings.store_name ?? 'Mon Supermarché'}</div>
            <div className="text-[11px] text-ink-faint leading-tight">{register.name}</div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {priceCheckMode && (
            <span className="badge-warn">
              <IconEye size={12} /> Vérification de prix
            </span>
          )}
          <span className="badge-success">
            <span className="badge-dot bg-emerald-500" /> Session ouverte
          </span>
          <span className={online ? 'badge-neutral' : 'badge-warn'} title={online ? 'Connecté (réseau non requis)' : 'Hors ligne — la caisse fonctionne normalement'}>
            {online ? <IconWifi size={12} /> : <IconWifiOff size={12} />}
            {online ? 'En ligne' : 'Hors ligne'}
          </span>
          <span className="text-xs text-ink-soft tabular-nums hidden md:inline">
            {now.toLocaleDateString('fr-TN', { day: '2-digit', month: 'short' })} · {now.toLocaleTimeString('fr-TN', { hour: '2-digit', minute: '2-digit' })}
          </span>
          <div className="w-px h-5 bg-line mx-1" />
          <div className="w-8 h-8 rounded-lg bg-surface-alt flex items-center justify-center text-[11px] font-bold text-ink-soft" title={user.full_name}>
            {user.full_name
              .split(' ')
              .map((p) => p[0])
              .slice(0, 2)
              .join('')
              .toUpperCase()}
          </div>
        </div>
      </header>

      {/* ---------- WORKSPACE ---------- */}
      <div className="flex-1 flex min-h-0">
        {/* LEFT: basket ~65% */}
        <section className="flex-1 min-w-0 flex flex-col p-4 gap-3">
          <div className="flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <h1 className="text-base font-bold flex items-center gap-2">
                <IconCart size={18} className="text-ink-soft" />
                Panier
              </h1>
              {cart.lines.length > 0 && <span className="badge-brand">{cart.lines.length} article{cart.lines.length > 1 ? 's' : ''}</span>}
            </div>
            {cart.lines.length > 0 && (
              <button
                onClick={() => {
                  cart.clear();
                  setSelectedCustomer(null);
                  setIdempotencyKey(crypto.randomUUID());
                }}
                className="btn-ghost btn-xs !text-red-600 dark:!text-red-400"
              >
                <IconTrash size={13} /> Vider
              </button>
            )}
          </div>

          <div className="flex-1 min-h-0 card overflow-hidden flex flex-col">
            {cart.lines.length === 0 ? (
              <div className="empty-state h-full justify-center">
                <div className="w-14 h-14 rounded-2xl bg-surface-alt flex items-center justify-center text-ink-faint">
                  <IconBarcode size={26} />
                </div>
                <div>
                  <div className="text-base font-semibold text-ink">Prêt pour l'encaissement</div>
                  <div className="text-sm text-ink-soft mt-0.5">Scannez un code-barres ou recherchez un produit pour commencer</div>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-ink-faint mt-1">
                  <span>
                    <kbd className="px-1.5 py-0.5 rounded border border-line bg-surface-alt font-mono">{shortcuts.search}</kbd> Recherche
                  </span>
                  <span>
                    <kbd className="px-1.5 py-0.5 rounded border border-line bg-surface-alt font-mono">{shortcuts.customer}</kbd> Client
                  </span>
                  <span>
                    <kbd className="px-1.5 py-0.5 rounded border border-line bg-surface-alt font-mono">{shortcuts.payment}</kbd> Paiement
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto scrollbar-thin divide-y divide-line">
                {cart.lines.map((l) => {
                  const computed = computeLine(l);
                  const totalDiscountPct = l.qty * l.unit_price > 0 ? (computed.discount / (l.qty * l.unit_price)) * 100 : 0;
                  return (
                    <div
                      key={l.product_id}
                      onClick={() => setSelectedProductId(l.product_id)}
                      className={`group flex items-center gap-3 px-3.5 py-3 cursor-pointer transition-colors ${
                        selectedProductId === l.product_id ? 'bg-brand-500/[0.07] border-l-[3px] border-brand-600 pl-[11px]' : 'border-l-[3px] border-transparent hover:bg-surface-alt/60'
                      } ${addedFlash === l.product_id ? 'animate-flash-row' : ''}`}
                    >
                      <div className="w-12 h-12 rounded-lg overflow-hidden bg-surface-alt border border-line shrink-0">
                        <ProductThumb src={l.image_url} alt={l.name} />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-ink truncate">{l.name}</div>
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          <span className="text-[11px] text-ink-faint font-mono">{l.sku}</span>
                          {l.promo_label && (
                            <span className="badge-success !px-1.5">
                              <IconTag size={10} /> {l.promo_label}
                            </span>
                          )}
                          {totalDiscountPct > 0.01 && !l.promo_label && <span className="badge-warn !px-1.5">-{totalDiscountPct.toFixed(0)}%</span>}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => cart.setQty(l.product_id, round3(l.qty - (l.is_weighted ? 0.1 : 1)))}
                          className="w-8 h-8 rounded-lg bg-surface-alt hover:bg-line-strong/40 flex items-center justify-center text-ink-soft"
                        >
                          <IconMinus size={14} />
                        </button>
                        <input
                          type="number"
                          step={l.is_weighted ? 0.001 : 1}
                          value={l.qty}
                          onChange={(e) => cart.setQty(l.product_id, parseFloat(e.target.value) || 0)}
                          className="w-14 h-8 text-center text-sm font-semibold border border-line rounded-lg bg-surface tabular-nums"
                        />
                        <button
                          onClick={() => cart.setQty(l.product_id, round3(l.qty + (l.is_weighted ? 0.1 : 1)))}
                          className="w-8 h-8 rounded-lg bg-surface-alt hover:bg-line-strong/40 flex items-center justify-center text-ink-soft"
                        >
                          <IconPlus size={14} />
                        </button>
                        {l.is_weighted && <span className="text-[10px] text-ink-faint ml-0.5 w-6">{l.unit_label}</span>}
                      </div>

                      <div className="w-20 text-right text-sm text-ink-soft tabular-nums shrink-0">{l.unit_price.toFixed(3)}</div>

                      <div className="w-24 text-right shrink-0" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="number"
                          value={l.line_discount_pct}
                          onChange={(e) => cart.setLineDiscountPct(l.product_id, parseFloat(e.target.value) || 0)}
                          className="w-14 text-right text-xs border border-line rounded px-1 py-1 bg-surface tabular-nums"
                          title="Remise ligne (%)"
                        />
                        <span className="text-[10px] text-ink-faint">%</span>
                      </div>

                      <div className="w-24 text-right text-sm font-bold text-ink tabular-nums shrink-0">{computed.net.toFixed(3)}</div>

                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          removeLine(l.product_id);
                        }}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-ink-faint hover:text-red-600 hover:bg-red-500/10 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
                      >
                        <IconX size={15} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* RIGHT: scan / search / actions / total ~35% */}
        <section className="w-[440px] shrink-0 border-l border-line bg-surface flex flex-col min-h-0">
          <div className="p-4 pb-3 shrink-0 space-y-3">
            <form onSubmit={handleBarcodeSubmit} className="relative">
              <IconBarcode size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none" />
              <input
                ref={barcodeRef}
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                onBlur={(e) => {
                  // Only reclaim focus when it wasn't deliberately moved somewhere
                  // else (e.relatedTarget is the element the user actually clicked/
                  // tabbed into — e.g. the search box). Refocusing unconditionally
                  // here was fighting the user every time they clicked another field.
                  if (e.relatedTarget) return;
                  setTimeout(() => !showPayment && !showSuspended && !showCustomer && barcodeRef.current?.focus(), 50);
                }}
                className={`input-lg !pl-11 font-mono ${priceCheckMode ? '!border-amber-400 !ring-amber-400/25' : ''}`}
                placeholder="Scanner un code-barres…"
              />
            </form>

            <div className="relative">
              <IconSearch size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="input !pl-10"
                placeholder={`Rechercher un produit… (${shortcuts.search})`}
              />
            </div>

            {/* Quick action bar */}
            <div className="flex flex-wrap gap-1.5">
              <ActionPill icon={IconTag} label="Remise" onClick={() => setShowDiscount(true)} active={cart.overallDiscountPct > 0} />
              <ActionPill icon={IconUser} label={selectedCustomer ? selectedCustomer.full_name.split(' ')[0] : 'Client'} onClick={() => setShowCustomer(true)} active={!!selectedCustomer} />
              <ActionPill icon={IconPause} label="Suspendre" onClick={suspendSale} disabled={cart.lines.length === 0} />
              <ActionPill icon={IconHistory} label="Reprendre" onClick={loadSuspended} badge={suspendedCount || undefined} />
              <ActionPill icon={IconRefund} label="Retour" onClick={() => onNavigate?.('sales')} />
              <ActionPill
                icon={IconEye}
                label="Vérif. prix"
                onClick={() => {
                  setPriceCheckMode((v) => !v);
                  barcodeRef.current?.focus();
                }}
                active={priceCheckMode}
              />
              <ActionPill icon={IconMoreHorizontal} label="Plus" onClick={onOpenManagerMenu} />
            </div>
          </div>

          {/* Category chips + product picker */}
          <div className="px-4 shrink-0">
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-thin pb-2">
              {showingBrowseTabs ? (
                <>
                  <TabChip active={browseTab === 'popular'} onClick={() => setBrowseTab('popular')} icon={IconStar} label="Populaires" />
                  <TabChip active={browseTab === 'recent'} onClick={() => setBrowseTab('recent')} icon={IconClock} label="Récents" />
                  <span className="w-px h-4 bg-line mx-1 shrink-0" />
                </>
              ) : null}
              <button
                onClick={() => setCategoryId(null)}
                className={`shrink-0 text-xs px-2.5 py-1.5 rounded-full font-medium transition-colors ${categoryId === null ? 'bg-brand-600 text-white' : 'bg-surface-alt text-ink-soft hover:text-ink'}`}
              >
                Toutes catégories
              </button>
              {categories
                .filter((c) => !c.parent_id)
                .slice(0, 10)
                .map((c) => (
                  <button
                    key={c.id}
                    onClick={() => setCategoryId(c.id)}
                    className={`shrink-0 text-xs px-2.5 py-1.5 rounded-full font-medium transition-colors ${categoryId === c.id ? 'bg-brand-600 text-white' : 'bg-surface-alt text-ink-soft hover:text-ink'}`}
                  >
                    {c.name}
                  </button>
                ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto scrollbar-thin px-4 pb-3 min-h-0">
            {rightPanelProducts.length === 0 ? (
              <div className="empty-state py-10">
                <div className="w-11 h-11 rounded-xl bg-surface-alt flex items-center justify-center text-ink-faint">
                  <IconSearch size={20} />
                </div>
                <p className="text-sm text-ink-soft">
                  {query || categoryId ? 'Aucun produit trouvé.' : browseTab === 'popular' ? 'Pas encore de ventes récentes.' : 'Aucun produit récent — commencez à scanner.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {rightPanelProducts.map((p) => {
                  const disabled = p.status === 'needs_price' || p.stock_qty <= 0;
                  const lowStock = p.stock_qty > 0 && p.stock_qty <= p.min_stock;
                  return (
                    <button
                      key={p.id}
                      onClick={() => handleTileClick(p)}
                      disabled={disabled && !priceCheckMode}
                      className="text-left rounded-xl border border-line hover:border-brand-400 hover:shadow-xs bg-surface overflow-hidden disabled:opacity-40 transition flex flex-col active:scale-[.98]"
                    >
                      <div className="aspect-[4/3] bg-surface-alt overflow-hidden">
                        <ProductThumb src={p.display_image_url} alt={p.name} />
                      </div>
                      <div className="p-2">
                        <div className="text-xs font-medium leading-tight line-clamp-2 min-h-[2rem] text-ink">{p.name}</div>
                        <div className="flex items-center justify-between mt-1.5">
                          <span className="text-sm font-extrabold text-ink tabular-nums">{(p.promo_price ?? p.selling_price).toFixed(3)}</span>
                          <span className={disabled ? 'badge-danger !px-1.5' : lowStock ? 'badge-warn !px-1.5' : 'badge-success !px-1.5'}>
                            {disabled ? 'Rupture' : lowStock ? p.stock_qty : 'Stock'}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* TOTAL + PAY — dominant */}
          <div className="border-t border-line p-4 shrink-0 bg-surface-alt/40">
            <div className="flex justify-between text-xs text-ink-soft mb-1">
              <span>Sous-total</span>
              <span className="tabular-nums">{cart.totals.subtotal.toFixed(3)}</span>
            </div>
            {cart.totals.discountTotal > 0 && (
              <div className="flex justify-between text-xs text-emerald-600 dark:text-emerald-400 mb-1">
                <span>Remise{cart.overallDiscountPct > 0 ? ` (-${cart.overallDiscountPct}%)` : ''}</span>
                <span className="tabular-nums">-{cart.totals.discountTotal.toFixed(3)}</span>
              </div>
            )}
            <div className="flex justify-between text-xs text-ink-faint mb-2.5">
              <span>dont TVA</span>
              <span className="tabular-nums">{cart.totals.vatTotal.toFixed(3)}</span>
            </div>
            <div className="flex items-end justify-between mb-3">
              <span className="text-sm font-bold text-ink-soft uppercase tracking-wide">Total</span>
              <span className="text-4xl font-extrabold text-ink tabular-nums leading-none">
                {cart.totals.grandTotal.toFixed(3)} <span className="text-lg font-bold text-ink-soft">{currency}</span>
              </span>
            </div>
            <button
              onClick={() => cart.lines.length > 0 && setShowPayment(true)}
              disabled={cart.lines.length === 0}
              className="btn-success btn-xl w-full"
            >
              Encaisser · {shortcuts.payment}
            </button>
          </div>
        </section>
      </div>

      {showPayment && <PaymentModal grandTotal={cart.totals.grandTotal} currency={currency} onCancel={() => setShowPayment(false)} onConfirm={completeSale} />}

      {showSuspended && (
        <Modal title="Ventes suspendues" subtitle={`${suspendedCount} en attente`} onClose={() => setShowSuspended(false)} width="w-[480px]">
          {suspendedList.length === 0 ? (
            <div className="empty-state py-8">
              <IconPause size={28} className="text-ink-faint" />
              <p className="text-sm text-ink-soft">Aucune vente suspendue.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {suspendedList.map((s) => (
                <button key={s.id} onClick={() => resumeSale(s.id)} className="w-full text-left px-4 py-3 border border-line rounded-xl hover:border-brand-400 hover:bg-surface-alt flex justify-between items-center transition-colors">
                  <div>
                    <div className="text-sm font-semibold">{s.sale_number}</div>
                    <div className="text-xs text-ink-faint">{new Date(s.created_at).toLocaleString('fr-TN')}</div>
                  </div>
                  <span className="text-base font-bold tabular-nums">
                    {s.grand_total.toFixed(3)} {currency}
                  </span>
                </button>
              ))}
            </div>
          )}
        </Modal>
      )}

      {showCustomer && (
        <Modal title="Client de la vente" subtitle={`Raccourci ${shortcuts.customer}`} onClose={() => setShowCustomer(false)} width="w-[440px]">
          <div className="relative mb-3">
            <IconSearch size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none" />
            <input autoFocus value={customerQuery} onChange={(e) => setCustomerQuery(e.target.value)} placeholder="Nom ou téléphone…" className="input !pl-9" />
          </div>
          <button onClick={() => pickCustomer(null)} className="w-full text-left px-3.5 py-2.5 rounded-lg hover:bg-surface-alt border border-line mb-2 text-sm text-ink-soft">
            Vente sans client
          </button>
          <div className="space-y-1">
            {customerResults.map((c) => (
              <button key={c.id} onClick={() => pickCustomer(c)} className="w-full text-left px-3.5 py-2.5 rounded-lg hover:bg-brand-500/[0.06] border border-line flex items-center justify-between">
                <div>
                  <div className="text-sm font-medium">{c.full_name}</div>
                  <div className="text-xs text-ink-faint">{c.phone}</div>
                </div>
                {c.discount_rate > 0 && <span className="badge-brand">-{c.discount_rate}%</span>}
              </button>
            ))}
            {customerResults.length === 0 && <p className="text-sm text-ink-faint px-1 py-4 text-center">Aucun client trouvé.</p>}
          </div>
        </Modal>
      )}

      {showDiscount && (
        <Modal title="Remise globale" onClose={() => setShowDiscount(false)} width="w-96">
          <div className="grid grid-cols-4 gap-2 mb-4">
            {DISCOUNT_PRESETS.map((p) => (
              <button key={p} onClick={() => applyDiscount(p)} className="btn-secondary btn-md !py-3">
                {p}%
              </button>
            ))}
          </div>
          <label className="label">Pourcentage personnalisé</label>
          <div className="flex gap-2">
            <input type="number" value={discountInput} onChange={(e) => setDiscountInput(e.target.value)} className="input-lg tabular-nums" />
            <button onClick={() => applyDiscount(parseFloat(discountInput) || 0)} className="btn-primary btn-lg shrink-0">
              Appliquer
            </button>
          </div>
          {cart.overallDiscountPct > 0 && (
            <button onClick={() => applyDiscount(0)} className="btn-ghost btn-sm mt-3 !text-red-600 dark:!text-red-400">
              Retirer la remise ({cart.overallDiscountPct}%)
            </button>
          )}
        </Modal>
      )}

      {priceCheckProduct && (
        <Modal title="Vérification de prix" onClose={() => setPriceCheckProduct(null)} width="w-96">
          <div className="flex gap-3 mb-4">
            <div className="w-20 h-20 rounded-xl overflow-hidden bg-surface-alt border border-line shrink-0">
              <ProductThumb src={priceCheckProduct.display_image_url} alt={priceCheckProduct.name} />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-ink leading-snug">{priceCheckProduct.name}</div>
              <div className="text-xs text-ink-faint font-mono mt-1">{priceCheckProduct.sku}</div>
              {priceCheckProduct.is_weighted ? <div className="text-xs text-ink-soft mt-0.5">Vendu au {priceCheckProduct.unit_label}</div> : null}
            </div>
          </div>
          <div className="flex items-end justify-between border-t border-line pt-3 mb-2">
            <span className="text-sm font-semibold text-ink-soft">Prix</span>
            <span className="text-3xl font-extrabold text-ink tabular-nums">
              {(priceCheckProduct.promo_price ?? priceCheckProduct.selling_price).toFixed(3)} <span className="text-base text-ink-soft">{currency}</span>
            </span>
          </div>
          {priceCheckProduct.promo_price && (
            <div className="flex justify-between text-xs text-ink-faint mb-2">
              <span>Prix normal</span>
              <span className="line-through">{priceCheckProduct.selling_price.toFixed(3)}</span>
            </div>
          )}
          <div className="flex justify-between text-sm mt-2">
            <span className="text-ink-soft">Stock disponible</span>
            <span className={priceCheckProduct.stock_qty > priceCheckProduct.min_stock ? 'font-semibold text-emerald-600 dark:text-emerald-400' : 'font-semibold text-amber-600 dark:text-amber-400'}>
              {priceCheckProduct.stock_qty} {priceCheckProduct.unit_label}
            </span>
          </div>
          <button
            onClick={() => {
              addToCart(priceCheckProduct);
              setPriceCheckProduct(null);
              setPriceCheckMode(false);
            }}
            className="btn-primary btn-lg w-full mt-4"
          >
            Ajouter au panier
          </button>
        </Modal>
      )}

      {notFoundBarcode && (
        <Modal title="Produit introuvable" onClose={() => setNotFoundBarcode(null)} width="w-96">
          <div className="empty-state py-2">
            <div className="w-12 h-12 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <IconAlertTriangle size={22} />
            </div>
            <div>
              <p className="text-sm text-ink">Aucun produit ne correspond à ce code-barres.</p>
              <p className="text-xs font-mono text-ink-faint mt-1">{notFoundBarcode}</p>
            </div>
          </div>
          <div className="flex gap-2 mt-2">
            <button
              onClick={() => {
                setNotFoundBarcode(null);
                setQuery(notFoundBarcode);
                searchRef.current?.focus();
              }}
              className="btn-secondary btn-md flex-1"
            >
              Rechercher
            </button>
            <button onClick={() => setNotFoundBarcode(null)} className="btn-primary btn-md flex-1">
              Fermer
            </button>
          </div>
        </Modal>
      )}

      {lastRemoved && (
        <div className="fixed bottom-6 right-6 z-[65] animate-toast-in">
          <div className="flex items-center gap-3 bg-surface-raised border border-line rounded-xl shadow-float px-4 py-3">
            <span className="text-sm text-ink">"{lastRemoved.line.name}" retiré</span>
            <button
              onClick={undoRemove}
              className="text-sm font-semibold text-brand-600 dark:text-brand-400 hover:underline"
            >
              Annuler
            </button>
            <button onClick={() => setLastRemoved(null)} className="text-ink-faint hover:text-ink">
              <IconX size={14} />
            </button>
          </div>
        </div>
      )}

      <ToastHost toast={toast} />
    </div>
  );
}

function ActionPill({
  icon: Icon,
  label,
  onClick,
  active,
  disabled,
  badge,
}: {
  icon: (p: any) => JSX.Element;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  badge?: number;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`relative flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors disabled:opacity-40 ${
        active ? 'bg-brand-600 text-white' : 'bg-surface-alt text-ink-soft hover:bg-line-strong/40 hover:text-ink'
      }`}
    >
      <Icon size={14} />
      {label}
      {!!badge && (
        <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">{badge}</span>
      )}
    </button>
  );
}

function TabChip({ icon: Icon, label, active, onClick }: { icon: (p: any) => JSX.Element; label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`shrink-0 flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-full font-medium transition-colors ${
        active ? 'bg-ink text-canvas' : 'bg-surface-alt text-ink-soft hover:text-ink'
      }`}
    >
      <Icon size={12} />
      {label}
    </button>
  );
}
