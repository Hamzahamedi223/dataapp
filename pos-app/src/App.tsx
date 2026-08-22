import { useEffect, useState } from 'react';
import { useAuthStore } from './store/authStore';
import LoginPage from './pages/LoginPage';
import CaissePage from './pages/CaissePage';
import ProductsPage from './pages/ProductsPage';
import InventoryPage from './pages/InventoryPage';
import ReportsPage from './pages/ReportsPage';
import SuppliersPage from './pages/SuppliersPage';
import PurchaseOrdersPage from './pages/PurchaseOrdersPage';
import CustomersPage from './pages/CustomersPage';
import UsersPage from './pages/UsersPage';
import SalesHistoryPage from './pages/SalesHistoryPage';
import CashRegisterPage from './pages/CashRegisterPage';
import DashboardPage from './pages/DashboardPage';
import PromotionsPage from './pages/PromotionsPage';
import AuditLogPage from './pages/AuditLogPage';
import ImportPage from './pages/ImportPage';
import SettingsPage from './pages/SettingsPage';
import ManagerDrawer, { type ManagerView } from './components/ManagerDrawer';
import { IconCart, IconMenu, IconSun, IconMoon, IconLogOut, IconArrowLeft } from './components/icons';
import { applyTheme, getPreferredTheme, type Theme } from './lib/theme';

type View = ManagerView | 'caisse';

const TITLES: Record<ManagerView, string> = {
  dashboard: 'Tableau de bord',
  sales: 'Ventes & retours',
  products: 'Produits',
  inventory: 'Stock',
  cash: 'Session de caisse',
  promotions: 'Promotions',
  reports: 'Rapports',
  suppliers: 'Fournisseurs',
  purchases: 'Commandes fournisseurs',
  customers: 'Clients',
  import: 'Import produits',
  audit: "Journal d'audit",
  users: 'Utilisateurs',
  settings: 'Réglages',
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

export default function App() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const [view, setView] = useState<View>('caisse');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>(() => getPreferredTheme());

  useEffect(() => {
    if (!user) setView('caisse');
  }, [user]);

  useEffect(() => {
    if (!userMenuOpen) return;
    const close = () => setUserMenuOpen(false);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [userMenuOpen]);

  function toggleTheme() {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    applyTheme(next);
  }

  if (!user) return <LoginPage />;

  function selectManager(v: ManagerView) {
    setView(v);
    setDrawerOpen(false);
  }

  return (
    <div className="h-screen flex bg-canvas text-ink">
      <aside className="w-16 shrink-0 bg-surface border-r border-line flex flex-col items-center py-3 gap-1.5 z-30">
        <div className="w-9 h-9 rounded-lg bg-brand-600 text-white flex items-center justify-center font-bold text-sm mb-2 select-none">C</div>

        <RailButton active={view === 'caisse'} onClick={() => setView('caisse')} icon={IconCart} label="Caisse" />
        <RailButton active={view !== 'caisse'} onClick={() => setDrawerOpen(true)} icon={IconMenu} label="Menu" />

        <div className="flex-1" />

        <RailButton onClick={toggleTheme} icon={theme === 'dark' ? IconSun : IconMoon} label={theme === 'dark' ? 'Mode clair' : 'Mode sombre'} />

        <div className="relative" onClick={(e) => e.stopPropagation()}>
          <button
            onClick={() => setUserMenuOpen((v) => !v)}
            className="w-10 h-10 rounded-lg bg-surface-alt hover:bg-line-strong/40 flex items-center justify-center text-xs font-bold text-ink-soft mt-1 transition-colors"
            title={user.full_name}
          >
            {initials(user.full_name)}
          </button>
          {userMenuOpen && (
            <div className="absolute bottom-0 left-full ml-2 w-56 card p-1.5 z-50 shadow-float">
              <div className="px-2.5 py-2 border-b border-line mb-1">
                <div className="text-sm font-semibold truncate">{user.full_name}</div>
                <div className="text-xs text-ink-faint capitalize">{user.role}</div>
              </div>
              <button onClick={logout} className="nav-item w-full !text-red-600 dark:!text-red-400 hover:!bg-red-500/10">
                <IconLogOut size={16} /> Déconnexion
              </button>
            </div>
          )}
        </div>
      </aside>

      <main className="flex-1 min-w-0 overflow-hidden flex flex-col">
        {view === 'caisse' ? (
          <CaissePage onOpenManagerMenu={() => setDrawerOpen(true)} onNavigate={(v) => setView(v)} />
        ) : (
          <>
            <div className="h-14 shrink-0 border-b border-line bg-surface flex items-center gap-3 px-5">
              <button onClick={() => setView('caisse')} className="btn-ghost btn-sm !px-2.5">
                <IconArrowLeft size={16} />
                Caisse
              </button>
              <div className="w-px h-5 bg-line" />
              <h1 className="text-sm font-bold tracking-tight">{TITLES[view as ManagerView]}</h1>
            </div>
            <div className="flex-1 overflow-hidden">
              {view === 'dashboard' && <DashboardPage />}
              {view === 'sales' && <SalesHistoryPage />}
              {view === 'products' && <ProductsPage />}
              {view === 'inventory' && <InventoryPage />}
              {view === 'cash' && <CashRegisterPage />}
              {view === 'promotions' && <PromotionsPage />}
              {view === 'reports' && <ReportsPage />}
              {view === 'suppliers' && <SuppliersPage />}
              {view === 'purchases' && <PurchaseOrdersPage />}
              {view === 'customers' && <CustomersPage />}
              {view === 'import' && <ImportPage />}
              {view === 'audit' && <AuditLogPage />}
              {view === 'users' && <UsersPage />}
              {view === 'settings' && <SettingsPage />}
            </div>
          </>
        )}
      </main>

      {drawerOpen && <ManagerDrawer role={user.role} current={view} onSelect={selectManager} onClose={() => setDrawerOpen(false)} />}
    </div>
  );
}

function RailButton({
  icon: Icon,
  label,
  active,
  onClick,
}: {
  icon: (p: any) => JSX.Element;
  label: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      title={label}
      className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors ${
        active ? 'bg-brand-600 text-white' : 'text-ink-soft hover:bg-surface-alt hover:text-ink'
      }`}
    >
      <Icon size={19} />
    </button>
  );
}
