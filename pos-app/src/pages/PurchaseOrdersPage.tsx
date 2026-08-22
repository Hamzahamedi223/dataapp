import { useEffect, useState } from 'react';
import { useAuthStore } from '../store/authStore';
import { hasPermission } from '../../shared/types';
import Modal from '../components/Modal';
import { useToast, ToastHost } from '../components/Toast';
import { IconSearch, IconPlus, IconTrash, IconAlertCircle, IconClipboard, IconCheck, IconXCircle } from '../components/icons';

const STATUS_LABEL: Record<string, string> = {
  draft: 'Brouillon',
  ordered: 'Commandée',
  partially_received: 'Partiellement reçue',
  received: 'Reçue',
  cancelled: 'Annulée',
};
const STATUS_BADGE: Record<string, string> = {
  draft: 'badge-neutral',
  ordered: 'badge-warn',
  partially_received: 'badge-warn',
  received: 'badge-success',
  cancelled: 'badge-neutral',
};

interface DraftLine {
  product_id: number;
  name: string;
  sku: string;
  qty_ordered: string;
  unit_cost: string;
}

export default function PurchaseOrdersPage() {
  const user = useAuthStore((s) => s.user)!;
  const canManage = hasPermission(user.role, 'purchase.manage');
  const [orders, setOrders] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [creating, setCreating] = useState(false);
  const [supplierId, setSupplierId] = useState<number | ''>('');
  const [notes, setNotes] = useState('');
  const [draftLines, setDraftLines] = useState<DraftLine[]>([]);
  const [productQuery, setProductQuery] = useState('');
  const [productResults, setProductResults] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ po: any; lines: any[] } | null>(null);
  const [receiveQty, setReceiveQty] = useState<Record<number, string>>({});
  const { toast, show: showToast } = useToast();

  async function load() {
    setOrders(await window.api.purchaseOrders.list(statusFilter || undefined));
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);
  useEffect(() => {
    window.api.suppliers.list().then(setSuppliers);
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

  function openCreate() {
    setSupplierId(suppliers[0]?.id ?? '');
    setNotes('');
    setDraftLines([]);
    setError(null);
    setCreating(true);
  }

  function addLine(p: any) {
    if (draftLines.some((l) => l.product_id === p.id)) return;
    setDraftLines([...draftLines, { product_id: p.id, name: p.name, sku: p.sku, qty_ordered: '1', unit_cost: p.purchase_price ? String(p.purchase_price) : '0' }]);
    setProductQuery('');
    setProductResults([]);
  }

  function updateLine(idx: number, field: 'qty_ordered' | 'unit_cost', value: string) {
    setDraftLines(draftLines.map((l, i) => (i === idx ? { ...l, [field]: value } : l)));
  }

  function removeLine(idx: number) {
    setDraftLines(draftLines.filter((_, i) => i !== idx));
  }

  async function submitOrder() {
    setError(null);
    try {
      if (!supplierId) throw new Error('Sélectionnez un fournisseur.');
      if (draftLines.length === 0) throw new Error('Ajoutez au moins un produit.');
      await window.api.purchaseOrders.create(user.id, {
        supplier_id: supplierId as number,
        notes: notes.trim() || undefined,
        lines: draftLines.map((l) => ({ product_id: l.product_id, qty_ordered: parseFloat(l.qty_ordered) || 0, unit_cost: parseFloat(l.unit_cost) || 0 })),
      });
      setCreating(false);
      load();
      showToast('Commande créée.', 'success');
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function openDetail(po: any) {
    const d = await window.api.purchaseOrders.get(po.id);
    setDetail(d);
    const qty: Record<number, string> = {};
    for (const l of d.lines) qty[l.id] = String(Math.max(0, l.qty_ordered - l.qty_received));
    setReceiveQty(qty);
  }

  async function markOrdered() {
    if (!detail) return;
    try {
      await window.api.purchaseOrders.markOrdered(user.id, detail.po.id);
      await openDetail(detail.po);
      load();
      showToast('Commande marquée comme passée.', 'success');
    } catch (e: any) {
      showToast(e.message, 'error');
    }
  }

  async function cancelOrder() {
    if (!detail) return;
    if (!confirm('Annuler cette commande ?')) return;
    try {
      await window.api.purchaseOrders.cancel(user.id, detail.po.id);
      setDetail(null);
      load();
      showToast('Commande annulée.', 'success');
    } catch (e: any) {
      showToast(e.message, 'error');
    }
  }

  async function confirmReceive() {
    if (!detail) return;
    try {
      const lines = detail.lines
        .map((l) => ({ line_id: l.id, qty_received: parseFloat(receiveQty[l.id] || '0') || 0 }))
        .filter((l) => l.qty_received > 0);
      if (lines.length === 0) throw new Error('Indiquez au moins une quantité reçue.');
      await window.api.purchaseOrders.receive(user.id, detail.po.id, lines);
      setDetail(null);
      load();
      showToast('Réception enregistrée, stock mis à jour.', 'success');
    } catch (e: any) {
      showToast(e.message, 'error');
    }
  }

  const canReceive = detail && ['ordered', 'partially_received'].includes(detail.po.status);

  return (
    <div className="h-full p-6 overflow-y-auto scrollbar-thin">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-xl font-bold">Commandes fournisseurs</h1>
        {canManage && (
          <button onClick={openCreate} className="btn-primary btn-sm">
            <IconPlus size={14} /> Nouvelle commande
          </button>
        )}
      </div>

      <div className="flex gap-2 mb-4">
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="select w-56">
          <option value="">Tous statuts</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>

      <div className="table-wrap">
        {orders.length === 0 ? (
          <div className="empty-state">
            <IconClipboard size={26} className="text-ink-faint" />
            <p className="text-sm text-ink-soft">Aucune commande.</p>
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>N°</th>
                <th>Fournisseur</th>
                <th className="text-right">Lignes</th>
                <th>Statut</th>
                <th>Créée le</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {orders.map((po) => (
                <tr key={po.id}>
                  <td className="font-mono text-xs">{po.po_number}</td>
                  <td>{po.supplier_name}</td>
                  <td className="text-right tabular-nums">{po.line_count}</td>
                  <td>
                    <span className={STATUS_BADGE[po.status] ?? 'badge-neutral'}>{STATUS_LABEL[po.status] ?? po.status}</span>
                  </td>
                  <td className="text-ink-soft">{new Date(po.created_at).toLocaleDateString('fr-FR')}</td>
                  <td className="text-right">
                    <button onClick={() => openDetail(po)} className="text-brand-600 dark:text-brand-400 hover:underline text-xs font-semibold">
                      Ouvrir
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {creating && (
        <Modal title="Nouvelle commande fournisseur" onClose={() => setCreating(false)} width="w-[560px]">
          <label className="label">Fournisseur</label>
          <select className="select mb-3" value={supplierId} onChange={(e) => setSupplierId(Number(e.target.value))}>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <label className="label">Notes</label>
          <input className="input mb-3" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optionnel" />

          <label className="label">Ajouter des produits</label>
          <div className="relative mb-2">
            <IconSearch size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none" />
            <input value={productQuery} onChange={(e) => setProductQuery(e.target.value)} placeholder="Nom, SKU…" className="input !pl-9" />
          </div>
          {productResults.length > 0 && (
            <div className="space-y-1 max-h-40 overflow-y-auto scrollbar-thin mb-3">
              {productResults.map((p) => (
                <button key={p.id} onClick={() => addLine(p)} className="w-full text-left flex justify-between px-3 py-2 rounded-lg hover:bg-surface-alt border border-line text-sm">
                  <span>{p.name}</span>
                  <span className="text-ink-faint font-mono text-xs">{p.sku}</span>
                </button>
              ))}
            </div>
          )}

          {draftLines.length > 0 && (
            <div className="table-wrap mb-3">
              <table className="table">
                <thead>
                  <tr>
                    <th>Produit</th>
                    <th className="w-24 text-right">Qté</th>
                    <th className="w-28 text-right">Coût unit.</th>
                    <th className="w-8"></th>
                  </tr>
                </thead>
                <tbody>
                  {draftLines.map((l, i) => (
                    <tr key={l.product_id}>
                      <td className="truncate max-w-[220px]">{l.name}</td>
                      <td>
                        <input
                          type="number"
                          step="0.001"
                          className="input !py-1 text-right tabular-nums"
                          value={l.qty_ordered}
                          onChange={(e) => updateLine(i, 'qty_ordered', e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          step="0.001"
                          className="input !py-1 text-right tabular-nums"
                          value={l.unit_cost}
                          onChange={(e) => updateLine(i, 'unit_cost', e.target.value)}
                        />
                      </td>
                      <td className="text-right">
                        <button onClick={() => removeLine(i)} className="text-red-600 dark:text-red-400">
                          <IconTrash size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {error && (
            <p className="text-xs text-red-600 dark:text-red-400 mb-3 flex items-center gap-1.5">
              <IconAlertCircle size={13} /> {error}
            </p>
          )}
          <div className="flex gap-2">
            <button onClick={() => setCreating(false)} className="btn-secondary btn-md flex-1">
              Annuler
            </button>
            <button onClick={submitOrder} className="btn-primary btn-md flex-1">
              Créer la commande
            </button>
          </div>
        </Modal>
      )}

      {detail && (
        <Modal
          title={detail.po.po_number}
          subtitle={`${detail.po.supplier_name} — ${STATUS_LABEL[detail.po.status] ?? detail.po.status}`}
          onClose={() => setDetail(null)}
          width="w-[560px]"
        >
          <div className="table-wrap mb-4">
            <table className="table">
              <thead>
                <tr>
                  <th>Produit</th>
                  <th className="text-right">Commandé</th>
                  <th className="text-right">Reçu</th>
                  {canReceive && <th className="w-28 text-right">À recevoir</th>}
                </tr>
              </thead>
              <tbody>
                {detail.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="truncate max-w-[200px]">{l.product_name}</td>
                    <td className="text-right tabular-nums">{l.qty_ordered}</td>
                    <td className="text-right tabular-nums">{l.qty_received}</td>
                    {canReceive && (
                      <td>
                        <input
                          type="number"
                          step="0.001"
                          className="input !py-1 text-right tabular-nums"
                          value={receiveQty[l.id] ?? ''}
                          onChange={(e) => setReceiveQty({ ...receiveQty, [l.id]: e.target.value })}
                        />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {detail.po.notes && <p className="text-xs text-ink-soft mb-4">Notes : {detail.po.notes}</p>}

          {canManage && (
            <div className="flex gap-2">
              {detail.po.status === 'draft' && (
                <button onClick={markOrdered} className="btn-primary btn-md flex-1">
                  <IconCheck size={14} /> Marquer comme commandée
                </button>
              )}
              {canReceive && (
                <button onClick={confirmReceive} className="btn-primary btn-md flex-1">
                  <IconCheck size={14} /> Confirmer la réception
                </button>
              )}
              {!['received', 'cancelled'].includes(detail.po.status) && (
                <button onClick={cancelOrder} className="btn-danger-soft btn-md !px-3" title="Annuler la commande">
                  <IconXCircle size={15} />
                </button>
              )}
            </div>
          )}
        </Modal>
      )}
      <ToastHost toast={toast} />
    </div>
  );
}
