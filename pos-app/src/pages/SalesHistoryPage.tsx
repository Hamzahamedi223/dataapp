import { useEffect, useState } from 'react';
import { useAuthStore } from '../store/authStore';
import { buildReceiptHtml } from '../lib/receipt';
import { hasPermission } from '../../shared/types';
import { useToast, ToastHost } from '../components/Toast';
import { IconSearch, IconPrinter, IconReceipt, IconRefund, IconAlertCircle } from '../components/icons';

const STATUS_LABEL: Record<string, string> = {
  completed: 'Terminée',
  suspended: 'Suspendue',
  cancelled: 'Annulée',
  refunded: 'Remboursée',
  partially_refunded: 'Partiellement remboursée',
};

function statusBadge(status: string) {
  if (status === 'completed') return 'badge-success';
  if (status === 'refunded' || status === 'cancelled') return 'badge-danger';
  if (status === 'partially_refunded') return 'badge-warn';
  return 'badge-neutral';
}

export default function SalesHistoryPage() {
  const user = useAuthStore((s) => s.user)!;
  const [sales, setSales] = useState<any[]>([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<any | null>(null);
  const [refundQtys, setRefundQtys] = useState<Record<number, number>>({});
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { toast, show: showToast } = useToast();
  const canRefund = hasPermission(user.role, 'sale.refund');
  const canCancel = hasPermission(user.role, 'sale.cancel.completed');

  async function load() {
    setSales(await window.api.sales.list({ limit: 100, query: query || undefined }));
  }
  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  async function openSale(saleId: number) {
    const detail = await window.api.sales.get(saleId);
    setSelected(detail);
    setRefundQtys({});
    setReason('');
    setError(null);
  }

  async function reprint() {
    if (!selected) return;
    const settings = await window.api.settings.get();
    const html = buildReceiptHtml({
      storeName: settings.store_name,
      storeAddress: settings.store_address,
      storePhone: settings.store_phone,
      saleNumber: selected.sale.sale_number,
      createdAt: selected.sale.completed_at ?? selected.sale.created_at,
      cashierName: '',
      registerName: '',
      lines: selected.lines,
      subtotal: selected.sale.subtotal,
      discountTotal: selected.sale.discount_total,
      vatTotal: selected.sale.vat_total,
      grandTotal: selected.sale.grand_total,
      payments: selected.payments,
      currency: settings.currency,
      footer: settings.receipt_footer,
    });
    await window.api.print.receipt(html);
    showToast('Ticket envoyé à l’imprimante.', 'success');
  }

  async function submitRefund(lines: { sale_line_id: number; qty: number }[], cancelReason?: string) {
    if (!selected) return;
    setError(null);
    if (lines.length === 0) {
      setError('Sélectionnez au moins une quantité à rembourser.');
      return;
    }
    try {
      const regs = await window.api.registers.list();
      const session = await window.api.cash.currentSession(regs[0].id);
      if (!session) {
        setError('Ouvrez une session de caisse pour effectuer un remboursement.');
        return;
      }
      const refund = await window.api.refunds.create({ sale_id: selected.sale.id, lines, reason: cancelReason ?? reason, user_id: user.id, session_id: session.id });
      await openSale(selected.sale.id);
      load();
      showToast(`Remboursement ${refund.refund_number} enregistré — ${refund.total_amount.toFixed(3)} restitués.`, 'success');
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function cancelCompletedSale() {
    if (!selected) return;
    if (!confirm(`Annuler entièrement la vente ${selected.sale.sale_number} ? Le stock sera restauré et un remboursement total sera enregistré.`)) return;
    const lines = selected.lines
      .filter((l: any) => l.returned_qty < l.qty)
      .map((l: any) => ({ sale_line_id: l.id, qty: l.qty - l.returned_qty }));
    await submitRefund(lines, `Annulation de vente par ${user.full_name}`);
  }

  const refundLinesSelected = Object.values(refundQtys).some((q) => q > 0);
  const refundPreviewAmount = selected
    ? selected.lines.reduce((sum: number, l: any) => {
        const qty = refundQtys[l.id] ?? 0;
        if (qty <= 0) return sum;
        const unitNet = l.qty > 0 ? l.line_total / l.qty : 0;
        return sum + unitNet * qty;
      }, 0)
    : 0;

  return (
    <div className="h-full flex min-h-0">
      <div className="w-80 shrink-0 border-r border-line bg-surface flex flex-col min-h-0">
        <div className="p-3.5 border-b border-line shrink-0">
          <h1 className="text-sm font-bold mb-2.5">Ventes récentes</h1>
          <div className="relative">
            <IconSearch size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="N° de ticket…" className="input !pl-9 !py-2 text-sm" />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto scrollbar-thin">
          {sales.length === 0 && <p className="text-sm text-ink-faint text-center py-8 px-4">Aucune vente trouvée.</p>}
          {sales.map((s) => (
            <button
              key={s.id}
              onClick={() => openSale(s.id)}
              className={`w-full text-left px-3.5 py-3 border-b border-line hover:bg-surface-alt transition-colors ${selected?.sale.id === s.id ? 'bg-brand-500/[0.06]' : ''}`}
            >
              <div className="flex justify-between items-center text-sm font-semibold">
                <span className="font-mono">{s.sale_number}</span>
                <span className="tabular-nums">{s.grand_total.toFixed(3)}</span>
              </div>
              <div className="flex justify-between items-center mt-1">
                <span className="text-xs text-ink-faint">{new Date(s.created_at).toLocaleString('fr-TN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                <span className={statusBadge(s.status)}>{STATUS_LABEL[s.status] ?? s.status}</span>
              </div>
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 min-w-0 overflow-y-auto scrollbar-thin p-6">
        {!selected ? (
          <div className="empty-state h-full justify-center">
            <div className="w-14 h-14 rounded-2xl bg-surface-alt flex items-center justify-center text-ink-faint">
              <IconReceipt size={26} />
            </div>
            <div>
              <div className="text-base font-semibold text-ink">Aucune vente sélectionnée</div>
              <div className="text-sm text-ink-soft mt-0.5">Choisissez un ticket dans la liste pour voir le détail ou lancer un retour.</div>
            </div>
          </div>
        ) : (
          <>
            <div className="flex justify-between items-start mb-5">
              <div>
                <div className="flex items-center gap-2.5">
                  <h2 className="text-xl font-bold font-mono">{selected.sale.sale_number}</h2>
                  <span className={statusBadge(selected.sale.status)}>{STATUS_LABEL[selected.sale.status] ?? selected.sale.status}</span>
                </div>
                <p className="text-sm text-ink-faint mt-1">{new Date(selected.sale.created_at).toLocaleString('fr-TN')}</p>
              </div>
              <div className="flex gap-2">
                {canCancel && selected.sale.status === 'completed' && (
                  <button onClick={cancelCompletedSale} className="btn-danger-soft btn-sm">
                    Annuler la vente
                  </button>
                )}
                <button onClick={reprint} className="btn-secondary btn-sm">
                  <IconPrinter size={15} /> Réimprimer
                </button>
              </div>
            </div>

            <div className="table-wrap mb-5">
              <table className="table">
                <thead>
                  <tr>
                    <th>Produit</th>
                    <th className="text-right">Qté</th>
                    <th className="text-right">Retourné</th>
                    <th className="text-right">Total</th>
                    {canRefund && selected.sale.status !== 'cancelled' && <th className="text-right">Retour</th>}
                  </tr>
                </thead>
                <tbody>
                  {selected.lines.map((l: any) => (
                    <tr key={l.id}>
                      <td className="font-medium">{l.product_name}</td>
                      <td className="text-right tabular-nums">{l.qty}</td>
                      <td className="text-right tabular-nums text-ink-faint">{l.returned_qty}</td>
                      <td className="text-right tabular-nums font-semibold">{l.line_total.toFixed(3)}</td>
                      {canRefund && selected.sale.status !== 'cancelled' && (
                        <td className="text-right">
                          <input
                            type="number"
                            min={0}
                            max={l.qty - l.returned_qty}
                            value={refundQtys[l.id] ?? 0}
                            onChange={(e) => setRefundQtys({ ...refundQtys, [l.id]: parseFloat(e.target.value) || 0 })}
                            className="w-16 text-right border border-line rounded-lg px-2 py-1 bg-surface tabular-nums disabled:opacity-30"
                            disabled={l.returned_qty >= l.qty}
                          />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {canRefund && selected.sale.status !== 'cancelled' && (
              <div className="card p-4">
                <h3 className="font-bold text-sm flex items-center gap-2 mb-3 text-red-700 dark:text-red-400">
                  <IconRefund size={16} /> Remboursement / Retour
                </h3>
                <input
                  placeholder="Motif du remboursement"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="input mb-3"
                />
                {refundLinesSelected && (
                  <div className="flex items-center justify-between bg-red-500/10 rounded-lg px-3.5 py-2.5 mb-3">
                    <span className="text-sm text-red-700 dark:text-red-400 font-medium">Montant à rembourser</span>
                    <span className="text-lg font-bold text-red-700 dark:text-red-400 tabular-nums">{refundPreviewAmount.toFixed(3)}</span>
                  </div>
                )}
                {error && (
                  <div className="flex items-center gap-2 text-sm text-red-600 dark:text-red-400 mb-3">
                    <IconAlertCircle size={15} /> {error}
                  </div>
                )}
                <button
                  disabled={!refundLinesSelected}
                  onClick={() =>
                    submitRefund(
                      Object.entries(refundQtys)
                        .filter(([, qty]) => qty > 0)
                        .map(([sale_line_id, qty]) => ({ sale_line_id: parseInt(sale_line_id), qty }))
                    )
                  }
                  className="btn-danger btn-md w-full"
                >
                  Effectuer le remboursement
                </button>
              </div>
            )}
          </>
        )}
      </div>
      <ToastHost toast={toast} />
    </div>
  );
}
