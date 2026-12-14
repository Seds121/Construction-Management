'use client';
import { formatPKR } from '@seds/domain';
import { allowedEntryForms, MODULE_KEYS, MODULE_LABELS } from '@seds/permissions';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { STATUS_TONE } from '@/components/sales/lines';
import { Badge, Card, PageHeader } from '@/components/ui';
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
};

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
