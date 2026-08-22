import { useEffect, useState } from 'react';
import { useAuthStore } from '../store/authStore';
import { DEFAULT_SHORTCUTS, SHORTCUT_LABELS, loadShortcuts, type ShortcutMap } from '../lib/shortcuts';
import { IconCheckCircle, IconAlertCircle, IconDatabase, IconStore } from '../components/icons';

const STORE_FIELDS: { key: string; label: string }[] = [
  { key: 'store_name', label: 'Nom du magasin' },
  { key: 'store_address', label: 'Adresse' },
  { key: 'store_phone', label: 'Téléphone' },
  { key: 'store_tax_id', label: "Matricule fiscal / N° d'entreprise" },
  { key: 'currency', label: 'Devise' },
  { key: 'default_vat_rate', label: 'TVA par défaut (%)' },
  { key: 'low_stock_default_threshold', label: 'Seuil de stock bas par défaut' },
  { key: 'receipt_footer', label: 'Message de fin de ticket' },
];

export default function SettingsPage() {
  const user = useAuthStore((s) => s.user)!;
  const [form, setForm] = useState<Record<string, string>>({});
  const [shortcuts, setShortcuts] = useState<ShortcutMap>(DEFAULT_SHORTCUTS);
  const [capturingKey, setCapturingKey] = useState<keyof ShortcutMap | null>(null);
  const [registers, setRegisters] = useState<any[]>([]);
  const [newRegisterName, setNewRegisterName] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const s = await window.api.settings.get();
    setForm(s);
    setShortcuts(loadShortcuts(s.shortcuts));
    setRegisters(await window.api.registers.list());
  }
  useEffect(() => {
    load();
  }, []);

  async function saveAllStoreInfo() {
    setError(null);
    setMessage(null);
    try {
      for (const f of STORE_FIELDS) {
        await window.api.settings.set(user.id, f.key, form[f.key] ?? '');
      }
      await load();
      setMessage('Informations du magasin enregistrées.');
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function saveShortcut(key: keyof ShortcutMap, value: string) {
    const next = { ...shortcuts, [key]: value };
    setShortcuts(next);
    setCapturingKey(null);
    await window.api.settings.set(user.id, 'shortcuts', JSON.stringify(next));
  }

  async function resetShortcuts() {
    setShortcuts(DEFAULT_SHORTCUTS);
    await window.api.settings.set(user.id, 'shortcuts', JSON.stringify(DEFAULT_SHORTCUTS));
  }

  async function createRegister() {
    if (!newRegisterName.trim()) return;
    await window.api.registers.create(user.id, newRegisterName.trim());
    setNewRegisterName('');
    load();
  }

  async function createBackup() {
    setError(null);
    setBackupBusy(true);
    try {
      const path = await window.api.dialogs.pickSavePath(user.id, `pos-backup-${new Date().toISOString().slice(0, 10)}.db`);
      if (!path) return;
      await window.api.backup.create(user.id, path);
      setMessage(`Sauvegarde créée : ${path}`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBackupBusy(false);
    }
  }

  async function restoreBackup() {
    setError(null);
    if (!confirm("Restaurer une sauvegarde remplace TOUTES les données actuelles et redémarre l'application. Continuer ?")) return;
    setBackupBusy(true);
    try {
      const path = await window.api.dialogs.pickOpenPath(user.id, ['db']);
      if (!path) return;
      await window.api.backup.restore(user.id, path);
    } catch (e: any) {
      setError(e.message);
      setBackupBusy(false);
    }
  }

  return (
    <div className="h-full p-6 overflow-y-auto scrollbar-thin max-w-4xl">
      <h1 className="text-xl font-bold mb-4">Réglages</h1>
      {message && (
        <div className="mb-4 flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 px-3.5 py-2.5 rounded-lg">
          <IconCheckCircle size={15} /> {message}
        </div>
      )}
      {error && (
        <div className="mb-4 flex items-center gap-2 text-sm text-red-600 dark:text-red-400 bg-red-500/10 px-3.5 py-2.5 rounded-lg">
          <IconAlertCircle size={15} /> {error}
        </div>
      )}

      <section className="card p-5 mb-4">
        <h2 className="font-bold text-sm flex items-center gap-2 mb-4">
          <IconStore size={16} className="text-ink-soft" /> Informations du magasin, TVA et devise
        </h2>
        <div className="grid grid-cols-2 gap-3">
          {STORE_FIELDS.map((f) => (
            <div key={f.key}>
              <label className="label">{f.label}</label>
              <input className="input" value={form[f.key] ?? ''} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
            </div>
          ))}
        </div>
        <button onClick={saveAllStoreInfo} className="btn-primary btn-sm mt-4">
          Enregistrer
        </button>
      </section>

      <section className="card p-5 mb-4">
        <h2 className="font-bold text-sm mb-1">Raccourcis clavier (Caisse)</h2>
        <p className="text-xs text-ink-faint mb-3.5">Cliquez sur un raccourci puis appuyez sur la nouvelle touche.</p>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(SHORTCUT_LABELS) as (keyof ShortcutMap)[]).map((key) => (
            <div key={key} className="flex items-center justify-between border border-line rounded-lg px-3.5 py-2.5">
              <span className="text-sm">{SHORTCUT_LABELS[key]}</span>
              <button
                onClick={() => setCapturingKey(key)}
                onKeyDown={(e) => {
                  if (capturingKey === key) {
                    e.preventDefault();
                    saveShortcut(key, e.key);
                  }
                }}
                className={`text-xs font-mono px-2.5 py-1 rounded-md border ${capturingKey === key ? 'border-brand-500 bg-brand-500/10 text-brand-700 dark:text-brand-300' : 'border-line bg-surface-alt text-ink-soft'}`}
              >
                {capturingKey === key ? 'Appuyez sur une touche…' : shortcuts[key]}
              </button>
            </div>
          ))}
        </div>
        <button onClick={resetShortcuts} className="text-xs text-ink-faint hover:text-ink hover:underline mt-3.5">
          Réinitialiser aux valeurs par défaut
        </button>
      </section>

      <section className="card p-5 mb-4">
        <h2 className="font-bold text-sm mb-3.5">Caisses enregistreuses</h2>
        <div className="space-y-1.5 mb-3.5">
          {registers.map((r) => (
            <div key={r.id} className="text-sm px-3.5 py-2 rounded-lg bg-surface-alt">
              {r.name}
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <input value={newRegisterName} onChange={(e) => setNewRegisterName(e.target.value)} placeholder="Nom de la nouvelle caisse" className="input flex-1" />
          <button onClick={createRegister} className="btn-primary btn-md shrink-0">
            Ajouter
          </button>
        </div>
      </section>

      <section className="card p-5">
        <h2 className="font-bold text-sm flex items-center gap-2 mb-1">
          <IconDatabase size={16} className="text-ink-soft" /> Sauvegarde et restauration
        </h2>
        <p className="text-xs text-ink-faint mb-3.5">Réservé à l'administrateur. La restauration redémarre l'application.</p>
        <div className="flex gap-2">
          <button disabled={backupBusy} onClick={createBackup} className="btn-primary btn-md">
            Créer une sauvegarde
          </button>
          <button disabled={backupBusy} onClick={restoreBackup} className="btn-danger btn-md">
            Restaurer une sauvegarde…
          </button>
        </div>
      </section>
    </div>
  );
}
