import { useEffect, useState } from 'react';
import { useAuthStore } from '../store/authStore';
import { IconDownload, IconAlertCircle, IconCheckCircle } from '../components/icons';

const TARGET_FIELDS: { key: string; label: string; required?: boolean }[] = [
  { key: 'sku', label: 'Code-barres / SKU', required: true },
  { key: 'name', label: 'Nom du produit', required: true },
  { key: 'reference', label: 'Référence' },
  { key: 'selling_price', label: 'Prix de vente' },
  { key: 'promo_price', label: 'Prix promo' },
  { key: 'purchase_price', label: "Prix d'achat" },
  { key: 'vat_rate', label: 'TVA (%)' },
  { key: 'stock_qty', label: 'Quantité en stock' },
  { key: 'min_stock', label: 'Stock minimum' },
  { key: 'category', label: 'Catégorie' },
  { key: 'brand', label: 'Marque / Fournisseur' },
];

export default function ImportPage() {
  const user = useAuthStore((s) => s.user)!;
  const [filePath, setFilePath] = useState<string | null>(null);
  const [preview, setPreview] = useState<any | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [updateExisting, setUpdateExisting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any | null>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function loadHistory() {
    setHistory(await window.api.import.history(user.id, 20));
  }
  useEffect(() => {
    loadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function pickFile() {
    setError(null);
    setResult(null);
    try {
      const path = await window.api.dialogs.pickOpenPath(user.id, ['csv', 'json']);
      if (!path) return;
      setFilePath(path);
      const p = await window.api.import.preview(user.id, path);
      setPreview(p);
      const autoMap: Record<string, string> = {};
      for (const f of TARGET_FIELDS) {
        const match = p.columns.find((c: string) => c.toLowerCase().replace(/[^a-z]/g, '') === f.key.replace(/_/g, ''));
        if (match) autoMap[f.key] = match;
      }
      setMapping(autoMap);
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function commit() {
    setError(null);
    setBusy(true);
    try {
      if (!mapping.sku || !mapping.name) {
        setError('Associez au minimum les colonnes "Code-barres/SKU" et "Nom du produit".');
        setBusy(false);
        return;
      }
      const settings = await window.api.settings.get();
      const res = await window.api.import.commit(user.id, {
        filePath,
        mapping,
        updateExisting,
        defaultVatRate: parseFloat(settings.default_vat_rate ?? '19'),
      });
      setResult(res);
      setPreview(null);
      setFilePath(null);
      loadHistory();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="h-full p-6 overflow-y-auto scrollbar-thin">
      <h1 className="text-xl font-bold mb-4">Import de produits</h1>

      {!preview && !result && (
        <div className="card p-8 mb-6 text-center">
          <div className="w-12 h-12 rounded-xl bg-brand-500/10 text-brand-600 dark:text-brand-400 flex items-center justify-center mx-auto mb-3">
            <IconDownload size={22} />
          </div>
          <p className="text-sm text-ink-soft mb-4">Importez un fichier CSV ou JSON de produits (mise à jour ou nouveaux articles).</p>
          <button onClick={pickFile} className="btn-primary btn-lg">
            Choisir un fichier…
          </button>
        </div>
      )}

      {error && (
        <div className="mb-4 flex items-center gap-2 text-sm text-red-600 dark:text-red-400 bg-red-500/10 px-3.5 py-2.5 rounded-lg">
          <IconAlertCircle size={15} /> {error}
        </div>
      )}

      {preview && (
        <div className="card p-5 mb-6">
          <h2 className="font-bold text-sm mb-1">
            Aperçu — {preview.totalRows} lignes, format {preview.format.toUpperCase()}
          </h2>
          <p className="text-xs text-ink-faint mb-4">Associez chaque champ à une colonne du fichier. Laissez vide pour ignorer.</p>

          <div className="grid grid-cols-2 gap-2 mb-4">
            {TARGET_FIELDS.map((f) => (
              <div key={f.key} className="flex items-center justify-between border border-line rounded-lg px-3 py-1.5">
                <span className="text-sm">
                  {f.label}
                  {f.required && <span className="text-red-500">*</span>}
                </span>
                <select value={mapping[f.key] ?? ''} onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value })} className="text-sm border border-line rounded px-2 py-1 bg-surface">
                  <option value="">— ignorer —</option>
                  {preview.columns.map((c: string) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <label className="flex items-center gap-2 mb-4 text-sm text-ink-soft">
            <input type="checkbox" checked={updateExisting} onChange={(e) => setUpdateExisting(e.target.checked)} />
            Mettre à jour les produits existants (même code-barres/SKU) — sinon ils sont ignorés comme doublons
          </label>

          <div className="overflow-x-auto mb-4 border border-line rounded-lg">
            <table className="text-xs">
              <thead className="bg-surface-alt text-ink-faint uppercase">
                <tr>
                  {preview.columns.map((c: string) => (
                    <th key={c} className="px-2.5 py-1.5 text-left whitespace-nowrap font-semibold">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.sampleRows.slice(0, 5).map((r: any, i: number) => (
                  <tr key={i} className="border-t border-line">
                    {preview.columns.map((c: string) => (
                      <td key={c} className="px-2.5 py-1.5 whitespace-nowrap max-w-[160px] truncate">
                        {String(r[c] ?? '')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => {
                setPreview(null);
                setFilePath(null);
              }}
              className="btn-secondary btn-md flex-1"
            >
              Annuler
            </button>
            <button disabled={busy} onClick={commit} className="btn-primary btn-md flex-1">
              {busy ? 'Import en cours…' : "Confirmer l'import"}
            </button>
          </div>
        </div>
      )}

      {result && (
        <div className="card p-5 mb-6">
          <h2 className="font-bold text-sm flex items-center gap-2 mb-3">
            <IconCheckCircle size={16} className="text-emerald-600 dark:text-emerald-400" /> Import terminé
          </h2>
          <div className="grid grid-cols-4 gap-3 mb-4">
            <StatBox label="Créés" value={result.created} tone="success" />
            <StatBox label="Mis à jour" value={result.updated} tone="brand" />
            <StatBox label="Ignorés (doublons)" value={result.skipped} tone="warn" />
            <StatBox label="Erreurs" value={result.errors.length} tone="danger" />
          </div>
          {result.errors.length > 0 && (
            <div className="max-h-40 overflow-y-auto scrollbar-thin text-xs border border-line rounded-lg p-3 mb-4">
              {result.errors.map((e: any, i: number) => (
                <div key={i} className="text-ink-soft">
                  Ligne {e.row}: {e.message}
                </div>
              ))}
            </div>
          )}
          <button onClick={() => setResult(null)} className="btn-secondary btn-sm">
            Nouvel import
          </button>
        </div>
      )}

      <h2 className="text-lg font-bold mb-3">Historique des imports</h2>
      <div className="table-wrap">
        {history.length === 0 ? (
          <div className="empty-state">
            <p className="text-sm text-ink-soft">Aucun import effectué.</p>
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Fichier</th>
                <th>Utilisateur</th>
                <th className="text-right">Créés</th>
                <th className="text-right">MàJ</th>
                <th className="text-right">Ignorés</th>
                <th className="text-right">Erreurs</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id}>
                  <td className="text-ink-soft whitespace-nowrap">{new Date(h.created_at).toLocaleString('fr-TN')}</td>
                  <td>{h.filename}</td>
                  <td>{h.user_name}</td>
                  <td className="text-right tabular-nums">{h.created_count}</td>
                  <td className="text-right tabular-nums">{h.updated_count}</td>
                  <td className="text-right tabular-nums">{h.skipped_count}</td>
                  <td className="text-right tabular-nums">{h.error_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function StatBox({ label, value, tone }: { label: string; value: number; tone: 'success' | 'brand' | 'warn' | 'danger' }) {
  const toneClass = {
    success: 'text-emerald-600 dark:text-emerald-400',
    brand: 'text-brand-600 dark:text-brand-400',
    warn: 'text-amber-600 dark:text-amber-400',
    danger: 'text-red-600 dark:text-red-400',
  }[tone];
  return (
    <div className="bg-surface-alt rounded-lg p-3">
      <div className="text-xs text-ink-faint">{label}</div>
      <div className={`text-lg font-bold tabular-nums ${toneClass}`}>{value}</div>
    </div>
  );
}
