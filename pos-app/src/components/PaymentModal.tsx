import { useMemo, useState } from 'react';
import { computePaymentSummary } from '../../shared/calc';
import type { PaymentInput, PaymentMethod } from '../../shared/types';
import { IconCash, IconCard, IconSplit, IconX, IconCheck, IconAlertCircle } from './icons';

interface Props {
  grandTotal: number;
  currency?: string;
  onCancel: () => void;
  onConfirm: (payments: PaymentInput[]) => Promise<void>;
}

const QUICK_CASH_STEPS = [1, 5, 10, 20, 50];

const METHODS: { key: PaymentMethod; label: string; icon: (p: any) => JSX.Element }[] = [
  { key: 'cash', label: 'Espèces', icon: IconCash },
  { key: 'card', label: 'Carte', icon: IconCard },
  { key: 'other', label: 'Autre', icon: IconSplit },
];

export default function PaymentModal({ grandTotal, currency = 'TND', onCancel, onConfirm }: Props) {
  const [payments, setPayments] = useState<PaymentInput[]>([]);
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [amountStr, setAmountStr] = useState(grandTotal.toFixed(3));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const summary = useMemo(() => computePaymentSummary(payments, grandTotal), [payments, grandTotal]);
  const isSplit = payments.length > 0 && summary.remaining > 0.001;

  function addPayment() {
    const amount = parseFloat(amountStr);
    if (isNaN(amount) || amount <= 0) return;
    const applied = Math.min(amount, Math.max(0, summary.remaining));
    const next: PaymentInput = method === 'cash' ? { method, amount: applied, amount_received: amount } : { method, amount: applied };
    const newPayments = [...payments, next];
    setPayments(newPayments);
    const remaining = computePaymentSummary(newPayments, grandTotal).remaining;
    setAmountStr(Math.max(0, remaining).toFixed(3));
  }

  function bumpAmount(delta: number) {
    const cur = parseFloat(amountStr) || 0;
    setAmountStr(Math.max(0, cur + delta).toFixed(3));
  }

  function removePayment(i: number) {
    const newPayments = payments.filter((_, idx) => idx !== i);
    setPayments(newPayments);
    setAmountStr(computePaymentSummary(newPayments, grandTotal).remaining.toFixed(3));
  }

  async function confirm() {
    if (!summary.isFullyPaid) {
      setError('Le montant payé ne couvre pas le total.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm(payments);
      setSuccess(true);
      // Brief, satisfying confirmation before handing control back — printing
      // (if any) continues in the background, it doesn't block this.
      setTimeout(onCancel, 900);
    } catch (err: any) {
      setError(err.message ?? 'Le paiement n’a pas pu être finalisé.');
      setSubmitting(false);
    }
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (submitting || success) return;
    if (e.key === 'Escape') onCancel();
    if (e.key === 'Enter') {
      e.preventDefault();
      if (summary.isFullyPaid) confirm();
      else addPayment();
    }
  }

  const progressPct = grandTotal > 0 ? Math.min(100, (summary.totalPaid / grandTotal) * 100) : 0;

  return (
    <div className="modal-overlay" onKeyDown={onKeyDown}>
      <div className="modal-panel w-[560px] animate-pop overflow-hidden">
        {success ? (
          <div className="flex flex-col items-center justify-center text-center py-16 px-8">
            <div className="w-16 h-16 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-4 animate-pop">
              <IconCheck size={30} />
            </div>
            <div className="text-xl font-bold text-ink">Paiement accepté</div>
            <div className="text-sm text-ink-soft mt-1">Impression du ticket…</div>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between px-6 py-4 border-b border-line">
              <h2 className="text-base font-bold">Paiement</h2>
              <button onClick={onCancel} className="btn-ghost btn-xs !px-2">
                <IconX size={16} />
              </button>
            </div>

            <div className="px-6 pt-5 pb-4 text-center border-b border-line bg-surface-alt/40">
              <div className="text-xs font-semibold uppercase tracking-wide text-ink-soft mb-1">Total à payer</div>
              <div className="text-5xl font-extrabold text-ink tabular-nums">
                {grandTotal.toFixed(3)} <span className="text-2xl text-ink-soft">{currency}</span>
              </div>
              {payments.length > 0 && (
                <div className="mt-3 max-w-xs mx-auto">
                  <div className="h-1.5 rounded-full bg-surface-alt overflow-hidden">
                    <div className={`h-full rounded-full transition-all ${summary.isFullyPaid ? 'bg-emerald-500' : 'bg-brand-500'}`} style={{ width: `${progressPct}%` }} />
                  </div>
                  <div className="flex justify-between text-[11px] text-ink-faint mt-1 tabular-nums">
                    <span>{summary.totalPaid.toFixed(3)} payé</span>
                    <span>{summary.remaining > 0 ? `${summary.remaining.toFixed(3)} restant` : 'Complet'}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-5">
              <div className="grid grid-cols-3 gap-2 mb-4">
                {METHODS.map((m) => (
                  <button
                    key={m.key}
                    onClick={() => setMethod(m.key)}
                    className={`flex flex-col items-center gap-1.5 py-3.5 rounded-xl border-2 font-semibold text-sm transition-colors ${
                      method === m.key ? 'border-brand-600 bg-brand-500/[0.06] text-brand-700 dark:text-brand-300' : 'border-line text-ink-soft hover:border-line-strong'
                    }`}
                  >
                    <m.icon size={22} />
                    {m.label}
                  </button>
                ))}
              </div>

              <label className="label">{method === 'cash' ? 'Montant reçu' : 'Montant'}</label>
              <div className="flex gap-2 mb-2">
                <input
                  autoFocus
                  type="number"
                  step="0.001"
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value)}
                  className="input-lg flex-1 text-2xl font-bold tabular-nums text-center"
                />
                <button onClick={addPayment} className="btn-primary btn-lg shrink-0 px-6">
                  Ajouter
                </button>
              </div>

              {method === 'cash' && (
                <div className="flex flex-wrap gap-1.5 mb-1">
                  {QUICK_CASH_STEPS.map((v) => (
                    <button key={v} onClick={() => bumpAmount(v)} className="btn-secondary btn-xs">
                      +{v}
                    </button>
                  ))}
                  <button onClick={() => setAmountStr(Math.max(0, summary.remaining).toFixed(3))} className="btn-secondary btn-xs">
                    Montant exact
                  </button>
                </div>
              )}

              {payments.length > 0 && (
                <div className="mt-4 border border-line rounded-xl divide-y divide-line overflow-hidden">
                  {payments.map((p, i) => (
                    <div key={i} className="flex justify-between items-center px-3.5 py-2.5 text-sm">
                      <span className="flex items-center gap-2 font-medium">
                        {p.method === 'cash' ? <IconCash size={15} /> : p.method === 'card' ? <IconCard size={15} /> : <IconSplit size={15} />}
                        {p.method === 'cash' ? 'Espèces' : p.method === 'card' ? 'Carte' : 'Autre'}
                      </span>
                      <span className="tabular-nums font-semibold">
                        {p.amount.toFixed(3)} {currency}
                      </span>
                      <button onClick={() => removePayment(i)} className="text-ink-faint hover:text-red-600 text-xs font-medium ml-3">
                        Retirer
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {isSplit && (
                <div className="mt-3 badge-warn !text-xs">
                  <IconSplit size={12} /> Paiement fractionné — {summary.remaining.toFixed(3)} {currency} restant
                </div>
              )}

              {!isSplit && summary.change > 0 && (
                <div className="mt-4 flex items-center justify-between bg-emerald-500/10 rounded-xl px-4 py-3">
                  <span className="text-sm font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wide">Monnaie à rendre</span>
                  <span className="text-3xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {summary.change.toFixed(3)} {currency}
                  </span>
                </div>
              )}

              {error && (
                <div className="mt-4 flex items-start gap-2 bg-red-500/10 text-red-700 dark:text-red-400 rounded-xl px-4 py-3 text-sm">
                  <IconAlertCircle size={18} className="shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">Paiement impossible</div>
                    <div className="text-red-600/90 dark:text-red-400/80">{error}</div>
                  </div>
                </div>
              )}
            </div>

            <div className="flex gap-2 px-6 pb-6">
              <button onClick={onCancel} className="btn-secondary btn-lg flex-1">
                Annuler (Échap)
              </button>
              <button onClick={confirm} disabled={!summary.isFullyPaid || submitting} className="btn-success btn-lg flex-1">
                {submitting ? 'Validation…' : 'Valider (Entrée)'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
