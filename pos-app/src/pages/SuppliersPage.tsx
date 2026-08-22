import { useEffect, useState } from 'react';
import { useAuthStore } from '../store/authStore';
import { hasPermission } from '../../shared/types';
import Modal from '../components/Modal';
import { useToast, ToastHost } from '../components/Toast';
import { IconSearch, IconPlus, IconBuilding } from '../components/icons';

export default function SuppliersPage() {
  const user = useAuthStore((s) => s.user)!;
  const canManage = hasPermission(user.role, 'supplier.manage');
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [selected, setSelected] = useState<any | null>(null);
  const [products, setProducts] = useState<any[]>([]);
  const [query, setQuery] = useState('');
  const [editingSupplier, setEditingSupplier] = useState<any | null>(null); // null = not editing; {} = new; object = existing
  const [form, setForm] = useState({ name: '', contact_name: '', phone: '', email: '', address: '', notes: '' });
  const [error, setError] = useState<string | null>(null);
  const { toast, show: showToast } = useToast();

  async function load() {
    setSuppliers(await window.api.suppliers.list());
  }
  useEffect(() => {
    load();
  }, []);

  async function select(s: any) {
    setSelected(s);
    setProducts(await window.api.suppliers.products(s.id));
  }

  function openNew() {
    setForm({ name: '', contact_name: '', phone: '', email: '', address: '', notes: '' });
    setError(null);
    setEditingSupplier({});
  }

  function openEdit(s: any) {
    setForm({
      name: s.name ?? '',
      contact_name: s.contact_name ?? '',
      phone: s.phone ?? '',
      email: s.email ?? '',
      address: s.address ?? '',
      notes: s.notes ?? '',
    });
    setError(null);
    setEditingSupplier(s);
  }

  async function saveSupplier() {
    setError(null);
    try {
      if (editingSupplier?.id) {
        await window.api.suppliers.update(user.id, editingSupplier.id, form);
      } else {
        await window.api.suppliers.create(user.id, form);
      }
      const wasSelectedId = editingSupplier?.id;
      setEditingSupplier(null);
      await load();
      showToast('Fournisseur enregistré.', 'success');
      if (wasSelectedId && selected?.id === wasSelectedId) {
        const refreshed = await window.api.suppliers.list();
        const match = refreshed.find((s: any) => s.id === wasSelectedId);
        if (match) select(match);
      }
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function deleteSupplier(s: any) {
    if (!confirm(`Supprimer le fournisseur "${s.name}" ?`)) return;
    try {
      await window.api.suppliers.delete(user.id, s.id);
      if (selected?.id === s.id) setSelected(null);
      await load();
      showToast('Fournisseur supprimé.', 'success');
    } catch (e: any) {
      showToast(e.message, 'error');
    }
  }

  const filtered = suppliers.filter((s) => s.name.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="h-full flex min-h-0">
      <div className="w-80 shrink-0 border-r border-line bg-surface flex flex-col min-h-0">
        <div className="p-3.5 border-b border-line shrink-0">
          <div className="flex justify-between items-center mb-2.5">
            <h1 className="text-sm font-bold">Fournisseurs ({suppliers.length})</h1>
            {canManage && (
              <button onClick={openNew} className="btn-primary btn-xs">
                <IconPlus size={13} /> Nouveau
              </button>
            )}
          </div>
          <p className="text-[11px] text-ink-faint mb-2.5">La plupart sont dérivés des marques produits du catalogue.</p>
          <div className="relative">
            <IconSearch size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher…" className="input !pl-9 !py-2 text-sm" />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto scrollbar-thin p-2">
          {filtered.map((s) => (
            <button
              key={s.id}
              onClick={() => select(s)}
              className={selected?.id === s.id ? 'nav-item-active w-full mb-0.5' : 'nav-item w-full mb-0.5'}
            >
              {s.name}
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 min-w-0 overflow-y-auto scrollbar-thin p-6">
        {!selected ? (
          <div className="empty-state h-full justify-center">
            <IconBuilding size={26} className="text-ink-faint" />
            <p className="text-sm text-ink-soft">Sélectionnez un fournisseur, ou créez-en un nouveau.</p>
          </div>
        ) : (
          <>
            <div className="flex justify-between items-start mb-1">
              <h2 className="text-xl font-bold">{selected.name}</h2>
              {canManage && (
                <div className="flex gap-3">
                  <button onClick={() => openEdit(selected)} className="text-sm text-brand-600 dark:text-brand-400 hover:underline">
                    Modifier
                  </button>
                  <button onClick={() => deleteSupplier(selected)} className="text-sm text-red-600 dark:text-red-400 hover:underline">
                    Supprimer
                  </button>
                </div>
              )}
            </div>
            <p className="text-sm text-ink-soft mb-1">
              {selected.contact_name} {selected.phone ? `· ${selected.phone}` : ''} {selected.email ? `· ${selected.email}` : ''}
            </p>
            <p className="text-sm text-ink-faint mb-4">{products.length} produits référencés</p>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Nom</th>
                    <th>SKU</th>
                    <th className="text-right">Prix</th>
                    <th className="text-right">Stock</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((p) => (
                    <tr key={p.id}>
                      <td>{p.name}</td>
                      <td className="text-ink-faint font-mono text-xs">{p.sku}</td>
                      <td className="text-right tabular-nums">{p.selling_price.toFixed(3)}</td>
                      <td className="text-right tabular-nums">{p.stock_qty}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {editingSupplier !== null && (
        <Modal title={editingSupplier?.id ? 'Modifier le fournisseur' : 'Nouveau fournisseur'} onClose={() => setEditingSupplier(null)} width="w-96">
          <label className="label">Nom</label>
          <input className="input mb-3" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <label className="label">Contact</label>
          <input className="input mb-3" value={form.contact_name} onChange={(e) => setForm({ ...form, contact_name: e.target.value })} />
          <label className="label">Téléphone</label>
          <input className="input mb-3" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <label className="label">Email</label>
          <input className="input mb-3" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <label className="label">Adresse</label>
          <input className="input mb-4" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          {error && <p className="text-xs text-red-600 dark:text-red-400 mb-3">{error}</p>}
          <div className="flex gap-2">
            <button onClick={() => setEditingSupplier(null)} className="btn-secondary btn-md flex-1">
              Annuler
            </button>
            <button onClick={saveSupplier} className="btn-primary btn-md flex-1">
              Enregistrer
            </button>
          </div>
        </Modal>
      )}
      <ToastHost toast={toast} />
    </div>
  );
}
