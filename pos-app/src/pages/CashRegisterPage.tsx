import { useEffect, useState } from 'react';
import { useAuthStore } from '../store/authStore';
import { IconLock, IconAlertCircle, IconCheckCircle, IconCash } from '../components/icons';

export default function CashRegisterPage() {
  const user = useAuthStore((s) => s.user)!;
  const [register, setRegister] = useState<any | null>(null);
  const [session, setSession] = useState<any | null>(null);
  const [expected, setExpected] = useState(0);
  const [movType, setMovType] = useState<'cash_in' | 'cash_out'>('cash_in');
  const [movAmount, setMovAmount] = useState('0');
  const [movReason, setMovReason] = useState('');
  const [actualCash, setActualCash] = useState('0');
  const [report, setReport] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const regs = await window.api.registers.list();
    const reg = regs[0];
    setRegister(reg);
    if (reg) {
      const s = await window.api.cash.currentSession(reg.id);
      setSession(s);
      if (s) setExpected(await window.api.cash.expected(s.id));
    }
  }
  useEffect(() => {
    load();
  }, []);

  async function addMovement() {
    setError(null);
    try {
      await window.api.cash.movement({ session_id: session.id, type: movType, amount: parseFloat(movAmount), reason: movReason, user_id: user.id });
      setMovAmount('0');
      setMovReason('');
      setExpected(await window.api.cash.expected(session.id));
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function closeSession() {
    setError(null);
    try {
      const result = await window.api.cash.closeSession({ session_id: session.id, actual_cash: parseFloat(actualCash), user_id: user.id });
      const rep = await window.api.cash.sessionReport(session.id);
      setReport({ ...rep, result });
      setSession(null);
    } catch (e: any) {
      setError(e.message);
    }
  }

  if (!register) return <div className="p-6 text-sm text-ink-faint">Chargement…</div>;

  const diff = (parseFloat(actualCash) || 0) - expected;

  return (
    <div className="h-full p-6 overflow-y-auto scrollbar-thin">
      <h1 className="text-xl font-bold mb-4">Session de caisse — {register.name}</h1>

      {!session && !report && (
        <div className="empty-state">
          <IconLock size={26} className="text-ink-faint" />
          <p className="text-sm text-ink-soft">Aucune session ouverte. Ouvrez une session depuis l'écran Caisse.</p>
        </div>
      )}

      {session && (
        <div className="grid grid-cols-2 gap-4 max-w-4xl">
          <section className="card p-5">
            <h2 className="font-bold text-sm mb-3">Mouvement de caisse</h2>
            <div className="flex gap-2 mb-3">
              <button
                onClick={() => setMovType('cash_in')}
                className={movType === 'cash_in' ? 'btn-success btn-sm flex-1' : 'btn-secondary btn-sm flex-1'}
              >
                Entrée
              </button>
              <button onClick={() => setMovType('cash_out')} className={movType === 'cash_out' ? 'btn-danger btn-sm flex-1' : 'btn-secondary btn-sm flex-1'}>
                Sortie
              </button>
            </div>
            <label className="label">Montant</label>
            <input type="number" step="0.001" value={movAmount} onChange={(e) => setMovAmount(e.target.value)} className="input mb-3 tabular-nums" />
            <label className="label">Motif</label>
            <input value={movReason} onChange={(e) => setMovReason(e.target.value)} className="input mb-3" placeholder="Dépôt bancaire, achat fournisseur..." />
            {error && (
              <div className="flex items-center gap-2 text-sm text-red-600 dark:text-red-400 mb-3">
                <IconAlertCircle size={15} /> {error}
              </div>
            )}
            <button onClick={addMovement} className="btn-primary btn-md w-full">
              Valider
            </button>
            <p className="text-xs text-ink-faint mt-2.5">Réservé aux managers/admin.</p>
          </section>

          <section className="card p-5">
            <h2 className="font-bold text-sm mb-3">Clôture de caisse</h2>
            <div className="flex justify-between text-sm text-ink-soft mb-1">
              <span>Fond initial</span>
              <span className="tabular-nums font-medium text-ink">{session.opening_amount.toFixed(3)}</span>
            </div>
            <div className="flex justify-between text-sm text-ink-soft mb-4">
              <span>Espèces attendues</span>
              <span className="tabular-nums font-bold text-ink">{expected.toFixed(3)}</span>
            </div>
            <label className="label">Espèces comptées</label>
            <input type="number" step="0.001" value={actualCash} onChange={(e) => setActualCash(e.target.value)} className="input-lg mb-3 tabular-nums" />
            <div className={`flex items-center justify-between rounded-lg px-3.5 py-2.5 mb-4 ${diff === 0 ? 'bg-emerald-500/10' : 'bg-amber-500/10'}`}>
              <span className={`text-sm font-semibold ${diff === 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>Écart</span>
              <span className={`text-lg font-extrabold tabular-nums ${diff === 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                {diff >= 0 ? '+' : ''}
                {diff.toFixed(3)}
              </span>
            </div>
            <button onClick={closeSession} className="btn-danger btn-md w-full">
              Clôturer la caisse
            </button>
          </section>
        </div>
      )}

      {report && (
        <div className="card p-5 mt-4 max-w-4xl">
          <h2 className="font-bold text-sm flex items-center gap-2 mb-4">
            <IconCheckCircle size={17} className="text-emerald-600 dark:text-emerald-400" /> Rapport de fin de session
          </h2>
          <div className="grid grid-cols-3 gap-3 mb-4">
            <ReportStat label="Attendu" value={report.result.expected.toFixed(3)} />
            <ReportStat label="Compté" value={report.result.actual.toFixed(3)} />
            <ReportStat label="Écart" value={(report.result.diff >= 0 ? '+' : '') + report.result.diff.toFixed(3)} tone={report.result.diff !== 0 ? 'warn' : undefined} />
          </div>
          <div className="border-t border-line pt-4">
            <p className="text-sm font-semibold mb-2 flex items-center gap-2">
              <IconCash size={15} className="text-ink-soft" /> Ventes ({report.sales.length})
            </p>
            {report.byMethod.map((m: any) => (
              <div key={m.method} className="flex justify-between text-sm py-1">
                <span className="capitalize text-ink-soft">{m.method}</span>
                <span className="tabular-nums font-medium">{m.total.toFixed(3)}</span>
              </div>
            ))}
          </div>
          <button
            onClick={() => {
              setReport(null);
              load();
            }}
            className="btn-secondary btn-md mt-4"
          >
            OK
          </button>
        </div>
      )}
    </div>
  );
}

function ReportStat({ label, value, tone }: { label: string; value: string; tone?: 'warn' }) {
  return (
    <div className="rounded-xl bg-surface-alt px-4 py-3">
      <div className="text-xs text-ink-faint mb-0.5">{label}</div>
      <div className={`text-lg font-bold tabular-nums ${tone === 'warn' ? 'text-amber-600 dark:text-amber-400' : 'text-ink'}`}>{value}</div>
    </div>
  );
}
