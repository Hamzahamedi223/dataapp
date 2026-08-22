import {
  IconLayoutDashboard,
  IconReceipt,
  IconPackage,
  IconClipboard,
  IconPercent,
  IconFileText,
  IconBuilding,
  IconUsers,
  IconDownload,
  IconShield,
  IconLock,
  IconSettings,
  IconX,
  IconTruck,
} from './icons';
import { hasPermission } from '../../shared/types';
import type { UserRole } from '../../shared/types';

export type ManagerView =
  | 'dashboard'
  | 'sales'
  | 'products'
  | 'inventory'
  | 'cash'
  | 'promotions'
  | 'reports'
  | 'suppliers'
  | 'purchases'
  | 'customers'
  | 'import'
  | 'audit'
  | 'users'
  | 'settings';

const GROUPS: { title: string; items: { key: ManagerView; label: string; icon: (p: any) => JSX.Element; perm?: Parameters<typeof hasPermission>[1] }[] }[] = [
  {
    title: 'Ventes',
    items: [
      { key: 'sales', label: 'Ventes & retours', icon: IconReceipt },
      { key: 'cash', label: 'Session de caisse', icon: IconLock },
      { key: 'customers', label: 'Clients', icon: IconUsers },
    ],
  },
  {
    title: 'Gestion',
    items: [
      { key: 'dashboard', label: 'Tableau de bord', icon: IconLayoutDashboard, perm: 'reports.view' },
      { key: 'products', label: 'Produits', icon: IconPackage },
      { key: 'inventory', label: 'Stock', icon: IconClipboard },
      { key: 'promotions', label: 'Promotions', icon: IconPercent, perm: 'promotion.manage' },
      { key: 'suppliers', label: 'Fournisseurs', icon: IconBuilding },
      { key: 'purchases', label: 'Commandes fournisseurs', icon: IconTruck, perm: 'purchase.manage' },
      { key: 'import', label: 'Import produits', icon: IconDownload, perm: 'product.import' },
      { key: 'reports', label: 'Rapports', icon: IconFileText, perm: 'reports.view' },
    ],
  },
  {
    title: 'Administration',
    items: [
      { key: 'audit', label: "Journal d'audit", icon: IconShield, perm: 'audit.view' },
      { key: 'users', label: 'Utilisateurs', icon: IconUsers, perm: 'user.manage' },
      { key: 'settings', label: 'Réglages', icon: IconSettings, perm: 'settings.manage' },
    ],
  },
];

export default function ManagerDrawer({
  role,
  current,
  onSelect,
  onClose,
}: {
  role: UserRole;
  current: ManagerView | 'caisse';
  onSelect: (v: ManagerView) => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-40 flex">
      <button aria-label="Fermer" onClick={onClose} className="flex-1 bg-overlay/45 backdrop-blur-[1px]" />
      <div className="w-[320px] bg-surface border-l border-line h-full flex flex-col shadow-float animate-[toast-in_.16s_ease-out]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-line">
          <h2 className="text-sm font-bold uppercase tracking-wide text-ink-soft">Menu</h2>
          <button onClick={onClose} className="btn-ghost btn-xs !px-2">
            <IconX size={16} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto scrollbar-thin py-3 px-3">
          {GROUPS.map((group) => {
            const visible = group.items.filter((i) => !i.perm || hasPermission(role, i.perm));
            if (visible.length === 0) return null;
            return (
              <div key={group.title} className="mb-4">
                <div className="px-2 mb-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-faint">{group.title}</div>
                <div className="space-y-0.5">
                  {visible.map((item) => (
                    <button
                      key={item.key}
                      onClick={() => onSelect(item.key)}
                      className={current === item.key ? 'nav-item-active w-full' : 'nav-item w-full'}
                    >
                      <item.icon size={18} />
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
