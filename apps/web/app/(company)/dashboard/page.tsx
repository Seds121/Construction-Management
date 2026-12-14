'use client';
import { formatPKR } from '@seds/domain';
import { allowedEntryForms, MODULE_KEYS, MODULE_LABELS } from '@seds/permissions';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpFromLine,
  Building2,
  CircleDollarSign,
  ClipboardList,
  FileSignature,
  HandCoins,
  Hourglass,
  Landmark,
  type LucideIcon,
  Package,
  Receipt,
  Ruler,
  Users,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { CashFlowChart, lastMonths } from '@/components/cash-flow-chart';
import { STATUS_TONE } from '@/components/sales/lines';
import { useState } from 'react';
import { Badge, Card, Input, PageHeader, Stat } from '@/components/ui';
import { api } from '@/lib/api';
import { useCan, useMe } from '@/lib/session';

/** Where each entry form lives; forms without a page yet show the phase they arrive in. */
const ENTRY_FORM_HREF: Record<string, string> = {
  client_receipt: '/receipts/new',
  work_measurement: '/work/new',
  team_payment: '/team-payments/new',
  purchase: '/purchases/new',
  supplier_payment: '/supplier-payments/new',
  transfer: '/transfers/new',
  expense: '/expenses/new',
  salary_payment: '/salaries',
};

/** Icon and colour for each quick-entry tile. */
const ENTRY_FORM_LOOK: Record<string, { icon: LucideIcon; color: string }> = {
  client_receipt: { icon: Wallet, color: 'bg-brand-600' },
  work_measurement: { icon: Ruler, color: 'bg-[#7c3aed]' },
  team_payment: { icon: HandCoins, color: 'bg-[#0d9488]' },
  purchase: { icon: Package, color: 'bg-[#0891b2]' },
  supplier_payment: { icon: CircleDollarSign, color: 'bg-[#4f46e5]' },
  transfer: { icon: ArrowLeftRight, color: 'bg-[#475569]' },
  expense: { icon: Receipt, color: 'bg-[#d97706]' },
  salary_payment: { icon: Users, color: 'bg-[#db2777]' },
};

const monthStart = () => `${new Date().toISOString().slice(0, 7)}-01`;

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** Money in and out over the last six months. */
function CashFlow() {
  const now = new Date();
  const from = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 5, 1)).toISOString().slice(0, 10);
  const to = now.toISOString().slice(0, 10);
  const d = useQuery({ queryKey: ['dashboard', 'company', 'six-months', from, to], queryFn: () => api.reports.companyDashboard({ from, to }) });
  return (
    <Card
      title="Cash flow"
      className="lg:col-span-2"
      actions={
        <Link className="flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline" href={`/reports/income-expenditure?from=${from}&to=${to}`}>
          Income and expenditure <ArrowRight className="size-4" aria-hidden />
        </Link>
      }
    >
      <p className="-mt-3 mb-2 text-sm text-slate-500">Money in and out of company accounts, last 6 months</p>
      {d.data ? <CashFlowChart months={lastMonths(6, d.data.monthly)} /> : <div className="h-60 animate-pulse rounded-xl bg-slate-100" />}
    </Card>
  );
}

/** Company-wide totals (12A) for the owner: period figures follow the date filter, balances are as of today. Each card opens its detail. */
function CompanyTotals() {
  const [period, setPeriod] = useState({ from: monthStart(), to: new Date().toISOString().slice(0, 10) });
  const d = useQuery({ queryKey: ['dashboard', 'company', period], queryFn: () => api.reports.companyDashboard(period) });
  const q = `from=${period.from}&to=${period.to}`;
  const card = (label: string, value: string | number, href: string, icon: LucideIcon, tone?: 'green' | 'red' | 'amber') => (
    <Link href={href} className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-brand-600">
      <Stat label={label} value={typeof value === 'number' ? value : formatPKR(value)} tone={tone} icon={icon} />
    </Link>
  );
  return (
    <Card
      title="Company totals"
      className="lg:col-span-3"
      actions={
        <div className="grid w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-sm text-slate-500 sm:w-auto">
          <Input type="date" className="min-w-0" value={period.from} onChange={(e) => setPeriod({ ...period, from: e.target.value })} aria-label="From" />
          <span>to</span>
          <Input type="date" className="min-w-0" value={period.to} onChange={(e) => setPeriod({ ...period, to: e.target.value })} aria-label="To" />
        </div>
      }
    >
      {!d.data ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl bg-slate-100" />
          ))}
        </div>
      ) : (
        <>
          <p className="mb-3 text-xs text-slate-500">Period {d.data.from} to {d.data.to}. Liabilities and balances are as of today.</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {card('Active projects', d.data.activeProjects, '/projects', Building2)}
            {card('Total contract value', d.data.totalContractValue, '/reports/project-costs?status=active', FileSignature)}
            {card('Client receipts', d.data.clientReceipts, `/reports/cash-ledger?${q}`, ArrowDownToLine, 'green')}
            {card('Outstanding client invoices', d.data.outstandingClientInvoices, '/reports/customer-balances', ClipboardList, 'amber')}
            {card('Team / supplier liabilities', String(Number(d.data.teamLiabilities) + Number(d.data.supplierLiabilities)), '/reports/supplier-payables', Hourglass, 'red')}
            {card('Overhead in period', d.data.overhead, `/reports/overheads?${q}`, Receipt)}
            {card('Company account balance', d.data.cashBalance, '/reports/cash-ledger', Landmark)}
            {card('Money in (period)', d.data.moneyIn, `/reports/income-expenditure?${q}`, ArrowUpFromLine, 'green')}
            {card('Salaries due', d.data.salariesDue, '/salaries', Users, d.data.salariesDue === '0.00' ? undefined : 'amber')}
          </div>
          <p className="mt-2 text-xs text-slate-500">Money out in period: {formatPKR(d.data.moneyOut)}. A customer advance is cash received, not earned revenue.</p>
        </>
      )}
    </Card>
  );
}

export default function DashboardPage() {
  const { data: me } = useMe();
  const can = useCan();
  const recent = useQuery({ queryKey: ['projects', 'recent'], queryFn: () => api.projects.list({ recent: 5 }), enabled: can('dashboard.project') });
  if (!me?.company) return null;
  const forms = allowedEntryForms(me);
  const showMoney = can('dashboard.company');

  return (
    <>
      <PageHeader title={`${greeting()}, ${me.user.name.split(' ')[0]}`} subtitle={`${me.company.name} · ${me.company.code}`} />
      <div className="grid gap-6 lg:grid-cols-3">
        {showMoney && <CompanyTotals />}
        {showMoney && <CashFlow />}
        <Card title="Quick entry" className={showMoney ? '' : 'lg:col-span-2'}>
          {forms.length === 0 ? (
            <p className="text-sm text-slate-600">No entry forms are available for your role.</p>
          ) : (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              {forms.map((f) => {
                const look = ENTRY_FORM_LOOK[f.key] ?? { icon: ClipboardList, color: 'bg-slate-500' };
                const tile = (
                  <>
                    <span className={`flex size-9 shrink-0 items-center justify-center rounded-xl text-white ${look.color}`}>
                      <look.icon className="size-[18px]" aria-hidden />
                    </span>
                    <span className="leading-snug">{f.label}</span>
                  </>
                );
                return ENTRY_FORM_HREF[f.key] ? (
                  <li key={f.key}>
                    <Link
                      href={ENTRY_FORM_HREF[f.key]!}
                      className="flex h-full items-center gap-3 rounded-xl border border-transparent bg-slate-50 p-3 text-sm font-semibold text-slate-800 transition hover:border-brand-600/30 hover:bg-brand-50"
                    >
                      {tile}
                    </Link>
                  </li>
                ) : (
                  <li key={f.key} className="flex h-full flex-wrap items-center gap-3 rounded-xl bg-slate-50 p-3 text-sm font-semibold text-slate-500 opacity-70">
                    {tile}
                    <Badge>Phase {f.phase}</Badge>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        {can('dashboard.project') && (
          <Card
            title="Recent projects"
            className="lg:col-span-2"
            actions={
              <Link className="flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline" href="/projects">
                View all <ArrowRight className="size-4" aria-hidden />
              </Link>
            }
          >
            {recent.data?.items.length ? (
              <ul className="-my-2 divide-y divide-slate-100">
                {recent.data.items.map((p) => (
                  <li key={p.id}>
                    <Link href={`/projects/${p.id}`} className="-mx-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl px-2 py-3 transition hover:bg-slate-50">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-xs font-bold text-brand-700">
                        {p.name
                          .split(/\s+/)
                          .slice(0, 2)
                          .map((w) => w[0])
                          .join('')
                          .toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{p.name}</span>
                        <span className="block truncate text-xs text-slate-500">
                          {p.customerName} · {p.currentStage ?? 'No stage yet'}
                        </span>
                      </span>
                      {p.contractValue && <span className="text-sm font-semibold">{formatPKR(p.contractValue)}</span>}
                      <Badge tone={STATUS_TONE[p.status]}>{p.status.replace('_', ' ')}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">No projects yet.</p>
            )}
          </Card>
        )}
        <Card title="Licensed modules">
          <ul className="space-y-2.5 text-sm">
            {MODULE_KEYS.map((k) => (
              <li key={k} className="flex items-center justify-between gap-2">
                <span>{MODULE_LABELS[k]}</span>
                {me.modules.includes(k) ? <Badge tone="green">Enabled</Badge> : <Badge>Not licensed</Badge>}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
