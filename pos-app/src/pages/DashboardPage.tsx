import { useEffect, useMemo, useState } from 'react';
import { IconTrendingUp, IconReceipt, IconTag, IconRefund, IconPackage, IconAlertTriangle } from '../components/icons';

type RangeKey = 'today' | '7d' | '30d';

const RANGES: { key: RangeKey; label: string; days: number }[] = [
  { key: 'today', label: "Aujourd'hui", days: 1 },
  { key: '7d', label: '7 jours', days: 7 },
  { key: '30d', label: '30 jours', days: 30 },
];

export default function DashboardPage() {
  const [range, setRange] = useState<RangeKey>('today');
  const [summary, setSummary] = useState<any>(null);
  const [byProduct, setByProduct] = useState<any[]>([]);
  const [byProductFull, setByProductFull] = useState<any[]>([]);
  const [byCategory, setByCategory] = useState<any[]>([]);
  const [byDay, setByDay] = useState<any[]>([]);
  const [lowStock, setLowStock] = useState<any[]>([]);
  const [outOfStock, setOutOfStock] = useState<any[]>([]);

  const days = RANGES.find((r) => r.key === range)!.days;

  async function load() {
    const to = new Date();
    const from = new Date();
    from.setDate(from.getDate() - (days - 1));
    from.setHours(0, 0, 0, 0);
    const fromIso = from.toISOString();
    const toIso = to.toISOString();

    setSummary(await window.api.reports.salesSummary(fromIso, toIso));
    setByProduct(await window.api.reports.byProduct(fromIso, toIso, 6));
    setByProductFull(await window.api.reports.byProduct(fromIso, toIso, 1000));
    setByCategory(await window.api.reports.byCategory(fromIso, toIso));
    setByDay(await window.api.reports.byDay(fromIso, toIso));
    setLowStock(await window.api.inventory.lowStock());
    setOutOfStock(await window.api.inventory.outOfStock());
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range]);

  const currency = 'TND';

  const margin = useMemo(() => {
    let known = 0;
    let profit = 0;
    for (const p of byProductFull) {
      if (p.purchase_price != null) {
        known++;
        profit += p.revenue - p.qty_sold * p.purchase_price;
      }
    }
    return { profit, coverage: byProductFull.length > 0 ? known / byProductFull.length : 0 };
  }, [byProductFull]);

  return (
    <div className="h-full p-6 overflow-y-auto scrollbar-thin">
      <div className="flex items-center justify-between mb-5">
        <h1 className="text-xl font-bold">Tableau de bord</h1>
        <div className="flex gap-1 bg-surface-alt rounded-lg p-1">
          {RANGES.map((r) => (
            <button
              key={r.key}
              onClick={() => setRange(r.key)}
              className={`text-xs font-semibold px-3 py-1.5 rounded-md transition-colors ${range === r.key ? 'bg-surface shadow-xs text-ink' : 'text-ink-soft hover:text-ink'}`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {summary && (
        <div className="grid grid-cols-3 lg:grid-cols-6 gap-3 mb-5">
          <Kpi icon={IconReceipt} label="Chiffre d'affaires" value={`${summary.summary.revenue.toFixed(3)} ${currency}`} />
          <Kpi icon={IconTrendingUp} label="Transactions" value={String(summary.summary.transactions)} />
          <Kpi icon={IconReceipt} label="Panier moyen" value={`${summary.summary.avg_basket.toFixed(3)} ${currency}`} />
          <Kpi
            icon={IconTrendingUp}
            label="Marge brute"
            value={margin.coverage > 0 ? `${margin.profit.toFixed(3)} ${currency}` : 'N/A'}
            hint={margin.coverage > 0 && margin.coverage < 1 ? `${Math.round(margin.coverage * 100)}% des produits ont un prix d'achat` : undefined}
          />
          <Kpi icon={IconTag} label="Remises" value={`${summary.summary.discounts.toFixed(3)} ${currency}`} tone="warn" />
          <Kpi icon={IconRefund} label="Remboursements" value={`${summary.refunds.count} · ${summary.refunds.total.toFixed(3)}`} tone="danger" />
        </div>
      )}

      <div className="grid grid-cols-3 gap-4">
        <section className="card p-4 col-span-2">
          <h2 className="font-bold text-sm mb-3">Évolution des ventes</h2>
          <DayBars items={byDay.map((d) => ({ label: d.day.slice(5), value: d.revenue }))} />
        </section>

        <section className="card p-4">
          <h2 className="font-bold text-sm mb-3">Paiements</h2>
          {summary?.byPaymentMethod.length ? (
            summary.byPaymentMethod.map((m: any) => (
              <div key={m.method} className="flex justify-between text-sm py-1.5 border-b border-line last:border-0">
                <span className="capitalize text-ink-soft">{m.method === 'cash' ? 'Espèces' : m.method === 'card' ? 'Carte' : 'Autre'}</span>
                <span className="font-semibold tabular-nums">{m.total.toFixed(3)}</span>
              </div>
            ))
          ) : (
            <p className="text-sm text-ink-faint">Aucune vente sur la période.</p>
          )}
        </section>

        <section className="card p-4">
          <h2 className="font-bold text-sm mb-3">Meilleures ventes</h2>
          {byProduct.length === 0 && <p className="text-sm text-ink-faint">Aucune vente pour le moment.</p>}
          {byProduct.map((p, i) => (
            <div key={p.sku} className="flex items-center gap-2.5 py-1.5">
              <span className="w-5 text-xs font-bold text-ink-faint">{i + 1}</span>
              <span className="flex-1 min-w-0 text-sm truncate">{p.product_name}</span>
              <span className="text-xs text-ink-faint tabular-nums">{p.qty_sold}u</span>
              <span className="text-sm font-semibold tabular-nums w-20 text-right">{p.revenue.toFixed(3)}</span>
            </div>
          ))}
        </section>

        <section className="card p-4">
          <h2 className="font-bold text-sm mb-3">Meilleures catégories</h2>
          {byCategory.length === 0 && <p className="text-sm text-ink-faint">Aucune vente pour le moment.</p>}
          {byCategory.slice(0, 6).map((c) => (
            <div key={c.category} className="flex justify-between text-sm py-1.5">
              <span className="text-ink-soft truncate">{c.category ?? '(non classé)'}</span>
              <span className="font-semibold tabular-nums">{c.revenue.toFixed(3)}</span>
            </div>
          ))}
        </section>

        <section className="card p-4">
          <h2 className="font-bold text-sm mb-3 flex items-center gap-2 text-amber-700 dark:text-amber-400">
            <IconAlertTriangle size={15} /> Stock bas ({lowStock.length})
          </h2>
          {lowStock.slice(0, 6).map((p) => (
            <div key={p.id} className="flex justify-between text-sm py-1">
              <span className="truncate">{p.name}</span>
              <span className="font-semibold tabular-nums">{p.stock_qty}</span>
            </div>
          ))}
          {lowStock.length === 0 && <p className="text-sm text-ink-faint">Aucun produit en stock bas.</p>}
        </section>

        <section className="card p-4">
          <h2 className="font-bold text-sm mb-3 flex items-center gap-2 text-red-700 dark:text-red-400">
            <IconPackage size={15} /> Rupture de stock ({outOfStock.length})
          </h2>
          {outOfStock.slice(0, 6).map((p) => (
            <div key={p.id} className="text-sm py-1 truncate">
              {p.name}
            </div>
          ))}
          {outOfStock.length === 0 && <p className="text-sm text-ink-faint">Aucune rupture de stock.</p>}
        </section>
      </div>
    </div>
  );
}

function Kpi({
  icon: Icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: (p: any) => JSX.Element;
  label: string;
  value: string;
  hint?: string;
  tone?: 'warn' | 'danger';
}) {
  const toneClass = tone === 'warn' ? 'text-amber-600 dark:text-amber-400' : tone === 'danger' ? 'text-red-600 dark:text-red-400' : 'text-ink';
  return (
    <div className="card p-4">
      <div className="flex items-center gap-1.5 text-ink-faint mb-1.5">
        <Icon size={13} />
        <span className="text-[11px] font-semibold uppercase tracking-wide">{label}</span>
      </div>
      <div className={`text-lg font-extrabold tabular-nums truncate ${toneClass}`}>{value}</div>
      {hint && <div className="text-[10px] text-ink-faint mt-1 leading-tight">{hint}</div>}
    </div>
  );
}

function DayBars({ items }: { items: { label: string; value: number }[] }) {
  if (items.length === 0) return <p className="text-sm text-ink-faint py-8 text-center">Aucune vente sur la période.</p>;
  const max = Math.max(...items.map((i) => i.value), 0.001);
  return (
    <div className="flex items-end gap-1.5 h-40">
      {items.map((i) => (
        <div key={i.label} className="flex-1 flex flex-col items-center justify-end gap-1.5 group">
          <span className="text-[10px] text-ink-faint tabular-nums opacity-0 group-hover:opacity-100 transition-opacity">{i.value.toFixed(1)}</span>
          <div className="w-full rounded-t-md bg-brand-500/80 hover:bg-brand-600 transition-colors" style={{ height: `${Math.max(3, (i.value / max) * 100)}%` }} />
          <span className="text-[10px] text-ink-faint">{i.label}</span>
        </div>
      ))}
    </div>
  );
}
