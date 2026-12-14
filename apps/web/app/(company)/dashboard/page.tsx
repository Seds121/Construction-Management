'use client';
import { allowedEntryForms, MODULE_KEYS, MODULE_LABELS } from '@seds/permissions';
import { Badge, Card, PageHeader } from '@/components/ui';
import { useMe } from '@/lib/session';

export default function DashboardPage() {
  const { data: me } = useMe();
  if (!me?.company) return null;
  const forms = allowedEntryForms(me);

  return (
    <>
      <PageHeader title={`Welcome, ${me.user.name}`} subtitle={`${me.company.name} · ${me.company.code}`} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Quick entry">
          {forms.length === 0 ? (
            <p className="text-sm text-slate-600">No entry forms are available for your role.</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {forms.map((f) => (
                <li key={f.key} className="flex items-center justify-between rounded-md border border-slate-200 px-3 py-2 text-sm">
                  <span>{f.label}</span>
                  <Badge>Phase {f.phase}</Badge>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-slate-500">Entry forms arrive in the phases shown; your access to each is already set.</p>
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
