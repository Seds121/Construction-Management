'use client';
import type { PermissionKey, RouteModule } from '@seds/permissions';
import { moduleEnabled } from '@seds/permissions';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowLeftRight,
  Banknote,
  BarChart3,
  Boxes,
  FileStack,
  Building2,
  CreditCard,
  FileText,
  HandCoins,
  HardHat,
  Landmark,
  LayoutDashboard,
  ListChecks,
  LogOut,
  type LucideIcon,
  Menu,
  Palette,
  Package,
  PiggyBank,
  Receipt,
  Settings,
  ShieldCheck,
  Tags,
  Truck,
  UserCog,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { signOut } from '@/components/sign-out';
import { Splash, useSplash } from '@/components/splash';
import { ColorThemeSwitch, ThemeToggle } from '@/components/theme-toggle';
import { Tour } from '@/components/tour';
import { Alert, cx } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useCan, useMe } from '@/lib/session';

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  module: RouteModule;
  /** Any one of these permissions shows the item. */
  permission?: PermissionKey | PermissionKey[];
}

/** Navigation shows only what the company has licensed and the user may open, grouped by area. */
const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: 'Overview',
    items: [
      { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, module: 'core' },
      { href: '/projects', label: 'Projects', icon: Building2, module: 'projects', permission: 'dashboard.project' },
      { href: '/customers', label: 'Customers', icon: Users, module: 'projects', permission: 'party.read_minimal' },
      { href: '/quotations', label: 'Quotations', icon: FileText, module: 'sales', permission: 'quotation.create' },
    ],
  },
  {
    group: 'Site and suppliers',
    items: [
      { href: '/teams', label: 'Teams', icon: HardHat, module: 'teams', permission: ['party.read_minimal', 'team.manage', 'team_payment.create'] },
      { href: '/team-payments', label: 'Team payments', icon: HandCoins, module: 'teams', permission: ['team_payment.create', 'party.read_balance'] },
      { href: '/suppliers', label: 'Suppliers', icon: Truck, module: 'purchasing', permission: ['party.read_minimal', 'supplier.manage'] },
      { href: '/purchases', label: 'Purchases', icon: Package, module: 'purchasing', permission: ['purchase.create', 'party.read_balance', 'ledger.read'] },
      { href: '/supplier-payments', label: 'Supplier payments', icon: Banknote, module: 'purchasing', permission: ['supplier_payment.create', 'party.read_balance', 'ledger.read'] },
    ],
  },
  {
    group: 'Money',
    items: [
      { href: '/receipts', label: 'Client payments', icon: CreditCard, module: 'sales', permission: 'receipt.create' },
      { href: '/transfers', label: 'Transfers', icon: ArrowLeftRight, module: 'transfers', permission: ['transfer.create', 'party.read_balance', 'ledger.read'] },
      { href: '/expenses', label: 'Expenses', icon: Receipt, module: 'expenses', permission: ['expense.create', 'ledger.read', 'dashboard.company'] },
      { href: '/salaries', label: 'Salaries', icon: Wallet, module: 'expenses', permission: ['salary.manage', 'ledger.read', 'dashboard.company'] },
      { href: '/finance/accounts', label: 'Company account', icon: Landmark, module: 'finance', permission: 'ledger.read' },
      { href: '/finance/owner', label: 'Owner funding', icon: PiggyBank, module: 'finance', permission: 'ledger.read' },
      { href: '/reports', label: 'Reports', icon: BarChart3, module: 'finance', permission: ['ledger.read', 'dashboard.company', 'party.read_balance', 'dashboard.project', 'salary.manage'] },
    ],
  },
  {
    group: 'Settings',
    items: [
      { href: '/settings/profile', label: 'Company profile', icon: Settings, module: 'core', permission: 'company.manage' },
      { href: '/settings/theme', label: 'Company theme', icon: Palette, module: 'core', permission: 'company.manage' },
      { href: '/settings/users', label: 'Users', icon: UserCog, module: 'core', permission: 'user.manage' },
      { href: '/settings/roles', label: 'Roles', icon: ShieldCheck, module: 'core', permission: 'role.manage' },
      { href: '/settings/stages', label: 'Project stages', icon: ListChecks, module: 'projects', permission: 'project.create' },
      { href: '/settings/quotation-setup', label: 'Quotation templates', icon: FileStack, module: 'sales', permission: 'quotation.setup' },
      { href: '/settings/catalog', label: 'Trades and materials', icon: Boxes, module: 'core', permission: ['team.manage', 'supplier.manage'] },
      { href: '/settings/expense-categories', label: 'Expense categories', icon: Tags, module: 'expenses', permission: 'account.manage' },
    ],
  },
];

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

export default function CompanyLayout({ children }: { children: ReactNode }) {
  const { data: me, isLoading } = useMe();
  const can = useCan();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const [menuOpen, setMenuOpen] = useState(false);
  const splash = useSplash(isLoading);
  const [tour, setTour] = useState(false);

  // Close the phone menu after navigating.
  useEffect(() => setMenuOpen(false), [pathname]);

  useEffect(() => {
    if (isLoading) return;
    if (!me) router.replace('/login');
    else if (me.user.isPlatformAdmin) router.replace('/platform');
  }, [me, isLoading, router]);

  // The tour starts on a user's first visit to the dashboard, or when asked for from the welcome screen.
  useEffect(() => {
    if (splash || !me?.company) return;
    const asked = new URLSearchParams(window.location.search).get('tour') === '1';
    if (asked || (!me.user.tourDone && pathname === '/dashboard')) setTour(true);
  }, [splash, me, pathname]);

  if (splash || !me) return <Splash />;
  if (!me.company) {
    return (
      <main className="mx-auto max-w-md p-8">
        <Alert>Your account has no active company. Contact your company administrator.</Alert>
      </main>
    );
  }

  const visible = (n: NavItem) => moduleEnabled(me, n.module) && (!n.permission || (Array.isArray(n.permission) ? n.permission : [n.permission]).some((k) => can(k)));
  const groups = NAV.map((g) => ({ group: g.group, items: g.items.filter(visible) })).filter((g) => g.items.length > 0);
  const company = me.company;

  async function switchCompany(companyId: string) {
    try {
      const { me: next } = await api.auth.switchCompany(companyId);
      qc.clear();
      qc.setQueryData(['me'], next);
      router.replace('/dashboard');
    } catch (err) {
      alert(errorMessage(err));
    }
  }

  const logo = company.logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={company.logoUrl} alt="" className="size-10 shrink-0 rounded-xl bg-white object-contain p-0.5" />
  ) : (
    <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-600 font-display text-sm font-extrabold text-white">{initials(company.name)}</div>
  );

  const sidebar = (
    <div className="flex h-full flex-col gap-5 overflow-y-auto px-3 py-5 text-slate-300 [color-scheme:dark]">
      <div className="flex items-center gap-3 px-2">
        {logo}
        <div className="min-w-0">
          <div className="truncate font-semibold text-white">{company.name}</div>
          <div className="truncate text-xs text-white/50">{me.role?.name}</div>
        </div>
      </div>
      {me.memberships.length > 1 && (
        <select
          value={company.companyId}
          onChange={(e) => switchCompany(e.target.value)}
          aria-label="Switch company"
          className="mx-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
        >
          {me.memberships.map((m) => (
            <option key={m.companyId} value={m.companyId} className="text-slate-900">
              {m.companyName}
            </option>
          ))}
        </select>
      )}
      <nav className="flex flex-1 flex-col gap-5">
        {groups.map((g) => (
          <div key={g.group}>
            <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/35">{g.group}</div>
            <ul className="space-y-0.5">
              {g.items.map((n) => {
                const active = pathname.startsWith(n.href);
                return (
                  <li key={n.href}>
                    <Link
                      href={n.href}
                      data-tour={`nav-${n.href}`}
                      aria-current={active ? 'page' : undefined}
                      className={cx(
                        'group flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition',
                        active ? 'bg-white/10 font-semibold text-white' : 'text-white/60 hover:bg-white/5 hover:text-white',
                      )}
                    >
                      <n.icon className={cx('size-[18px] shrink-0', active ? 'text-brand-500' : 'text-white/45 group-hover:text-white/80')} aria-hidden />
                      {n.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <ColorThemeSwitch className="mx-2 sm:hidden" />
      <div className="border-t border-white/10 pt-3">
        <div className="flex items-center gap-3 px-3 py-2">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-bold text-white">{me.user.name.slice(0, 1).toUpperCase()}</div>
          <div className="min-w-0 flex-1 truncate text-sm text-white/80">{me.user.name}</div>
          <button onClick={signOut} className="rounded-lg p-1.5 text-white/50 hover:bg-white/10 hover:text-white" aria-label="Sign out" title="Sign out">
            <LogOut className="size-4" aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen md:flex">
      <aside className="hidden bg-rail md:sticky md:top-0 md:block md:h-screen md:w-64 md:shrink-0">{sidebar}</aside>
      {menuOpen && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button className="absolute inset-0 bg-black/50" aria-label="Close menu" onClick={() => setMenuOpen(false)} />
          <aside className="relative h-full w-72 max-w-[85vw] bg-rail shadow-2xl">
            <button onClick={() => setMenuOpen(false)} className="absolute top-4 right-3 rounded-lg p-2 text-white/60 hover:bg-white/10" aria-label="Close menu">
              <X className="size-5" aria-hidden />
            </button>
            {sidebar}
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-slate-200 bg-canvas/80 px-4 backdrop-blur md:px-8">
          <button onClick={() => setMenuOpen(true)} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 md:hidden" aria-label="Open menu">
            <Menu className="size-5" aria-hidden />
          </button>
          <div className="min-w-0 flex-1 truncate font-semibold md:hidden">{company.name}</div>
          <div className="hidden flex-1 text-sm text-slate-500 md:block">
            {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </div>
          <ColorThemeSwitch className="hidden sm:flex" />
          <ThemeToggle />
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-8">{children}</main>
      </div>
      <Tour
        me={me}
        start={tour}
        onEnd={() => {
          setTour(false);
          if (window.location.search.includes('tour=1')) router.replace(pathname);
        }}
      />
    </div>
  );
}
