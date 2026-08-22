import { useEffect, useRef, useState } from 'react';
import { useAuthStore } from '../store/authStore';
import Modal from '../components/Modal';
import ProductThumb from '../components/ProductThumb';
import { useToast, ToastHost } from '../components/Toast';
import { IconSearch, IconAlertTriangle, IconPackage, IconAlertCircle, IconClipboard, IconChevronRight, IconGrid } from '../components/icons';

interface CategoryTile {
  id: number;
  name: string;
  product_count: number;
  child_count: number;
  display_image_url: string | null;
}

const BROWSE_PAGE_SIZE = 24;

export default function InventoryPage() {
  const user = useAuthStore((s) => s.user)!;
  const [lowStock, setLowStock] = useState<any[]>([]);
  const [outOfStock, setOutOfStock] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [adjusting, setAdjusting] = useState<any | null>(null);
  const [mode, setMode] = useState<'adjust' | 'count'>('adjust');
  const [delta, setDelta] = useState('0');
  const [countedQty, setCountedQty] = useState('0');
  const [reason, setReason] = useState('');
  const [movements, setMovements] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const { toast, show: showToast } = useToast();

  // Category browser: click through department -> subcategory image tiles,
  // then land on a product grid, so finding a product doesn't require
  // knowing its name/SKU up front.
  const [stack, setStack] = useState<CategoryTile[]>([]);
  const [tiles, setTiles] = useState<CategoryTile[]>([]);
  const [browseMode, setBrowseMode] = useState<'categories' | 'products'>('categories');
  const [browseProducts, setBrowseProducts] = useState<any[]>([]);
  const [browseTotal, setBrowseTotal] = useState(0);
  const [browsePage, setBrowsePage] = useState(0);
  const [browseQuery, setBrowseQuery] = useState('');
  const [browseLoading, setBrowseLoading] = useState(false);
  const browseSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function load() {
    setLowStock(await window.api.inventory.lowStock());
    setOutOfStock(await window.api.inventory.outOfStock());
  }

  useEffect(() => {
    load();
    loadTiles(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      return;
    }
    const t = setTimeout(async () => {
      const { rows } = await window.api.products.search({ query: searchQuery, limit: 15 });
      setSearchResults(rows);
    }, 200);
    return () => clearTimeout(t);
  }, [searchQuery]);

  async function loadTiles(parentId: number | null) {
    setBrowseLoading(true);
    setBrowseMode('categories');
    setTiles(await window.api.categories.browse(parentId));
    setBrowseLoading(false);
  }

  async function loadProducts(categoryId: number, page: number, query: string) {
    setBrowseLoading(true);
    setBrowseMode('products');
    setBrowsePage(page);
    const { rows, total } = await window.api.products.search({ categoryId, query: query || undefined, limit: BROWSE_PAGE_SIZE, offset: page * BROWSE_PAGE_SIZE });
    setBrowseProducts(rows);
    setBrowseTotal(total);
    setBrowseLoading(false);
  }

  function openTile(tile: CategoryTile) {
    if (tile.child_count > 0) {
      setStack([...stack, tile]);
      loadTiles(tile.id);
    } else {
      setStack([...stack, tile]);
      setBrowseQuery('');
      loadProducts(tile.id, 0, '');
    }
  }

  function viewAllProductsHere() {
    const current = stack[stack.length - 1];
    if (!current) return;
    setBrowseQuery('');
    loadProducts(current.id, 0, '');
  }

  function goToBreadcrumb(index: number) {
    if (index < 0) {
      setStack([]);
      loadTiles(null);
      return;
    }
    const newStack = stack.slice(0, index + 1);
    setStack(newStack);
    loadTiles(newStack[newStack.length - 1].id);
  }

  function onBrowseSearch(q: string) {
    setBrowseQuery(q);
    const current = stack[stack.length - 1];
    if (!current) return;
    if (browseSearchTimer.current) clearTimeout(browseSearchTimer.current);
    browseSearchTimer.current = setTimeout(() => loadProducts(current.id, 0, q), 200);
  }

  async function openAdjust(p: any) {
    setAdjusting(p);
    setMode('adjust');
    setDelta('0');
    setCountedQty(String(p.stock_qty));
    setReason('');
    setMovements(await window.api.inventory.movements(p.id, 20));
  }

  async function applyAdjust() {
    setError(null);
    try {
      if (mode === 'count') {
        await window.api.inventory.count({ product_id: adjusting.id, counted_qty: parseFloat(countedQty) || 0, user_id: user.id });
      } else {
        await window.api.inventory.adjust({ product_id: adjusting.id, delta: parseFloat(delta), reason, user_id: user.id });
      }
      setAdjusting(null);
      load();
      showToast('Stock mis à jour.', 'success');
    } catch (e: any) {
      setError(e.message);
    }
  }

  return (
    <div className="h-full p-6 overflow-y-auto scrollbar-thin">
      <h1 className="text-xl font-bold mb-4">Stock</h1>

      <div className="card p-4 mb-4">
        <h2 className="font-bold text-sm mb-2.5">Rechercher un produit (ajustement / comptage)</h2>
        <div className="relative mb-2">
          <IconSearch size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none" />
          <input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Nom, SKU, code-barres…" className="input !pl-9" />
        </div>
        {searchResults.length > 0 && (
          <div className="space-y-1 max-h-48 overflow-y-auto scrollbar-thin">
            {searchResults.map((p) => (
              <button
                key={p.id}
                onClick={() => {
                  openAdjust(p);
                  setSearchQuery('');
                }}
                className="w-full text-left flex justify-between px-3 py-2 rounded-lg hover:bg-surface-alt border border-line"
              >
                <span>{p.name}</span>
                <span className="text-ink-soft tabular-nums">
                  {p.stock_qty} {p.unit_label}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="card p-4 mb-4">
        <h2 className="font-bold text-sm flex items-center gap-2 mb-3">
          <IconGrid size={15} /> Parcourir par catégorie
        </h2>

        <div className="flex items-center gap-1.5 text-xs mb-3 flex-wrap">
          <button onClick={() => goToBreadcrumb(-1)} className={stack.length === 0 ? 'font-bold text-ink' : 'text-brand-600 dark:text-brand-400 hover:underline'}>
            Catégories
          </button>
          {stack.map((c, i) => (
            <span key={c.id} className="flex items-center gap-1.5">
              <IconChevronRight size={12} className="text-ink-faint" />
              <button
                onClick={() => goToBreadcrumb(i)}
                className={i === stack.length - 1 && browseMode === 'categories' ? 'font-bold text-ink' : 'text-brand-600 dark:text-brand-400 hover:underline'}
              >
                {c.name}
              </button>
            </span>
          ))}
          {browseMode === 'products' && stack.length > 0 && (
            <span className="flex items-center gap-1.5">
              <IconChevronRight size={12} className="text-ink-faint" />
              <span className="font-bold text-ink">Produits</span>
            </span>
          )}
        </div>

        {browseLoading ? (
          <div className="grid grid-cols-4 gap-3">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="skeleton aspect-square rounded-lg" />
            ))}
          </div>
        ) : browseMode === 'categories' ? (
          <div className="grid grid-cols-4 md:grid-cols-6 gap-3">
            {stack.length > 0 && (
              <button onClick={viewAllProductsHere} className="rounded-lg border border-dashed border-line-strong flex flex-col hover:bg-surface-alt text-left">
                <div className="aspect-square shrink-0 flex items-center justify-center">
                  <IconPackage size={22} className="text-ink-faint" />
                </div>
                <div className="px-2 py-1.5 flex-1 flex flex-col justify-between min-h-[46px]">
                  <div className="text-[11px] font-semibold leading-tight">Tous les produits</div>
                  <div className="text-[10px] text-ink-faint mt-1">{stack[stack.length - 1].product_count} produits</div>
                </div>
              </button>
            )}
            {tiles.map((c) => (
              <button
                key={c.id}
                onClick={() => openTile(c)}
                title={c.name}
                className="rounded-lg border border-line overflow-hidden flex flex-col hover:border-brand-500 transition-colors group text-left"
              >
                <div className="aspect-square shrink-0 bg-surface-alt overflow-hidden">
                  <ProductThumb src={c.display_image_url} alt={c.name} className="group-hover:scale-105 transition-transform" />
                </div>
                <div className="px-2 py-1.5 flex-1 flex flex-col justify-between min-h-[46px]">
                  <div className="text-[11px] font-semibold leading-tight line-clamp-2">{c.name}</div>
                  <div className="text-[10px] text-ink-faint mt-1">{c.product_count} produits</div>
                </div>
              </button>
            ))}
            {tiles.length === 0 && stack.length === 0 && <p className="text-sm text-ink-faint py-4 col-span-full text-center">Aucune catégorie.</p>}
          </div>
        ) : (
          <>
            <div className="relative mb-3">
              <IconSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none" />
              <input
                value={browseQuery}
                onChange={(e) => onBrowseSearch(e.target.value)}
                placeholder="Filtrer dans cette catégorie…"
                className="input !pl-8 !py-1.5 text-sm"
              />
            </div>
            <div className="grid grid-cols-4 md:grid-cols-6 gap-3 mb-3">
              {browseProducts.map((p) => (
                <button
                  key={p.id}
                  onClick={() => openAdjust(p)}
                  title={p.name}
                  className="rounded-lg border border-line overflow-hidden flex flex-col hover:border-brand-500 transition-colors group text-left"
                >
                  <div className="aspect-square shrink-0 bg-surface-alt overflow-hidden">
                    <ProductThumb src={p.display_image_url} alt={p.name} className="group-hover:scale-105 transition-transform" />
                  </div>
                  <div className="px-2 py-1.5 flex-1 flex flex-col justify-between min-h-[46px]">
                    <div className="text-[11px] font-semibold leading-tight line-clamp-2">{p.name}</div>
                    <div className={`text-[10px] tabular-nums mt-1 ${p.stock_qty <= p.min_stock ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-ink-faint'}`}>
                      Stock: {p.stock_qty}
                    </div>
                  </div>
                </button>
              ))}
              {browseProducts.length === 0 && <p className="text-sm text-ink-faint py-4 col-span-full text-center">Aucun produit.</p>}
            </div>
            {browseTotal > BROWSE_PAGE_SIZE && (
              <div className="flex justify-between items-center text-xs">
                <span className="text-ink-soft">
                  Page {browsePage + 1} / {Math.max(1, Math.ceil(browseTotal / BROWSE_PAGE_SIZE))}
                </span>
                <div className="flex gap-2">
                  <button
                    disabled={browsePage === 0}
                    onClick={() => loadProducts(stack[stack.length - 1].id, browsePage - 1, browseQuery)}
                    className="btn-secondary btn-xs"
                  >
                    ← Précédent
                  </button>
                  <button
                    disabled={(browsePage + 1) * BROWSE_PAGE_SIZE >= browseTotal}
                    onClick={() => loadProducts(stack[stack.length - 1].id, browsePage + 1, browseQuery)}
                    className="btn-secondary btn-xs"
                  >
                    Suivant →
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <div className="grid grid-cols-2 gap-4">
        <section className="card p-4">
          <h2 className="font-bold text-sm flex items-center gap-2 mb-3 text-amber-700 dark:text-amber-400">
            <IconAlertTriangle size={16} /> Stock bas ({lowStock.length})
          </h2>
          <div className="space-y-1 max-h-[55vh] overflow-y-auto scrollbar-thin">
            {lowStock.map((p) => (
              <button key={p.id} onClick={() => openAdjust(p)} className="w-full text-left flex justify-between px-3 py-2 rounded-lg hover:bg-amber-500/10 border border-line">
                <span className="truncate">{p.name}</span>
                <span className="font-semibold tabular-nums shrink-0 ml-2">
                  {p.stock_qty} / {p.min_stock}
                </span>
              </button>
            ))}
            {lowStock.length === 0 && <p className="text-sm text-ink-faint py-4 text-center">Aucun produit en stock bas.</p>}
          </div>
        </section>

        <section className="card p-4">
          <h2 className="font-bold text-sm flex items-center gap-2 mb-3 text-red-700 dark:text-red-400">
            <IconPackage size={16} /> Rupture de stock ({outOfStock.length})
          </h2>
          <div className="space-y-1 max-h-[55vh] overflow-y-auto scrollbar-thin">
            {outOfStock.map((p) => (
              <button key={p.id} onClick={() => openAdjust(p)} className="w-full text-left flex justify-between px-3 py-2 rounded-lg hover:bg-red-500/10 border border-line">
                <span className="truncate">{p.name}</span>
              </button>
            ))}
            {outOfStock.length === 0 && <p className="text-sm text-ink-faint py-4 text-center">Aucune rupture de stock.</p>}
          </div>
        </section>
      </div>

      {adjusting && (
        <Modal title={adjusting.name} subtitle={`Stock actuel : ${adjusting.stock_qty}`} onClose={() => setAdjusting(null)} width="w-[460px]">
          <div className="flex gap-2 mb-4">
            <button onClick={() => setMode('adjust')} className={mode === 'adjust' ? 'btn-primary btn-sm flex-1' : 'btn-secondary btn-sm flex-1'}>
              Ajustement (+/-)
            </button>
            <button onClick={() => setMode('count')} className={mode === 'count' ? 'btn-primary btn-sm flex-1' : 'btn-secondary btn-sm flex-1'}>
              <IconClipboard size={14} /> Comptage
            </button>
          </div>
          {mode === 'adjust' ? (
            <>
              <label className="label">Ajustement (+/-)</label>
              <input type="number" className="input mb-3 tabular-nums" value={delta} onChange={(e) => setDelta(e.target.value)} />
              <label className="label">Motif</label>
              <input className="input mb-4" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Casse, péremption, réception..." />
            </>
          ) : (
            <>
              <label className="label">Quantité comptée (remplace le stock actuel)</label>
              <input type="number" step="0.001" className="input-lg mb-4 tabular-nums" value={countedQty} onChange={(e) => setCountedQty(e.target.value)} />
            </>
          )}
          {error && (
            <p className="text-xs text-red-600 dark:text-red-400 mb-3 flex items-center gap-1.5">
              <IconAlertCircle size={13} /> {error}
            </p>
          )}
          <div className="flex gap-2 mb-5">
            <button onClick={() => setAdjusting(null)} className="btn-secondary btn-md flex-1">
              Annuler
            </button>
            <button onClick={applyAdjust} className="btn-primary btn-md flex-1">
              Appliquer
            </button>
          </div>
          <h3 className="label mb-2">Historique</h3>
          <div className="max-h-40 overflow-y-auto scrollbar-thin text-xs space-y-1">
            {movements.map((m) => (
              <div key={m.id} className="flex justify-between border-t border-line py-1.5">
                <span className="text-ink-soft">
                  {m.type} {m.notes ? `— ${m.notes}` : ''}
                </span>
                <span className={m.qty_change < 0 ? 'text-red-600 dark:text-red-400 tabular-nums' : 'text-emerald-600 dark:text-emerald-400 tabular-nums'}>
                  {m.qty_change > 0 ? '+' : ''}
                  {m.qty_change} → {m.qty_after}
                </span>
              </div>
            ))}
            {movements.length === 0 && <p className="text-ink-faint py-2">Aucun mouvement enregistré.</p>}
          </div>
        </Modal>
      )}
      <ToastHost toast={toast} />
    </div>
  );
}
