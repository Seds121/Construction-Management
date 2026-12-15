'use client';
import type { PlatformOverview } from '@seds/contracts';
import { MODULE_LABELS } from '@seds/permissions';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, Building2, CalendarClock, History, Plus, ShieldCheck, Users } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ActivityRow, CompanyTile, initials, timeAgo } from '@/components/platform';
import { Card, Stat } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/session';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });

/** Console home: licence health, users, growth, module use, companies and recent activity. */
export default function PlatformHome() {
  const { data: me } = useMe();
  const overview = useQuery({ queryKey: ['platform', 'overview'], queryFn: api.platform.overview });
  const companies = useQuery({ queryKey: ['platform', 'companies'], queryFn: api.platform.listCompanies });
  const o = overview.data;

  return (
    <div className="space-y-6">
      <Hero name={me?.user.name ?? ''} o={o} />

      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        <Stat label="Companies" icon={Building2} value={o ? o.companies.total : '–'} hint={o ? `${o.companies.active} active` : ' '} />
        <Stat
          label="Company users"
          icon={Users}
          value={o ? o.users.total : '–'}
          hint={o ? `${o.users.signedInLast7Days} signed in this week` : ' '}
        />
        <Stat
          label="Licences ending in 30 days"
          icon={CalendarClock}
          tone={o?.companies.expiringSoon ? 'amber' : undefined}
          value={o ? o.companies.expiringSoon : '–'}
          hint={o ? (o.companies.expired ? `${o.companies.expired} already ended` : 'None ended') : ' '}
        />
        <Stat
          label="Suspended"
          icon={AlertTriangle}
          tone={o?.companies.suspended ? 'red' : 'green'}
          value={o ? o.companies.suspended : '–'}
          hint={o ? `${o.users.openSessions} users with an open session` : ' '}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3 [&>*]:min-w-0">
        <Card
          title="Companies"
          className="lg:col-span-2"
          actions={
            <Link className="flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline" href="/platform/companies">
              All companies <ArrowRight className="size-4" aria-hidden />
            </Link>
          }
        >
          {companies.data ? (
            companies.data.length ? (
              <div className="grid gap-3 sm:grid-cols-2 [&>*]:min-w-0">
                {companies.data.slice(0, 6).map((c) => (
                  <CompanyTile key={c.id} c={c} stats={o?.perCompany.find((p) => p.companyId === c.id)} />
                ))}
              </div>
            ) : (
              <EmptyCompanies />
            )
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 [&>*]:min-w-0">
              {[0, 1].map((i) => (
                <div key={i} className="h-36 animate-pulse rounded-2xl bg-slate-100" />
              ))}
            </div>
          )}
        </Card>

        <Card
          title="Recent activity"
          actions={
            <Link className="flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline" href="/platform/activity">
              Activity log <ArrowRight className="size-4" aria-hidden />
            </Link>
          }
        >
          {o ? (
            o.recentActivity.length ? (
              <ul>
                {o.recentActivity.slice(0, 6).map((e, i, all) => (
                  <ActivityRow key={e.id} e={e} compact last={i === all.length - 1} />
                ))}
              </ul>
            ) : (
              <p className="py-6 text-center text-sm text-slate-500">Nothing yet. Actions you take in the console appear here.</p>
            )
          ) : (
            <div className="h-64 animate-pulse rounded-xl bg-slate-100" />
          )}
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3 [&>*]:min-w-0">
        <Card title="New users per month">
          <p className="-mt-3 mb-3 text-sm text-slate-500">Company users added, last 6 months</p>
          {o ? <GrowthBars growth={o.growth} /> : <div className="h-48 animate-pulse rounded-xl bg-slate-100" />}
        </Card>
        <Card title="Modules in use">
          <p className="-mt-3 mb-3 text-sm text-slate-500">Active companies with each module</p>
          {o ? <ModuleBars o={o} /> : <div className="h-48 animate-pulse rounded-xl bg-slate-100" />}
        </Card>
        <Card title="Latest sign-ins">
          {o ? (
            o.recentSignIns.length ? (
              <ul className="space-y-3">
                {o.recentSignIns.map((s) => (
                  <li key={s.userId} className="flex items-center gap-3">
                    <span
                      className={`flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold ${s.isPlatformAdmin ? 'bg-rail text-white' : 'bg-brand-50 text-brand-700'}`}
                    >
                      {initials(s.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{s.name}</div>
                      <div className="truncate text-xs text-slate-500">{s.isPlatformAdmin ? 'SEDS administrator' : (s.companyName ?? 'No active company')}</div>
                    </div>
                    <span className="shrink-0 text-xs text-slate-500">{timeAgo(s.at)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-6 text-center text-sm text-slate-500">No sign-ins yet.</p>
            )
          ) : (
            <div className="h-48 animate-pulse rounded-xl bg-slate-100" />
          )}
        </Card>
      </div>
    </div>
  );
}

function Hero({ name, o }: { name: string; o?: PlatformOverview }) {
  const attention = o ? o.companies.expiringSoon + o.companies.expired + o.companies.suspended : 0;
  return (
    <section className="relative overflow-hidden rounded-3xl bg-rail px-6 py-7 text-white shadow-card md:px-8 md:py-9">
      {/* Decorative skyline */}
      <svg className="pointer-events-none absolute right-0 bottom-0 h-full w-auto max-w-[60%] text-white/[0.06]" viewBox="0 0 400 200" fill="currentColor" aria-hidden>
        <rect x="20" y="90" width="50" height="110" rx="4" />
        <rect x="80" y="40" width="60" height="160" rx="4" />
        <rect x="150" y="110" width="40" height="90" rx="4" />
        <rect x="200" y="20" width="70" height="180" rx="4" />
        <rect x="280" y="70" width="50" height="130" rx="4" />
        <rect x="340" y="120" width="50" height="80" rx="4" />
        <path d="M235 20 L235 0 L300 0" stroke="currentColor" strokeWidth="6" fill="none" />
      </svg>
      <div className="pointer-events-none absolute -top-24 -left-16 size-72 rounded-full bg-brand-600/30 blur-3xl" aria-hidden />
      <div className="relative flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white/80">
            <ShieldCheck className="size-3.5" aria-hidden /> SEDS platform console
          </div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight md:text-3xl">
            {greeting()}, {name.split(' ')[0]}
          </h1>
          <p className="mt-1.5 max-w-xl text-sm text-white/70 md:text-base">
            {!o
              ? 'Loading your companies…'
              : attention
                ? `${attention} ${attention === 1 ? 'company needs' : 'companies need'} attention: licences ending soon or suspended.`
                : `All ${o.companies.total} ${o.companies.total === 1 ? 'company is' : 'companies are'} active with valid licences.`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/platform/companies/new"
            className="flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold shadow-lg shadow-brand-600/30 transition hover:bg-brand-700"
          >
            <Plus className="size-4" aria-hidden /> New company
          </Link>
          <Link href="/platform/activity" className="flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2.5 text-sm font-semibold transition hover:bg-white/15">
            <History className="size-4" aria-hidden /> Activity log
          </Link>
        </div>
      </div>
    </section>
  );
}

function EmptyCompanies() {
  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
        <Building2 className="size-7" aria-hidden />
      </span>
      <div className="font-semibold">No companies yet</div>
      <p className="max-w-sm text-sm text-slate-500">Create the first company with its administrator and modules. They can sign in straight away.</p>
      <Link href="/platform/companies/new" className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
        New company
      </Link>
    </div>
  );
}

/** Single-series bars: users added per month. Hover shows the month's users and companies. */
function GrowthBars({ growth }: { growth: PlatformOverview['growth'] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...growth.map((g) => g.users));
  const h = hover === null ? null : growth[hover];
  return (
    <div className="relative">
      <div className="flex h-44 items-end gap-2 border-b border-slate-200" onMouseLeave={() => setHover(null)}>
        {growth.map((g, i) => (
          <div key={g.month} className={`flex h-full flex-1 flex-col justify-end rounded-t-lg px-1 ${hover === i ? 'bg-slate-100' : ''}`} onMouseEnter={() => setHover(i)}>
            {g.users > 0 && <div className="mb-1 text-center text-[11px] font-semibold text-slate-600">{g.users}</div>}
            <div className="mx-auto w-full max-w-7 rounded-t bg-[#2563eb]" style={{ height: `${(g.users / max) * 80}%`, minHeight: g.users ? 3 : 0 }} />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-2">
        {growth.map((g) => (
          <div key={g.month} className="flex-1 text-center text-xs text-slate-500">
            {monthLabel(g.month)}
          </div>
        ))}
      </div>
      {h && hover !== null && (
        <div
          className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-xl border border-slate-200 bg-surface px-3 py-2 text-xs shadow-lg"
          style={{ left: `${((hover + 0.5) / growth.length) * 100}%` }}
        >
          <div className="mb-0.5 font-semibold">
            {new Date(`${h.month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
          </div>
          <div className="text-slate-600">{h.users} users added</div>
          <div className="text-slate-600">{h.companies} companies created</div>
        </div>
      )}
      <table className="sr-only">
        <caption>Users and companies added per month</caption>
        <tbody>
          {growth.map((g) => (
            <tr key={g.month}>
              <th>{g.month}</th>
              <td>{g.users} users</td>
              <td>{g.companies} companies</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ModuleBars({ o }: { o: PlatformOverview }) {
  const total = Math.max(1, o.companies.active);
  return (
    <ul className="space-y-2.5">
      {o.modules.map((m) => (
        <li key={m.key} title={`${m.companies} of ${o.companies.active} active companies`}>
          <div className="mb-1 flex justify-between text-xs">
            <span className="font-medium">{MODULE_LABELS[m.key]}</span>
            <span className="text-slate-500">
              {m.companies} / {o.companies.active}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-[#2563eb]" style={{ width: `${(m.companies / total) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
