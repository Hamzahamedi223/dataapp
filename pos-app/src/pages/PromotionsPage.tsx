import { useEffect, useState } from 'react';
import { useAuthStore } from '../store/authStore';
import { useToast, ToastHost } from '../components/Toast';
import { IconPercent, IconSearch } from '../components/icons';
import type { PromotionType } from '../../shared/types';

const TYPE_LABELS: Record<PromotionType, string> = {
  percentage: 'Pourcentage',
  fixed: 'Montant fixe / unité',
  fixed_price: 'Prix promotionnel / unité',
  quantity_price: 'Prix par lot (ex: 3 pour 10)',
  buy_x_get_y: 'Achetez X, obtenez Y gratuit',
  category: 'Remise catégorie (%)',
};

const BLANK = {
  name: '',
  type: 'percentage' as PromotionType,
  value: '',
  buy_qty: '',
  get_qty: '',
  product_id: '',
  category_id: '',
  starts_at: '',
  ends_at: '',
  active: true,
};

export default function PromotionsPage() {
  const user = useAuthStore((s) => s.user)!;
  const [promotions, setPromotions] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [productQuery, setProductQuery] = useState('');
  const [productResults, setProductResults] = useState<any[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<any | null>(null);
  const [form, setForm] = useState({ ...BLANK });
  const [editingId, setEditingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { toast, show: showToast } = useToast();

  async function load() {
    setPromotions(await window.api.promotions.list());
    setCategories(await window.api.categories.list());
  }
  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!productQuery.trim()) {
      setProductResults([]);
      return;
    }
    const t = setTimeout(async () => {
      const { rows } = await window.api.products.search({ query: productQuery, limit: 10 });
      setProductResults(rows);
    }, 200);
    return () => clearTimeout(t);
  }, [productQuery]);

  function resetForm() {
    setForm({ ...BLANK });
    setSelectedProduct(null);
    setEditingId(null);
    setError(null);
  }

  function editPromotion(p: any) {
    setEditingId(p.id);
    setForm({
      name: p.name,
      type: p.type,
      value: p.value ?? '',
      buy_qty: p.buy_qty ?? '',
      get_qty: p.get_qty ?? '',
      product_id: p.product_id ?? '',
      category_id: p.category_id ?? '',
      starts_at: p.starts_at ?? '',
      ends_at: p.ends_at ?? '',
      active: !!p.active,
    });
    setSelectedProduct(null);
    setError(null);
  }

  async function save() {
    setError(null);
    try {
      if (!form.name.trim()) {
        setError('Le nom de la promotion est obligatoire.');
        return;
      }
      const payload = {
        name: form.name.trim(),
        type: form.type,
        value: form.value === '' ? null : parseFloat(form.value),
        buy_qty: form.buy_qty === '' ? null : parseFloat(form.buy_qty),
        get_qty: form.get_qty === '' ? null : parseFloat(form.get_qty),
        product_id: form.product_id === '' ? null : Number(form.product_id),
        category_id: form.category_id === '' ? null : Number(form.category_id),
        starts_at: form.starts_at || null,
        ends_at: form.ends_at || null,
        active: form.active ? 1 : 0,
      };
      if (editingId) {
        await window.api.promotions.update(user.id, editingId, payload);
      } else {
        await window.api.promotions.create(user.id, payload);
      }
      resetForm();
      load();
      showToast('Promotion enregistrée.', 'success');
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function remove(id: number) {
    if (!confirm('Supprimer cette promotion ?')) return;
    await window.api.promotions.delete(user.id, id);
    load();
    showToast('Promotion supprimée.', 'success');
  }

  const now = new Date().toISOString();
  const isCurrentlyActive = (p: any) => !!p.active && (!p.starts_at || p.starts_at <= now) && (!p.ends_at || p.ends_at >= now);

  return (
    <div className="h-full flex min-h-0">
      <div className="w-96 shrink-0 border-r border-line bg-surface p-4 overflow-y-auto scrollbar-thin">
        <h1 className="text-sm font-bold mb-3.5">{editingId ? 'Modifier la promotion' : 'Nouvelle promotion'}</h1>
        <label className="label">Nom</label>
        <input className="input mb-3" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />

        <label className="label">Type</label>
        <select className="select mb-3" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as PromotionType })}>
          {Object.entries(TYPE_LABELS).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>

        {(form.type === 'percentage' || form.type === 'fixed' || form.type === 'fixed_price' || form.type === 'category') && (
          <>
            <label className="label">{form.type === 'fixed_price' ? 'Prix promotionnel / unité' : 'Valeur (% ou montant)'}</label>
            <input type="number" step="0.001" className="input mb-3 tabular-nums" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
          </>
        )}

        {form.type === 'quantity_price' && (
          <div className="grid grid-cols-2 gap-2 mb-3">
            <div>
              <label className="label">Quantité du lot</label>
              <input type="number" className="input tabular-nums" value={form.buy_qty} onChange={(e) => setForm({ ...form, buy_qty: e.target.value })} />
            </div>
            <div>
              <label className="label">Prix du lot</label>
              <input type="number" step="0.001" className="input tabular-nums" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
            </div>
          </div>
        )}

        {form.type === 'buy_x_get_y' && (
          <div className="grid grid-cols-2 gap-2 mb-3">
            <div>
              <label className="label">Achetez (X)</label>
              <input type="number" className="input tabular-nums" value={form.buy_qty} onChange={(e) => setForm({ ...form, buy_qty: e.target.value })} />
            </div>
            <div>
              <label className="label">Gratuit (Y)</label>
              <input type="number" className="input tabular-nums" value={form.get_qty} onChange={(e) => setForm({ ...form, get_qty: e.target.value })} />
            </div>
          </div>
        )}

        {form.type === 'category' ? (
          <>
            <label className="label">Catégorie</label>
            <select className="select mb-3" value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })}>
              <option value="">— Choisir —</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </>
        ) : (
          <>
            <label className="label">Produit</label>
            <div className="relative mb-1">
              <IconSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none" />
              <input
                className="input !pl-9"
                placeholder="Rechercher un produit…"
                value={selectedProduct ? selectedProduct.name : productQuery}
                onChange={(e) => {
                  setSelectedProduct(null);
                  setForm({ ...form, product_id: '' });
                  setProductQuery(e.target.value);
                }}
              />
            </div>
            {productResults.length > 0 && !selectedProduct && (
              <div className="border border-line rounded-lg mb-3 max-h-32 overflow-y-auto scrollbar-thin bg-surface">
                {productResults.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => {
                      setSelectedProduct(p);
                      setForm({ ...form, product_id: String(p.id) });
                      setProductResults([]);
                    }}
                    className="w-full text-left px-3 py-1.5 text-sm hover:bg-surface-alt"
                  >
                    {p.name} <span className="text-ink-faint">({p.sku})</span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        <div className="grid grid-cols-2 gap-2 mb-3">
          <div>
            <label className="label">Début (optionnel)</label>
            <input type="date" className="input !py-2" value={form.starts_at} onChange={(e) => setForm({ ...form, starts_at: e.target.value })} />
          </div>
          <div>
            <label className="label">Fin (optionnel)</label>
            <input type="date" className="input !py-2" value={form.ends_at} onChange={(e) => setForm({ ...form, ends_at: e.target.value })} />
          </div>
        </div>

        <label className="flex items-center gap-2 mb-4 text-sm text-ink-soft">
          <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
          Active
        </label>

        {error && <p className="text-xs text-red-600 dark:text-red-400 mb-3">{error}</p>}
        <div className="flex gap-2">
          {editingId && (
            <button onClick={resetForm} className="btn-secondary btn-md flex-1">
              Annuler
            </button>
          )}
          <button onClick={save} className="btn-primary btn-md flex-1">
            {editingId ? 'Enregistrer' : 'Créer'}
          </button>
        </div>
      </div>

      <div className="flex-1 min-w-0 overflow-y-auto scrollbar-thin p-6">
        <h1 className="text-xl font-bold mb-4">Promotions ({promotions.length})</h1>
        <div className="table-wrap">
          {promotions.length === 0 ? (
            <div className="empty-state">
              <IconPercent size={26} className="text-ink-faint" />
              <p className="text-sm text-ink-soft">Aucune promotion créée.</p>
            </div>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Nom</th>
                  <th>Type</th>
                  <th>Période</th>
                  <th>Statut</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {promotions.map((p) => (
                  <tr key={p.id}>
                    <td className="font-medium">{p.name}</td>
                    <td className="text-ink-soft">{TYPE_LABELS[p.type as PromotionType]}</td>
                    <td className="text-ink-faint text-xs">
                      {p.starts_at || '…'} → {p.ends_at || '…'}
                    </td>
                    <td>
                      <span className={isCurrentlyActive(p) ? 'badge-success' : 'badge-neutral'}>{isCurrentlyActive(p) ? 'Active maintenant' : p.active ? 'Programmée / expirée' : 'Désactivée'}</span>
                    </td>
                    <td className="text-right space-x-3">
                      <button onClick={() => editPromotion(p)} className="text-brand-600 dark:text-brand-400 hover:underline text-xs font-semibold">
                        Modifier
                      </button>
                      <button onClick={() => remove(p.id)} className="text-red-600 dark:text-red-400 hover:underline text-xs font-semibold">
                        Supprimer
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      <ToastHost toast={toast} />
    </div>
  );
}
