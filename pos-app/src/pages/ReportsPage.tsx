import { useEffect, useState } from 'react';
import { IconDownload, IconTrendingUp, IconTag, IconRefund, IconReceipt } from '../components/icons';

function fmtDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

const PRESETS: { key: string; label: string; range: () => [Date, Date] }[] = [
  { key: 'today', label: "Aujourd'hui", range: () => [new Date(), new Date()] },
  {
    key: 'yesterday',
    label: 'Hier',
    range: () => {
      const d = new Date();
      d.setDate(d.getDate() - 1);
      return [d, d];
    },
  },
  {
    key: 'week',
    label: 'Cette semaine',
    range: () => {
      const end = new Date();
      const start = new Date();
      const day = (start.getDay() + 6) % 7; // Monday-start week
      start.setDate(start.getDate() - day);
      return [start, end];
    },
  },
  {
    key: 'month',
    label: 'Ce mois',
    range: () => {
      const end = new Date();
      const start = new Date(end.getFullYear(), end.getMonth(), 1);
      return [start, end];
    },
  },
];

export default function ReportsPage() {
  const today = new Date();
  const [from, setFrom] = useState(fmtDate(today));
  const [to, setTo] = useState(fmtDate(today));
  const [summary, setSummary] = useState<any>(null);
  const [byProduct, setByProduct] = useState<any[]>([]);
  const [byCategory, setByCategory] = useState<any[]>([]);
  const [byHour, setByHour] = useState<any[]>([]);
  const [byDay, setByDay] = useState<any[]>([]);
  const [stockValue, setStockValue] = useState<any>(null);

  async function load() {
    const fromIso = `${from} 00:00:00`;
    const toIso = `${to} 23:59:59`;
    setSummary(await window.api.reports.salesSummary(fromIso, toIso));
    setByProduct(await window.api.reports.byProduct(fromIso, toIso, 20));
    setByCategory(await window.api.reports.byCategory(fromIso, toIso));
    setByHour(await window.api.reports.byHour(fromIso, toIso));
    setByDay(await window.api.reports.byDay(fromIso, toIso));
    setStockValue(await window.api.reports.stockValue());
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to]);

  function applyPreset(range: () => [Date, Date]) {
    const [start, end] = range();
    setFrom(fmtDate(start));
    setTo(fmtDate(end));
  }

  function exportCsv() {
    const rows = [['SKU', 'Produit', 'Qté vendue', 'CA'], ...byProduct.map((p) => [p.sku, p.product_name, p.qty_sold, p.revenue])];
    const csv = rows.map((r) => r.map((c) => `"${c}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ventes_par_produit_${from}_${to}.csv`;
    a.click();
  }

  return (
    <div className="h-full p-6 overflow-y-auto scrollbar-thin">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-xl font-bold">Rapports</h1>
        <button onClick={exportCsv} className="btn-secondary btn-sm">
          <IconDownload size={14} /> Exporter CSV
        </button>
      </div>

      <div className="flex gap-1.5 mb-3">
        {PRESETS.map((p) => (
          <button key={p.key} onClick={() => applyPreset(p.range)} className="text-xs px-3 py-1.5 rounded-full bg-surface-alt hover:bg-line-strong/40 font-medium text-ink-soft hover:text-ink transition-colors">
            {p.label}
          </button>
        ))}
      </div>

      <div className="flex gap-2 items-end mb-5">
        <div>
          <label className="label">Du</label>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input !py-2" />
        </div>
        <div>
          <label className="label">Au</label>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input !py-2" />
        </div>
      </div>

      {summary && (
        <div className="grid grid-cols-5 gap-3 mb-4">
          <Stat icon={IconReceipt} label="Transactions" value={summary.summary.transactions} />
          <Stat icon={IconTrendingUp} label="Chiffre d'affaires" value={`${summary.summary.revenue.toFixed(3)} TND`} />
          <Stat icon={IconReceipt} label="Panier moyen" value={`${summary.summary.avg_basket.toFixed(3)} TND`} />
          <Stat icon={IconTag} label="Remises" value={`${summary.summary.discounts.toFixed(3)} TND`} tone="warn" />
          <Stat icon={IconRefund} label="Remboursements" value={`${summary.refunds.count} (${summary.refunds.total.toFixed(3)} TND)`} tone="danger" />
        </div>
      )}

      {stockValue && (
        <div className="grid grid-cols-3 gap-3 mb-6">
          <Stat label="Valeur stock (vente)" value={`${stockValue.retail_value.toFixed(3)} TND`} />
          <Stat label="Valeur stock (achat)" value={stockValue.cost_value ? `${stockValue.cost_value.toFixed(3)} TND` : "N/A (prix d'achat non saisis)"} />
          <Stat label="Unités en stock" value={stockValue.total_units} />
        </div>
      )}

      <div className="grid grid-cols-2 gap-4">
        <section className="card p-4">
          <h2 className="font-bold text-sm mb-2.5">Ventes par méthode de paiement</h2>
          {summary?.byPaymentMethod.map((m: any) => (
            <div key={m.method} className="flex justify-between text-sm py-1.5 border-b border-line last:border-0">
              <span className="capitalize text-ink-soft">{m.method}</span>
              <span className="font-semibold tabular-nums">{m.total.toFixed(3)} TND</span>
            </div>
          ))}
        </section>
        <section className="card p-4">
          <h2 className="font-bold text-sm mb-2.5">Ventes par caissier</h2>
          {summary?.byCashier.map((c: any) => (
            <div key={c.full_name} className="flex justify-between text-sm py-1.5 border-b border-line last:border-0">
              <span className="text-ink-soft">{c.full_name}</span>
              <span className="font-semibold tabular-nums">
                {c.transactions} · {c.revenue.toFixed(3)} TND
              </span>
            </div>
          ))}
        </section>
        <section className="card p-4 col-span-2">
          <h2 className="font-bold text-sm mb-2.5">Meilleures ventes (produits)</h2>
          <table className="table !border-none">
            <thead>
              <tr>
                <th>Produit</th>
                <th className="text-right">Qté</th>
                <th className="text-right">CA</th>
                <th className="text-right">Marge</th>
              </tr>
            </thead>
            <tbody>
              {byProduct.map((p) => (
                <tr key={p.sku}>
                  <td>{p.product_name}</td>
                  <td className="text-right tabular-nums">{p.qty_sold}</td>
                  <td className="text-right tabular-nums">{p.revenue.toFixed(3)}</td>
                  <td className="text-right tabular-nums">{p.purchase_price != null ? (p.revenue - p.qty_sold * p.purchase_price).toFixed(3) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="card p-4 col-span-2">
          <h2 className="font-bold text-sm mb-2.5">Ventes par catégorie</h2>
          {byCategory.map((c) => (
            <div key={c.category} className="flex justify-between text-sm py-1.5 border-b border-line last:border-0">
              <span className="text-ink-soft">{c.category ?? '(non classé)'}</span>
              <span className="font-semibold tabular-nums">
                {c.qty_sold} unités · {c.revenue.toFixed(3)} TND
              </span>
            </div>
          ))}
        </section>
        <section className="card p-4">
          <h2 className="font-bold text-sm mb-2.5">Ventes par heure</h2>
          <BarList items={byHour.map((h) => ({ label: `${String(h.hour).padStart(2, '0')}h`, value: h.revenue }))} />
        </section>
        <section className="card p-4">
          <h2 className="font-bold text-sm mb-2.5">Ventes par jour</h2>
          <BarList items={byDay.map((d) => ({ label: d.day, value: d.revenue }))} />
        </section>
      </div>
    </div>
  );
}

function Stat({ icon: Icon, label, value, tone }: { icon?: (p: any) => JSX.Element; label: string; value: React.ReactNode; tone?: 'warn' | 'danger' }) {
  const toneClass = tone === 'warn' ? 'text-amber-600 dark:text-amber-400' : tone === 'danger' ? 'text-red-600 dark:text-red-400' : 'text-ink';
  return (
    <div className="card p-4">
      <div className="flex items-center gap-1.5 text-ink-faint mb-1">
        {Icon && <Icon size={13} />}
        <span className="text-[11px] font-semibold uppercase tracking-wide">{label}</span>
      </div>
      <div className={`text-lg font-bold tabular-nums ${toneClass}`}>{value}</div>
    </div>
  );
}

function BarList({ items }: { items: { label: string; value: number }[] }) {
  if (items.length === 0) return <p className="text-sm text-ink-faint">Aucune donnée sur cette période.</p>;
  const max = Math.max(...items.map((i) => i.value), 0.001);
  return (
    <div className="space-y-1.5 max-h-64 overflow-y-auto scrollbar-thin">
      {items.map((i) => (
        <div key={i.label} className="flex items-center gap-2 text-xs">
          <span className="w-14 shrink-0 text-ink-faint">{i.label}</span>
          <div className="flex-1 bg-surface-alt rounded h-4 overflow-hidden">
            <div className="bg-brand-500 h-full rounded" style={{ width: `${(i.value / max) * 100}%` }} />
          </div>
          <span className="w-20 shrink-0 text-right font-medium tabular-nums">{i.value.toFixed(3)}</span>
        </div>
      ))}
    </div>
  );
}
