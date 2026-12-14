'use client';
import { formatPKR } from '@seds/domain';
import { allowedEntryForms, MODULE_KEYS, MODULE_LABELS } from '@seds/permissions';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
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

const monthStart = () => `${new Date().toISOString().slice(0, 7)}-01`;

/** Company-wide totals (12A) for the owner: period figures follow the date filter, balances are as of today. Each card opens its detail. */
function CompanyTotals() {
  const [period, setPeriod] = useState({ from: monthStart(), to: new Date().toISOString().slice(0, 10) });
  const d = useQuery({ queryKey: ['dashboard', 'company', period], queryFn: () => api.reports.companyDashboard(period) });
  const q = `from=${period.from}&to=${period.to}`;
  const card = (label: string, value: string | number, href: string, tone?: 'green' | 'red' | 'amber') => (
    <Link href={href} className="block hover:opacity-80">
      <Stat label={label} value={typeof value === 'number' ? value : formatPKR(value)} tone={tone} />
    </Link>
  );
  return (
    <Card
      title="Company totals"
      className="lg:col-span-2"
      actions={
        <div className="flex items-center gap-2 text-sm">
          <Input type="date" value={period.from} onChange={(e) => setPeriod({ ...period, from: e.target.value })} aria-label="From" />
          <span>to</span>
          <Input type="date" value={period.to} onChange={(e) => setPeriod({ ...period, to: e.target.value })} aria-label="To" />
        </div>
      }
    >
      {!d.data ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <>
          <p className="mb-3 text-xs text-slate-500">Period {d.data.from} to {d.data.to}. Liabilities and balances are as of today.</p>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            {card('Active projects', d.data.activeProjects, '/projects')}
            {card('Total contract value', d.data.totalContractValue, '/reports/project-costs?status=active')}
            {card('Client receipts', d.data.clientReceipts, `/reports/cash-ledger?${q}`, 'green')}
            {card('Outstanding client invoices', d.data.outstandingClientInvoices, '/reports/customer-balances', 'amber')}
            {card('Team / supplier liabilities', String(Number(d.data.teamLiabilities) + Number(d.data.supplierLiabilities)), '/reports/supplier-payables', 'red')}
            {card('Overhead in period', d.data.overhead, `/reports/overheads?${q}`)}
            {card('Company account balance', d.data.cashBalance, '/reports/cash-ledger')}
            {card('Money in (period)', d.data.moneyIn, `/reports/income-expenditure?${q}`, 'green')}
            {card('Salaries due', d.data.salariesDue, '/salaries', d.data.salariesDue === '0.00' ? undefined : 'amber')}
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

  return (
    <>
      <PageHeader title={`Welcome, ${me.user.name}`} subtitle={`${me.company.name} · ${me.company.code}`} />
      <div className="grid gap-6 lg:grid-cols-2">
        {can('dashboard.company') && <CompanyTotals />}
        {can('dashboard.project') && (
          <Card
            title="Recent projects"
            className="lg:col-span-2"
            actions={
              <Link className="text-sm text-brand-700 hover:underline" href="/projects">
                View all projects
              </Link>
            }
          >
            {recent.data?.items.length ? (
              <ul className="divide-y divide-slate-100">
                {recent.data.items.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <Link className="font-medium text-brand-700 hover:underline" href={`/projects/${p.id}`}>
                      {p.name}
                    </Link>
                    <span className="text-slate-600">{p.customerName}</span>
                    <span className="text-slate-600">{p.currentStage ?? 'No stage yet'}</span>
                    {p.contractValue && <span>{formatPKR(p.contractValue)}</span>}
                    <Badge tone={STATUS_TONE[p.status]}>{p.status.replace('_', ' ')}</Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">No projects yet.</p>
            )}
          </Card>
        )}
        <Card title="Quick entry">
          {forms.length === 0 ? (
            <p className="text-sm text-slate-600">No entry forms are available for your role.</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {forms.map((f) =>
                ENTRY_FORM_HREF[f.key] ? (
                  <li key={f.key}>
                    <Link href={ENTRY_FORM_HREF[f.key]!} className="flex items-center justify-between rounded-md border border-brand-600 px-3 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50">
                      {f.label}
                    </Link>
                  </li>
                ) : (
                  <li key={f.key} className="flex items-center justify-between rounded-md border border-slate-200 px-3 py-2 text-sm">
                    <span>{f.label}</span>
                    <Badge>Phase {f.phase}</Badge>
                  </li>
                ),
              )}
            </ul>
          )}
        </Card>
        <Card title="Licensed modules">
          <ul className="space-y-2 text-sm">
            {MODULE_KEYS.map((k) => (
              <li key={k} className="flex items-center justify-between">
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
