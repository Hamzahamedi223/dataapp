import { useEffect, useState } from 'react';
import { useAuthStore } from '../store/authStore';
import { hasPermission } from '../../shared/types';
import ProductThumb from '../components/ProductThumb';
import Modal from '../components/Modal';
import { useToast, ToastHost } from '../components/Toast';
import { IconSearch, IconPlus, IconDownload, IconPackage, IconTrash, IconAlertCircle, IconBarcode, IconHistory, IconPrinter, IconTag } from '../components/icons';
import { buildLabelsHtml, qrCodeDataUrl } from '../lib/labels';

const BLANK_PRODUCT = {
  sku: '',
  reference: '',
  name: '',
  selling_price: '0',
  promo_price: '',
  purchase_price: '',
  vat_rate: '19',
  stock_qty: '0',
  min_stock: '5',
  status: 'active',
  is_weighted: false,
  unit_label: 'unité',
};

const STATUS_LABEL: Record<string, string> = { active: 'Actif', inactive: 'Inactif', needs_price: 'Sans prix', discontinued: 'Arrêté' };
const PRICE_FIELD_LABEL: Record<string, string> = { selling_price: 'Prix vente', purchase_price: 'Prix achat', promo_price: 'Prix promo' };

export default function ProductsPage() {
  const user = useAuthStore((s) => s.user)!;
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [creating, setCreating] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [skuHistory, setSkuHistory] = useState<any[]>([]);
  const [priceHistory, setPriceHistory] = useState<any[]>([]);
  const [skuEditOpen, setSkuEditOpen] = useState(false);
  const [newSku, setNewSku] = useState('');
  const [skuReason, setSkuReason] = useState('');
  const [skuError, setSkuError] = useState<string | null>(null);
  const [qrPreview, setQrPreview] = useState<string | null>(null);
  const { toast, show: showToast } = useToast();
  const pageSize = 30;
  const canEditPrice = hasPermission(user.role, 'product.price.change');
  const canEditSku = hasPermission(user.role, 'product.sku.change');

  async function load() {
    setLoading(true);
    const { rows, total } = await window.api.products.search({
      query: query || undefined,
      status: status || undefined,
      limit: pageSize,
      offset: page * pageSize,
    });
    setRows(rows);
    setTotal(total);
    setLoading(false);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, status, page]);

  async function save() {
    setError(null);
    try {
      await window.api.products.update(user.id, editing.id, {
        name: editing.name,
        selling_price: parseFloat(editing.selling_price),
        promo_price: editing.promo_price === '' || editing.promo_price == null ? null : parseFloat(editing.promo_price),
        purchase_price: editing.purchase_price === '' || editing.purchase_price == null ? null : parseFloat(editing.purchase_price),
        vat_rate: parseFloat(editing.vat_rate),
        min_stock: parseFloat(editing.min_stock),
        status: editing.status,
        is_weighted: editing.is_weighted ? 1 : 0,
        unit_label: editing.unit_label || 'unité',
        qr_data: editing.qr_data || null,
      });
      setEditing(null);
      load();
      showToast('Produit mis à jour.', 'success');
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function deleteProduct() {
    if (!confirm(`Supprimer définitivement "${editing.name}" ? Cette action est irréversible.`)) return;
    setError(null);
    try {
      await window.api.products.delete(user.id, editing.id);
      setEditing(null);
      load();
      showToast('Produit supprimé.', 'success');
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function createProduct() {
    setError(null);
    try {
      if (!creating.sku.trim() || !creating.name.trim()) {
        setError('Le code-barres/SKU et le nom sont obligatoires.');
        return;
      }
      await window.api.products.create(user.id, {
        sku: creating.sku.trim(),
        reference: creating.reference.trim() || creating.sku.trim(),
        name: creating.name.trim(),
        selling_price: parseFloat(creating.selling_price) || 0,
        promo_price: creating.promo_price === '' ? null : parseFloat(creating.promo_price),
        purchase_price: creating.purchase_price === '' ? null : parseFloat(creating.purchase_price),
        vat_rate: parseFloat(creating.vat_rate) || 0,
        stock_qty: parseFloat(creating.stock_qty) || 0,
        min_stock: parseFloat(creating.min_stock) || 0,
        status: creating.status,
        is_weighted: creating.is_weighted ? 1 : 0,
        unit_label: creating.unit_label || 'unité',
      });
      setCreating(null);
      setPage(0);
      load();
      showToast('Produit créé.', 'success');
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function openEdit(p: any) {
    setEditing({ ...p });
    setError(null);
    setSkuEditOpen(false);
    setNewSku(p.sku);
    setSkuReason('');
    setSkuError(null);
    setQrPreview(null);
    const [skuHist, priceHist] = await Promise.all([window.api.products.skuHistory(p.id), window.api.products.priceHistory(p.id)]);
    setSkuHistory(skuHist);
    setPriceHistory(priceHist);
    qrCodeDataUrl(p.qr_data || p.sku).then(setQrPreview);
  }

  async function saveSkuChange() {
    setSkuError(null);
    try {
      await window.api.products.changeSku(user.id, editing.id, newSku.trim(), skuReason.trim());
      const updated = { ...editing, sku: newSku.trim() };
      setEditing(updated);
      setSkuEditOpen(false);
      setSkuHistory(await window.api.products.skuHistory(editing.id));
      qrCodeDataUrl(updated.qr_data || updated.sku).then(setQrPreview);
      load();
      showToast('Code-barres mis à jour.', 'success');
    } catch (e: any) {
      setSkuError(e.message);
    }
  }

  async function regenerateQr() {
    try {
      await window.api.products.update(user.id, editing.id, { qr_data: editing.qr_data || null });
      setQrPreview(await qrCodeDataUrl(editing.qr_data || editing.sku));
      load();
      showToast('QR mis à jour.', 'success');
    } catch (e: any) {
      setError(e.message);
    }
  }

  function downloadQr() {
    if (!qrPreview) return;
    const a = document.createElement('a');
    a.href = qrPreview;
    a.download = `qr-${editing.sku}.png`;
    a.click();
  }

  async function printLabels(products: any[]) {
    if (products.length === 0) return;
    const settings = await window.api.settings.get();
    const html = await buildLabelsHtml(
      products.map((p) => ({ name: p.name, sku: p.sku, price: p.promo_price ?? p.selling_price, unitLabel: p.unit_label, currency: settings.currency })),
      settings.store_name || 'Caisse POS'
    );
    await window.api.print.receipt(html);
  }

  function toggleSelect(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function exportCsv() {
    const header = ['SKU', 'Nom', 'Catégorie', 'Prix vente', 'Prix promo', 'Prix achat', 'TVA', 'Stock', 'Stock min', 'Statut'];
    const csvRows = [
      header,
      ...rows.map((p) => [p.sku, p.name, p.category_name ?? '', p.selling_price, p.promo_price ?? '', p.purchase_price ?? '', p.vat_rate, p.stock_qty, p.min_stock, p.status]),
    ];
    const csv = csvRows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `produits_page${page + 1}.csv`;
    a.click();
  }

  return (
    <div className="h-full p-6 overflow-y-auto scrollbar-thin">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-xl font-bold">Produits <span className="text-ink-faint font-medium">({total})</span></h1>
        <div className="flex gap-2">
          {selectedIds.size > 0 && (
            <button onClick={() => printLabels(rows.filter((p) => selectedIds.has(p.id)))} className="btn-secondary btn-sm">
              <IconPrinter size={14} /> Étiquettes ({selectedIds.size})
            </button>
          )}
          <button onClick={exportCsv} className="btn-secondary btn-sm">
            <IconDownload size={14} /> Exporter CSV
          </button>
          {canEditPrice && (
            <button
              onClick={() => {
                setCreating({ ...BLANK_PRODUCT });
                setError(null);
              }}
              className="btn-primary btn-sm"
            >
              <IconPlus size={14} /> Nouveau produit
            </button>
          )}
        </div>
      </div>

      <div className="flex gap-2 mb-4">
        <div className="relative flex-1">
          <IconSearch size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none" />
          <input
            value={query}
            onChange={(e) => {
              setPage(0);
              setQuery(e.target.value);
            }}
            placeholder="Nom, SKU, marque…"
            className="input !pl-9"
          />
        </div>
        <select
          value={status}
          onChange={(e) => {
            setPage(0);
            setStatus(e.target.value);
          }}
          className="select w-48"
        >
          <option value="">Tous statuts</option>
          <option value="active">Actif</option>
          <option value="needs_price">Sans prix</option>
          <option value="inactive">Inactif</option>
          <option value="discontinued">Arrêté</option>
        </select>
      </div>

      <div className="table-wrap">
        {loading ? (
          <div className="p-4 space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="skeleton h-11 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="empty-state">
            <IconPackage size={26} className="text-ink-faint" />
            <p className="text-sm text-ink-soft">Aucun produit ne correspond à cette recherche.</p>
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th className="w-8">
                  <input
                    type="checkbox"
                    checked={rows.length > 0 && rows.every((p) => selectedIds.has(p.id))}
                    onChange={(e) => setSelectedIds(e.target.checked ? new Set(rows.map((p) => p.id)) : new Set())}
                  />
                </th>
                <th className="w-14"></th>
                <th>Nom</th>
                <th>SKU</th>
                <th>Catégorie</th>
                <th className="text-right">Prix</th>
                <th className="text-right">Stock</th>
                <th>Statut</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td>
                    <input type="checkbox" checked={selectedIds.has(p.id)} onChange={() => toggleSelect(p.id)} />
                  </td>
                  <td>
                    <div className="w-10 h-10 rounded-lg overflow-hidden bg-surface-alt border border-line">
                      <ProductThumb src={p.display_image_url} alt={p.name} />
                    </div>
                  </td>
                  <td className="font-medium max-w-xs truncate">{p.name}</td>
                  <td className="text-ink-faint font-mono text-xs">{p.sku}</td>
                  <td className="text-ink-soft">{p.category_name}</td>
                  <td className="text-right tabular-nums">
                    {p.promo_price ? (
                      <>
                        <span className="line-through text-ink-faint mr-1.5">{p.selling_price.toFixed(3)}</span>
                        <span className="font-semibold">{p.promo_price.toFixed(3)}</span>
                      </>
                    ) : (
                      p.selling_price.toFixed(3)
                    )}
                  </td>
                  <td className={`text-right tabular-nums ${p.stock_qty <= p.min_stock ? 'text-red-600 dark:text-red-400 font-semibold' : ''}`}>
                    {p.stock_qty} {p.stock_estimated ? '≈' : ''}
                  </td>
                  <td>
                    <span className={p.status === 'active' ? 'badge-success' : p.status === 'needs_price' ? 'badge-warn' : 'badge-neutral'}>{STATUS_LABEL[p.status] ?? p.status}</span>
                  </td>
                  <td className="text-right whitespace-nowrap">
                    <button onClick={() => printLabels([p])} title="Imprimer une étiquette" className="text-ink-soft hover:text-ink mr-3 align-middle">
                      <IconPrinter size={14} />
                    </button>
                    <button onClick={() => openEdit(p)} className="text-brand-600 dark:text-brand-400 hover:underline text-xs font-semibold">
                      Modifier
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="flex justify-between items-center mt-3 text-sm">
        <span className="text-ink-soft">
          Page {page + 1} / {Math.max(1, Math.ceil(total / pageSize))}
        </span>
        <div className="flex gap-2">
          <button disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="btn-secondary btn-sm">
            ← Précédent
          </button>
          <button disabled={(page + 1) * pageSize >= total} onClick={() => setPage((p) => p + 1)} className="btn-secondary btn-sm">
            Suivant →
          </button>
        </div>
      </div>

      {editing && (
        <Modal title={editing.name} onClose={() => setEditing(null)} width="w-[440px]">
          <label className="label">Nom</label>
          <input className="input mb-3" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
          <div className="grid grid-cols-2 gap-3 mb-3">
            <div>
              <label className="label">Prix vente</label>
              <input
                disabled={!canEditPrice}
                type="number"
                step="0.001"
                className="input disabled:opacity-50 tabular-nums"
                value={editing.selling_price}
                onChange={(e) => setEditing({ ...editing, selling_price: e.target.value })}
              />
            </div>
            <div>
              <label className="label">Prix promo</label>
              <input
                disabled={!canEditPrice}
                type="number"
                step="0.001"
                className="input disabled:opacity-50 tabular-nums"
                value={editing.promo_price ?? ''}
                onChange={(e) => setEditing({ ...editing, promo_price: e.target.value })}
              />
            </div>
            <div>
              <label className="label">Prix achat</label>
              <input
                disabled={!canEditPrice}
                type="number"
                step="0.001"
                className="input disabled:opacity-50 tabular-nums"
                value={editing.purchase_price ?? ''}
                onChange={(e) => setEditing({ ...editing, purchase_price: e.target.value })}
              />
            </div>
            <div>
              <label className="label">TVA %</label>
              <input type="number" className="input tabular-nums" value={editing.vat_rate} onChange={(e) => setEditing({ ...editing, vat_rate: e.target.value })} />
            </div>
            <div>
              <label className="label">Stock min</label>
              <input type="number" className="input tabular-nums" value={editing.min_stock} onChange={(e) => setEditing({ ...editing, min_stock: e.target.value })} />
            </div>
            <div>
              <label className="label">Statut</label>
              <select className="select" value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value })}>
                <option value="active">Actif</option>
                <option value="inactive">Inactif</option>
                <option value="discontinued">Arrêté</option>
              </select>
            </div>
            <div>
              <label className="label">Unité</label>
              <input className="input" value={editing.unit_label ?? 'unité'} onChange={(e) => setEditing({ ...editing, unit_label: e.target.value })} placeholder="unité, kg..." />
            </div>
            <div className="flex items-center gap-2 pt-6">
              <input id="is_weighted" type="checkbox" checked={!!editing.is_weighted} onChange={(e) => setEditing({ ...editing, is_weighted: e.target.checked ? 1 : 0 })} />
              <label htmlFor="is_weighted" className="text-sm text-ink-soft">
                Vendu au poids
              </label>
            </div>
          </div>
          {!canEditPrice && (
            <p className="text-xs text-amber-600 dark:text-amber-400 mb-3 flex items-center gap-1.5">
              <IconAlertCircle size={13} /> Modification des prix réservée aux managers/admin.
            </p>
          )}

          <div className="border-t border-line pt-3 mb-3">
            <h3 className="label mb-2 flex items-center gap-1.5">
              <IconBarcode size={14} /> Code-barres / QR
            </h3>
            <div className="flex items-center gap-3 mb-2.5">
              {qrPreview && <img src={qrPreview} alt="QR" className="w-16 h-16 rounded border border-line shrink-0" />}
              <div className="min-w-0 flex-1">
                <div className="font-mono text-sm truncate">{editing.sku}</div>
                <div className="flex gap-3 mt-1">
                  {canEditSku && (
                    <button onClick={() => setSkuEditOpen((v) => !v)} className="text-xs text-brand-600 dark:text-brand-400 hover:underline">
                      Modifier le code-barres
                    </button>
                  )}
                  {qrPreview && (
                    <button onClick={downloadQr} className="text-xs text-brand-600 dark:text-brand-400 hover:underline">
                      Télécharger le QR
                    </button>
                  )}
                  <button onClick={() => printLabels([editing])} className="text-xs text-brand-600 dark:text-brand-400 hover:underline">
                    Imprimer l'étiquette
                  </button>
                </div>
              </div>
            </div>

            <div className="flex gap-2 items-end mb-2.5">
              <div className="flex-1">
                <label className="label">Données QR personnalisées (optionnel — vide = code-barres)</label>
                <input
                  className="input font-mono"
                  value={editing.qr_data ?? ''}
                  onChange={(e) => setEditing({ ...editing, qr_data: e.target.value })}
                  placeholder={editing.sku}
                />
              </div>
              <button onClick={regenerateQr} className="btn-secondary btn-sm shrink-0">
                Régénérer
              </button>
            </div>

            {skuEditOpen && (
              <div className="bg-surface-alt rounded-lg p-3 mb-2.5">
                <label className="label">Nouveau code-barres</label>
                <input className="input mb-2 font-mono" value={newSku} onChange={(e) => setNewSku(e.target.value)} />
                <label className="label">Motif du changement</label>
                <input
                  className="input mb-2"
                  value={skuReason}
                  onChange={(e) => setSkuReason(e.target.value)}
                  placeholder="Emballage fournisseur changé, erreur de saisie…"
                />
                {skuError && <p className="text-xs text-red-600 dark:text-red-400 mb-2">{skuError}</p>}
                <div className="flex gap-2">
                  <button onClick={() => setSkuEditOpen(false)} className="btn-secondary btn-sm flex-1">
                    Annuler
                  </button>
                  <button onClick={saveSkuChange} className="btn-primary btn-sm flex-1">
                    Confirmer
                  </button>
                </div>
              </div>
            )}

            {skuHistory.length > 0 && (
              <details className="mb-1">
                <summary className="text-xs text-ink-soft cursor-pointer flex items-center gap-1.5">
                  <IconHistory size={12} /> Historique des codes-barres ({skuHistory.length})
                </summary>
                <div className="mt-1.5 space-y-1 text-[11px]">
                  {skuHistory.map((h) => (
                    <div key={h.id} className="border-t border-line pt-1">
                      <span className="font-mono">{h.old_sku}</span> → <span className="font-mono">{h.new_sku}</span>
                      <div className="text-ink-faint">
                        {h.reason ? `${h.reason} — ` : ''}
                        {h.user_name ?? 'Système'}, {new Date(h.created_at).toLocaleString('fr-FR')}
                      </div>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>

          {priceHistory.length > 0 && (
            <div className="border-t border-line pt-3 mb-3">
              <details>
                <summary className="text-xs font-bold text-ink-soft cursor-pointer flex items-center gap-1.5">
                  <IconTag size={13} /> Historique des prix ({priceHistory.length})
                </summary>
                <div className="mt-1.5 space-y-1 text-[11px] max-h-32 overflow-y-auto scrollbar-thin">
                  {priceHistory.map((h) => (
                    <div key={h.id} className="flex justify-between border-t border-line py-1">
                      <span className="text-ink-soft">
                        {PRICE_FIELD_LABEL[h.field] ?? h.field} — {h.user_name ?? 'Système'}
                      </span>
                      <span className="tabular-nums">
                        {h.old_value ?? '—'} → {h.new_value ?? '—'}
                      </span>
                    </div>
                  ))}
                </div>
              </details>
            </div>
          )}

          {error && <p className="text-xs text-red-600 dark:text-red-400 mb-3">{error}</p>}
          <div className="flex gap-2">
            {canEditPrice && (
              <button onClick={deleteProduct} className="btn-danger-soft btn-md !px-3" title="Supprimer">
                <IconTrash size={15} />
              </button>
            )}
            <button onClick={() => setEditing(null)} className="btn-secondary btn-md flex-1">
              Annuler
            </button>
            <button onClick={save} className="btn-primary btn-md flex-1">
              Enregistrer
            </button>
          </div>
          <p className="text-[11px] text-ink-faint mt-3">La suppression est bloquée si le produit a des ventes enregistrées — utilisez le statut "Arrêté" dans ce cas.</p>
        </Modal>
      )}

      {creating && (
        <Modal title="Nouveau produit" onClose={() => setCreating(null)} width="w-[460px]">
          <label className="label">Code-barres / SKU *</label>
          <input className="input mb-3 font-mono" value={creating.sku} onChange={(e) => setCreating({ ...creating, sku: e.target.value })} />
          <label className="label">Nom *</label>
          <input className="input mb-3" value={creating.name} onChange={(e) => setCreating({ ...creating, name: e.target.value })} />
          <div className="grid grid-cols-2 gap-3 mb-3">
            <div>
              <label className="label">Prix vente</label>
              <input type="number" step="0.001" className="input tabular-nums" value={creating.selling_price} onChange={(e) => setCreating({ ...creating, selling_price: e.target.value })} />
            </div>
            <div>
              <label className="label">Prix promo</label>
              <input type="number" step="0.001" className="input tabular-nums" value={creating.promo_price} onChange={(e) => setCreating({ ...creating, promo_price: e.target.value })} />
            </div>
            <div>
              <label className="label">Prix achat</label>
              <input type="number" step="0.001" className="input tabular-nums" value={creating.purchase_price} onChange={(e) => setCreating({ ...creating, purchase_price: e.target.value })} />
            </div>
            <div>
              <label className="label">TVA %</label>
              <input type="number" className="input tabular-nums" value={creating.vat_rate} onChange={(e) => setCreating({ ...creating, vat_rate: e.target.value })} />
            </div>
            <div>
              <label className="label">Stock initial</label>
              <input type="number" className="input tabular-nums" value={creating.stock_qty} onChange={(e) => setCreating({ ...creating, stock_qty: e.target.value })} />
            </div>
            <div>
              <label className="label">Stock min</label>
              <input type="number" className="input tabular-nums" value={creating.min_stock} onChange={(e) => setCreating({ ...creating, min_stock: e.target.value })} />
            </div>
            <div>
              <label className="label">Unité</label>
              <input className="input" value={creating.unit_label} onChange={(e) => setCreating({ ...creating, unit_label: e.target.value })} />
            </div>
            <div className="flex items-center gap-2 pt-6">
              <input id="new_is_weighted" type="checkbox" checked={creating.is_weighted} onChange={(e) => setCreating({ ...creating, is_weighted: e.target.checked })} />
              <label htmlFor="new_is_weighted" className="text-sm text-ink-soft">
                Vendu au poids
              </label>
            </div>
          </div>
          {error && <p className="text-xs text-red-600 dark:text-red-400 mb-3">{error}</p>}
          <div className="flex gap-2">
            <button onClick={() => setCreating(null)} className="btn-secondary btn-md flex-1">
              Annuler
            </button>
            <button onClick={createProduct} className="btn-primary btn-md flex-1">
              Créer
            </button>
          </div>
        </Modal>
      )}
      <ToastHost toast={toast} />
    </div>
  );
}
