'use client';
import type { PermissionKey, RouteModule } from '@seds/permissions';
import { moduleEnabled } from '@seds/permissions';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect } from 'react';
import { signOut } from '@/components/sign-out';
import { Alert, Select, Spinner } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useCan, useMe } from '@/lib/session';

interface NavItem {
  href: string;
  label: string;
  module: RouteModule;
  /** Any one of these permissions shows the item. */
  permission?: PermissionKey | PermissionKey[];
}

/** Navigation shows only what the company has licensed and the user may open. */
const NAV: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard', module: 'core' },
  { href: '/projects', label: 'Projects', module: 'projects', permission: 'dashboard.project' },
  { href: '/customers', label: 'Customers', module: 'projects', permission: 'party.read_minimal' },
  { href: '/quotations', label: 'Quotations', module: 'sales', permission: 'quotation.create' },
  { href: '/receipts', label: 'Client payments', module: 'sales', permission: 'receipt.create' },
  { href: '/teams', label: 'Teams', module: 'teams', permission: ['party.read_minimal', 'team.manage', 'team_payment.create'] },
  { href: '/team-payments', label: 'Team payments', module: 'teams', permission: ['team_payment.create', 'party.read_balance'] },
  { href: '/suppliers', label: 'Suppliers', module: 'purchasing', permission: ['party.read_minimal', 'supplier.manage'] },
  { href: '/purchases', label: 'Purchases', module: 'purchasing', permission: ['purchase.create', 'party.read_balance', 'ledger.read'] },
  { href: '/supplier-payments', label: 'Supplier payments', module: 'purchasing', permission: ['supplier_payment.create', 'party.read_balance', 'ledger.read'] },
  { href: '/transfers', label: 'Transfers', module: 'transfers', permission: ['transfer.create', 'party.read_balance', 'ledger.read'] },
  { href: '/expenses', label: 'Expenses', module: 'expenses', permission: ['expense.create', 'ledger.read', 'dashboard.company'] },
  { href: '/salaries', label: 'Salaries', module: 'expenses', permission: ['salary.manage', 'ledger.read', 'dashboard.company'] },
  { href: '/finance/accounts', label: 'Company account', module: 'finance', permission: 'ledger.read' },
  { href: '/finance/owner', label: 'Owner funding', module: 'finance', permission: 'ledger.read' },
  { href: '/reports', label: 'Reports', module: 'finance', permission: ['ledger.read', 'dashboard.company', 'party.read_balance', 'dashboard.project', 'salary.manage'] },
  { href: '/settings/profile', label: 'Company profile', module: 'core', permission: 'company.manage' },
  { href: '/settings/users', label: 'Users', module: 'core', permission: 'user.manage' },
  { href: '/settings/roles', label: 'Roles', module: 'core', permission: 'role.manage' },
  { href: '/settings/stages', label: 'Project stages', module: 'projects', permission: 'project.create' },
  { href: '/settings/quotation-setup', label: 'Quotation templates', module: 'sales', permission: 'quotation.setup' },
  { href: '/settings/catalog', label: 'Trades and materials', module: 'core', permission: ['team.manage', 'supplier.manage'] },
  { href: '/settings/expense-categories', label: 'Expense categories', module: 'expenses', permission: 'account.manage' },
];

export default function CompanyLayout({ children }: { children: ReactNode }) {
  const { data: me, isLoading } = useMe();
  const can = useCan();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();

  useEffect(() => {
    if (isLoading) return;
    if (!me) router.replace('/login');
    else if (me.user.isPlatformAdmin) router.replace('/platform');
  }, [me, isLoading, router]);

  if (isLoading || !me) return <Spinner />;
  if (!me.company) {
    return (
      <main className="mx-auto max-w-md p-8">
        <Alert>Your account has no active company. Contact your company administrator.</Alert>
      </main>
    );
  }

  const items = NAV.filter((n) => moduleEnabled(me, n.module) && (!n.permission || (Array.isArray(n.permission) ? n.permission : [n.permission]).some((k) => can(k))));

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

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-b border-slate-200 bg-white md:w-64 md:border-r md:border-b-0">
        <div className="flex items-center gap-3 p-4">
          {me.company.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={me.company.logoUrl} alt="" className="h-10 w-10 rounded object-contain" />
          ) : (
            <div className="flex h-10 w-10 items-center justify-center rounded bg-brand-600 text-sm font-bold text-white">
              {me.company.name.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <div className="truncate font-semibold">{me.company.name}</div>
            <div className="truncate text-xs text-slate-500">{me.role?.name}</div>
          </div>
        </div>
        {me.memberships.length > 1 && (
          <div className="px-4 pb-3">
            <Select value={me.company.companyId} onChange={(e) => switchCompany(e.target.value)} aria-label="Switch company">
              {me.memberships.map((m) => (
                <option key={m.companyId} value={m.companyId}>
                  {m.companyName}
                </option>
              ))}
            </Select>
          </div>
        )}
        <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:pb-4">
          {items.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={`whitespace-nowrap rounded-md px-3 py-2 text-sm ${pathname.startsWith(n.href) ? 'bg-brand-50 font-medium text-brand-700' : 'text-slate-700 hover:bg-slate-100'}`}
            >
              {n.label}
            </Link>
          ))}
          <button onClick={signOut} className="whitespace-nowrap rounded-md px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100">
            Sign out
          </button>
        </nav>
      </aside>
      <main className="flex-1 p-4 md:p-8">{children}</main>
    </div>
  );
}
