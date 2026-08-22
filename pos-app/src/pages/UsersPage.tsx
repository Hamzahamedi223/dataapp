import { useEffect, useState } from 'react';
import { useAuthStore } from '../store/authStore';
import type { UserRole } from '../../shared/types';
import Modal from '../components/Modal';
import { useToast, ToastHost } from '../components/Toast';
import { IconPlus, IconUsers } from '../components/icons';

export default function UsersPage() {
  const actor = useAuthStore((s) => s.user)!;
  const [users, setUsers] = useState<any[]>([]);
  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState({ username: '', password: '', full_name: '', role: 'cashier' as UserRole });
  const [error, setError] = useState<string | null>(null);
  const { toast, show: showToast } = useToast();

  async function load() {
    setUsers(await window.api.users.list());
  }
  useEffect(() => {
    load();
  }, []);

  async function create() {
    setError(null);
    try {
      await window.api.users.create(actor.id, form);
      setShowNew(false);
      setForm({ username: '', password: '', full_name: '', role: 'cashier' });
      load();
      showToast('Utilisateur créé.', 'success');
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function toggleActive(u: any) {
    await window.api.users.setActive(actor.id, u.id, !u.active);
    load();
  }

  async function deleteUser(u: any) {
    if (!confirm(`Supprimer définitivement l'utilisateur "${u.full_name}" ? Cette action est irréversible.`)) return;
    try {
      await window.api.users.delete(actor.id, u.id);
      load();
      showToast('Utilisateur supprimé.', 'success');
    } catch (e: any) {
      showToast(e.message, 'error');
    }
  }

  return (
    <div className="h-full p-6 overflow-y-auto scrollbar-thin">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-xl font-bold">Utilisateurs</h1>
        <button onClick={() => setShowNew(true)} className="btn-primary btn-sm">
          <IconPlus size={14} /> Nouvel utilisateur
        </button>
      </div>

      <div className="table-wrap">
        {users.length === 0 ? (
          <div className="empty-state">
            <IconUsers size={26} className="text-ink-faint" />
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Nom</th>
                <th>Utilisateur</th>
                <th>Rôle</th>
                <th>Statut</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="font-medium">{u.full_name}</td>
                  <td className="text-ink-faint font-mono text-xs">{u.username}</td>
                  <td className="capitalize text-ink-soft">{u.role}</td>
                  <td>
                    <span className={u.active ? 'badge-success' : 'badge-neutral'}>{u.active ? 'Actif' : 'Désactivé'}</span>
                  </td>
                  <td className="text-right space-x-3">
                    <button onClick={() => toggleActive(u)} className="text-brand-600 dark:text-brand-400 hover:underline text-xs font-semibold">
                      {u.active ? 'Désactiver' : 'Activer'}
                    </button>
                    <button onClick={() => deleteUser(u)} className="text-red-600 dark:text-red-400 hover:underline text-xs font-semibold">
                      Supprimer
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showNew && (
        <Modal title="Nouvel utilisateur" onClose={() => setShowNew(false)} width="w-96">
          <label className="label">Nom complet</label>
          <input className="input mb-3" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
          <label className="label">Identifiant</label>
          <input className="input mb-3" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
          <label className="label">Mot de passe</label>
          <input type="password" className="input mb-3" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <label className="label">Rôle</label>
          <select className="select mb-4" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })}>
            <option value="cashier">Caissier</option>
            <option value="manager">Manager</option>
            <option value="admin">Admin</option>
          </select>
          {error && <p className="text-xs text-red-600 dark:text-red-400 mb-3">{error}</p>}
          <div className="flex gap-2">
            <button onClick={() => setShowNew(false)} className="btn-secondary btn-md flex-1">
              Annuler
            </button>
            <button onClick={create} className="btn-primary btn-md flex-1">
              Créer
            </button>
          </div>
        </Modal>
      )}
      <ToastHost toast={toast} />
    </div>
  );
}
