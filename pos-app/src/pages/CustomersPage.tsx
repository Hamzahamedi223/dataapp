import { Fragment, useEffect, useState } from 'react';
import { useAuthStore } from '../store/authStore';
import Modal from '../components/Modal';
import { useToast, ToastHost } from '../components/Toast';
import { IconSearch, IconPlus, IconUsers, IconReceipt, IconChevronDown, IconChevronRight } from '../components/icons';

export default function CustomersPage() {
  const user = useAuthStore((s) => s.user)!;
  const [customers, setCustomers] = useState<any[]>([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<any | null>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [expandedSaleId, setExpandedSaleId] = useState<number | null>(null);
  const [lineCache, setLineCache] = useState<Record<number, any[]>>({});
  const [linesLoading, setLinesLoading] = useState<number | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(false);
  const [form, setForm] = useState({ full_name: '', phone: '', email: '', address: '', discount_rate: '0', notes: '' });
  const { toast, show: showToast } = useToast();

  async function load() {
    setCustomers(await window.api.customers.list(query || undefined));
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  async function select(c: any) {
    setSelected(c);
    setExpandedSaleId(null);
    setHistory(await window.api.customers.history(c.id));
  }

  async function toggleSale(saleId: number) {
    if (expandedSaleId === saleId) {
      setExpandedSaleId(null);
      return;
    }
    setExpandedSaleId(saleId);
    if (!lineCache[saleId]) {
      setLinesLoading(saleId);
      const { lines } = await window.api.sales.get(saleId);
      setLineCache((prev) => ({ ...prev, [saleId]: lines }));
      setLinesLoading(null);
    }
  }

  async function createCustomer() {
    await window.api.customers.create({ ...form, discount_rate: parseFloat(form.discount_rate) || 0 });
    setShowNew(false);
    setForm({ full_name: '', phone: '', email: '', address: '', discount_rate: '0', notes: '' });
    load();
    showToast('Client créé.', 'success');
  }

  function openEdit() {
    setForm({
      full_name: selected.full_name ?? '',
      phone: selected.phone ?? '',
      email: selected.email ?? '',
      address: selected.address ?? '',
      discount_rate: String(selected.discount_rate ?? 0),
      notes: selected.notes ?? '',
    });
    setEditingCustomer(true);
  }

  async function saveCustomer() {
    await window.api.customers.update(user.id, selected.id, { ...form, discount_rate: parseFloat(form.discount_rate) || 0 });
    setEditingCustomer(false);
    await load();
    showToast('Client mis à jour.', 'success');
    const refreshed = (await window.api.customers.list(query || undefined)).find((c: any) => c.id === selected.id);
    if (refreshed) select(refreshed);
  }

  return (
    <div className="h-full flex min-h-0">
      <div className="w-80 shrink-0 border-r border-line bg-surface flex flex-col min-h-0">
        <div className="p-3.5 border-b border-line shrink-0">
          <div className="flex justify-between items-center mb-2.5">
            <h1 className="text-sm font-bold">Clients ({customers.length})</h1>
            <button onClick={() => setShowNew(true)} className="btn-primary btn-xs">
              <IconPlus size={13} /> Nouveau
            </button>
          </div>
          <div className="relative">
            <IconSearch size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher…" className="input !pl-9 !py-2 text-sm" />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto scrollbar-thin p-2">
          {customers.length === 0 && <p className="text-sm text-ink-faint text-center py-8 px-3">Aucun client enregistré pour le moment.</p>}
          {customers.map((c) => (
            <button key={c.id} onClick={() => select(c)} className={selected?.id === c.id ? 'nav-item-active w-full mb-0.5 !flex-col !items-start' : 'nav-item w-full mb-0.5 !flex-col !items-start'}>
              <span className="font-semibold">{c.full_name}</span>
              <span className={selected?.id === c.id ? 'text-xs text-white/70' : 'text-xs text-ink-faint'}>{c.phone}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 min-w-0 overflow-y-auto scrollbar-thin p-6">
        {!selected ? (
          <div className="empty-state h-full justify-center">
            <IconUsers size={26} className="text-ink-faint" />
            <p className="text-sm text-ink-soft">Sélectionnez un client ou créez-en un nouveau.</p>
          </div>
        ) : (
          <>
            <div className="flex justify-between items-start mb-1">
              <h2 className="text-xl font-bold">{selected.full_name}</h2>
              <button onClick={openEdit} className="text-sm text-brand-600 dark:text-brand-400 hover:underline">
                Modifier
              </button>
            </div>
            <p className="text-sm text-ink-soft mb-3">
              {selected.phone} · {selected.email} {selected.address ? `· ${selected.address}` : ''}
            </p>
            <div className="flex gap-2 mb-5">
              {selected.discount_rate > 0 && <span className="badge-brand">Fidélité -{selected.discount_rate}%</span>}
              <span className="badge-neutral">Solde crédit {selected.credit_balance.toFixed(3)} TND</span>
              <span className="badge-neutral">{selected.loyalty_points} points</span>
            </div>
            <h3 className="text-sm font-bold flex items-center gap-2 mb-2.5">
              <IconReceipt size={15} className="text-ink-soft" /> Historique d'achats
            </h3>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th className="w-6"></th>
                    <th>Ticket</th>
                    <th>Date</th>
                    <th className="text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((s) => (
                    <Fragment key={s.id}>
                      <tr onClick={() => toggleSale(s.id)} className="cursor-pointer hover:bg-surface-alt">
                        <td className="text-ink-faint">{expandedSaleId === s.id ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}</td>
                        <td className="font-mono text-xs">{s.sale_number}</td>
                        <td className="text-ink-soft">{new Date(s.created_at).toLocaleString('fr-TN')}</td>
                        <td className="text-right tabular-nums font-semibold">{s.grand_total.toFixed(3)}</td>
                      </tr>
                      {expandedSaleId === s.id && (
                        <tr>
                          <td></td>
                          <td colSpan={3} className="!py-2">
                            {linesLoading === s.id ? (
                              <p className="text-xs text-ink-faint py-1">Chargement…</p>
                            ) : (
                              <table className="w-full text-xs">
                                <tbody>
                                  {(lineCache[s.id] ?? []).map((l: any) => (
                                    <tr key={l.id}>
                                      <td className="py-1 pr-2">{l.product_name}</td>
                                      <td className="py-1 pr-2 text-ink-soft whitespace-nowrap">
                                        {l.qty} x {l.unit_price.toFixed(3)}
                                        {l.line_discount_amount > 0 ? ` (- ${l.line_discount_amount.toFixed(3)})` : ''}
                                      </td>
                                      <td className="py-1 text-right font-semibold whitespace-nowrap">{l.line_total.toFixed(3)}</td>
                                    </tr>
                                  ))}
                                  {(lineCache[s.id] ?? []).length === 0 && (
                                    <tr>
                                      <td className="py-1 text-ink-faint">Aucune ligne.</td>
                                    </tr>
                                  )}
                                </tbody>
                              </table>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                  {history.length === 0 && (
                    <tr>
                      <td colSpan={4} className="text-center py-6 text-ink-faint">
                        Aucun achat.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {showNew && (
        <Modal title="Nouveau client" onClose={() => setShowNew(false)} width="w-96">
          <label className="label">Nom complet</label>
          <input className="input mb-3" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
          <label className="label">Téléphone</label>
          <input className="input mb-3" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <label className="label">Email</label>
          <input className="input mb-3" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <label className="label">Adresse</label>
          <input className="input mb-3" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          <label className="label">Remise fidélité %</label>
          <input type="number" className="input mb-4 tabular-nums" value={form.discount_rate} onChange={(e) => setForm({ ...form, discount_rate: e.target.value })} />
          <div className="flex gap-2">
            <button onClick={() => setShowNew(false)} className="btn-secondary btn-md flex-1">
              Annuler
            </button>
            <button onClick={createCustomer} className="btn-primary btn-md flex-1">
              Créer
            </button>
          </div>
        </Modal>
      )}

      {editingCustomer && (
        <Modal title="Modifier le client" onClose={() => setEditingCustomer(false)} width="w-96">
          <label className="label">Nom complet</label>
          <input className="input mb-3" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
          <label className="label">Téléphone</label>
          <input className="input mb-3" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <label className="label">Email</label>
          <input className="input mb-3" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <label className="label">Adresse</label>
          <input className="input mb-3" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          <label className="label">Remise fidélité %</label>
          <input type="number" className="input mb-4 tabular-nums" value={form.discount_rate} onChange={(e) => setForm({ ...form, discount_rate: e.target.value })} />
          <div className="flex gap-2">
            <button onClick={() => setEditingCustomer(false)} className="btn-secondary btn-md flex-1">
              Annuler
            </button>
            <button onClick={saveCustomer} className="btn-primary btn-md flex-1">
              Enregistrer
            </button>
          </div>
        </Modal>
      )}
      <ToastHost toast={toast} />
    </div>
  );
}
