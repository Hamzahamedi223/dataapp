import { Fragment, useEffect, useState } from 'react';
import { useAuthStore } from '../store/authStore';
import { IconShield } from '../components/icons';

export default function AuditLogPage() {
  const user = useAuthStore((s) => s.user)!;
  const [logs, setLogs] = useState<any[]>([]);
  const [actionFilter, setActionFilter] = useState('');
  const [expanded, setExpanded] = useState<number | null>(null);

  async function load() {
    setLogs(await window.api.reports.auditLog(500, user.id));
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const actions = Array.from(new Set(logs.map((l) => l.action))).sort();
  const filtered = actionFilter ? logs.filter((l) => l.action === actionFilter) : logs;

  return (
    <div className="h-full p-6 overflow-y-auto scrollbar-thin">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-xl font-bold">
          Journal d'audit <span className="text-ink-faint font-medium">({filtered.length})</span>
        </h1>
        <select value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} className="select w-56">
          <option value="">Toutes les actions</option>
          {actions.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </div>

      <div className="table-wrap">
        {filtered.length === 0 ? (
          <div className="empty-state">
            <IconShield size={26} className="text-ink-faint" />
            <p className="text-sm text-ink-soft">Aucune entrée.</p>
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Utilisateur</th>
                <th>Action</th>
                <th>Entité</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((l) => (
                <Fragment key={l.id}>
                  <tr className="cursor-pointer" onClick={() => setExpanded(expanded === l.id ? null : l.id)}>
                    <td className="text-ink-soft whitespace-nowrap">{new Date(l.created_at).toLocaleString('fr-TN')}</td>
                    <td>{l.user_name ?? '(supprimé)'}</td>
                    <td className="font-mono text-xs">{l.action}</td>
                    <td className="text-ink-soft">
                      {l.entity_type} {l.entity_id ? `#${l.entity_id}` : ''}
                    </td>
                    <td className="text-right text-xs text-brand-600 dark:text-brand-400 font-medium">{l.details ? (expanded === l.id ? 'Masquer' : 'Détails') : ''}</td>
                  </tr>
                  {expanded === l.id && l.details && (
                    <tr>
                      <td colSpan={5} className="bg-surface-alt">
                        <pre className="text-xs whitespace-pre-wrap font-mono text-ink-soft py-1">{JSON.stringify(JSON.parse(l.details), null, 2)}</pre>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
