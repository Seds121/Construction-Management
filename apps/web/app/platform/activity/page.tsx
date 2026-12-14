'use client';
import type { PlatformActivity } from '@seds/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { History, LogIn } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ACTION_FILTERS, ActivityRow, fullTime, initials, timeAgo } from '@/components/platform';
import { Button, Card, cx, PageHeader, Select } from '@/components/ui';
import { api } from '@/lib/api';

type Tab = 'actions' | 'sign-ins';

const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(today);
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
};

/** Everything done in the SEDS console, newest first, plus the latest sign-in of every user. */
export default function ActivityPage() {
  const [tab, setTab] = useState<Tab>('actions');
  const [companyId, setCompanyId] = useState('');
  const [action, setAction] = useState('');
  const companies = useQuery({ queryKey: ['platform', 'companies'], queryFn: api.platform.listCompanies });

  return (
    <>
      <PageHeader title="Activity log" subtitle="Who did what in the SEDS console, and when users last signed in. Company business records are not shown here." />
      <div role="tablist" className="mb-5 inline-flex rounded-xl bg-slate-200/70 p-1 text-sm">
        {(
          [
            { value: 'actions', label: 'Console actions', icon: History },
            { value: 'sign-ins', label: 'Sign-ins', icon: LogIn },
          ] as const
        ).map((t) => (
          <button
            key={t.value}
            role="tab"
            aria-selected={tab === t.value}
            onClick={() => setTab(t.value)}
            className={cx(
              'flex items-center gap-2 rounded-lg px-4 py-2 transition',
              tab === t.value ? 'bg-surface font-semibold text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800',
            )}
          >
            <t.icon className="size-4" aria-hidden />
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'actions' ? (
        <>
          <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:w-2/3">
            <Select value={companyId} onChange={(e) => setCompanyId(e.target.value)} aria-label="Company">
              <option value="">All companies</option>
              {companies.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.code})
                </option>
              ))}
            </Select>
            <Select value={action} onChange={(e) => setAction(e.target.value)} aria-label="Action">
              {ACTION_FILTERS.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </Select>
          </div>
          <ActionsTimeline companyId={companyId} action={action} />
        </>
      ) : (
        <SignIns />
      )}
    </>
  );
}

function ActionsTimeline({ companyId, action }: { companyId: string; action: string }) {
  const q = useInfiniteQuery({
    queryKey: ['platform', 'activity', companyId, action],
    queryFn: ({ pageParam }) => api.platform.activity({ companyId: companyId || undefined, action: action || undefined, before: pageParam, limit: 30 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
  });
  const days = useMemo(() => {
    const groups: { day: string; items: PlatformActivity[] }[] = [];
    for (const e of q.data?.pages.flatMap((p) => p.items) ?? []) {
      const day = dayLabel(e.at);
      const g = groups[groups.length - 1];
      if (g?.day === day) g.items.push(e);
      else groups.push({ day, items: [e] });
    }
    return groups;
  }, [q.data]);

  if (q.isLoading) return <div className="h-72 animate-pulse rounded-2xl bg-slate-100" />;
  if (!days.length)
    return (
      <Card>
        <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-slate-500">
          <History className="size-8 text-slate-300" aria-hidden />
          No activity matches these filters.
        </div>
      </Card>
    );
  return (
    <div className="space-y-5">
      {days.map((g) => (
        <Card key={g.day}>
          <div className="mb-4 text-xs font-semibold tracking-wider text-slate-500 uppercase">{g.day}</div>
          <ul>
            {g.items.map((e, i) => (
              <ActivityRow key={e.id} e={e} last={i === g.items.length - 1} />
            ))}
          </ul>
        </Card>
      ))}
      {q.hasNextPage && (
        <div className="flex justify-center">
          <Button variant="secondary" onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage}>
            {q.isFetchingNextPage ? 'Loading…' : 'Show older activity'}
          </Button>
        </div>
      )}
    </div>
  );
}

function SignIns() {
  const q = useQuery({ queryKey: ['platform', 'sign-ins'], queryFn: api.platform.signIns });
  if (q.isLoading) return <div className="h-72 animate-pulse rounded-2xl bg-slate-100" />;
  return (
    <Card>
      <p className="-mt-1 mb-4 text-sm text-slate-500">Latest sign-in of each user, newest first.</p>
      <ul className="divide-y divide-slate-100">
        {q.data?.map((s) => (
          <li key={s.userId} className="flex items-center gap-3 py-3">
            <span
              className={`flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold ${s.isPlatformAdmin ? 'bg-rail text-white' : 'bg-brand-50 text-brand-700'}`}
            >
              {initials(s.name)}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{s.name}</div>
              <div className="truncate text-xs text-slate-500">{s.isPlatformAdmin ? 'SEDS administrator' : (s.companyName ?? 'No active company')}</div>
            </div>
            <div className="shrink-0 text-right">
              <div className="text-sm">{timeAgo(s.at)}</div>
              <div className="text-xs text-slate-500">{fullTime(s.at)}</div>
            </div>
          </li>
        ))}
        {!q.data?.length && <li className="py-8 text-center text-sm text-slate-500">No sign-ins yet.</li>}
      </ul>
    </Card>
  );
}
