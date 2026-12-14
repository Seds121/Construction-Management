'use client';
import { moduleEnabled, type PermissionKey, type RouteModule } from '@seds/permissions';
import { useQueryClient } from '@tanstack/react-query';
import { Building2, CreditCard, FileText, LayoutDashboard, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Splash, useSplash } from '@/components/splash';
import { api } from '@/lib/api';
import { useCan, useMe } from '@/lib/session';

const QUICK: { href: string; label: string; hint: string; icon: LucideIcon; module: RouteModule; permission?: PermissionKey }[] = [
  { href: '/dashboard', label: 'Open dashboard', hint: 'Projects, payments and balances', icon: LayoutDashboard, module: 'core' },
  { href: '/quotations/new', label: 'New quotation', hint: 'Grey, red or finishes template', icon: FileText, module: 'sales', permission: 'quotation.create' },
  { href: '/receipts/new', label: 'Record client payment', hint: 'Receipt with PDF', icon: CreditCard, module: 'sales', permission: 'receipt.create' },
  { href: '/projects', label: 'Projects and site progress', hint: 'Every site in one place', icon: Building2, module: 'projects', permission: 'dashboard.project' },
];

function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

/** Shown right after signing in, until the user ticks "Don't show this again". */
export default function WelcomePage() {
  const { data: me, isLoading } = useMe();
  const can = useCan();
  const router = useRouter();
  const qc = useQueryClient();
  const splash = useSplash(isLoading);
  const [hidden, setHidden] = useState(false);
  const [hello, setHello] = useState('Welcome');

  useEffect(() => setHello(greeting()), []);
  useEffect(() => setHidden(me?.user.welcomeHidden ?? false), [me?.user.welcomeHidden]);
  useEffect(() => {
    if (isLoading) return;
    if (!me) router.replace('/login');
    else if (me.user.isPlatformAdmin) router.replace('/platform');
    else if (!me.company) router.replace('/dashboard');
  }, [me, isLoading, router]);

  if (splash || !me?.company) return <Splash />;
  const company = me.company;
  const quick = QUICK.filter((q) => moduleEnabled(me, q.module) && (!q.permission || can(q.permission)));

  async function toggleHidden(value: boolean) {
    setHidden(value);
    try {
      qc.setQueryData(['me'], await api.auth.updatePrefs({ welcomeHidden: value }));
    } catch {
      setHidden(!value);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center bg-canvas p-4 pb-16 md:p-8">
      <div className="w-full max-w-[860px] animate-[rise_.6s_ease-out_both] overflow-hidden rounded-[28px] bg-surface shadow-[0_1px_2px_rgb(15_23_42/.04),0_12px_40px_rgb(15_23_42/.08)]">
        <div className="h-2 bg-brand-600" />
        <div className="flex flex-col gap-7 p-6 md:px-14 md:pt-12 md:pb-10">
          <div className="flex items-center gap-4">
            {company.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={company.logoUrl} alt={`${company.name} logo`} className="size-[72px] rounded-[20px] border border-slate-200 bg-white object-contain p-1.5" />
            ) : (
              <span className="flex size-[72px] items-center justify-center rounded-[20px] bg-brand-600 font-display text-2xl font-extrabold text-white">{initials(company.name)}</span>
            )}
            <div className="min-w-0">
              <div className="truncate text-lg font-bold">{company.name}</div>
              <div className="text-sm text-slate-500">{me.role?.name}</div>
            </div>
          </div>
          <div>
            <h1 className="text-3xl leading-tight font-extrabold tracking-tight md:text-[40px]">Welcome to Construction Management Software</h1>
            <p className="mt-3.5 text-lg text-slate-600">
              {hello}, {me.user.name}.{me.role && <> You are signed in as <strong className="text-slate-900">{me.role.name}</strong>.</>}
            </p>
          </div>
          <div className="grid gap-3.5 sm:grid-cols-2">
            {quick.map((q) => (
              <Link key={q.href} href={q.href} className="flex items-center gap-3.5 rounded-2xl border border-slate-200 px-4 py-4 transition hover:border-brand-500 hover:bg-brand-50">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                  <q.icon className="size-5" aria-hidden />
                </span>
                <span>
                  <span className="block font-semibold">{q.label}</span>
                  <span className="text-sm text-slate-500">{q.hint}</span>
                </span>
              </Link>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/dashboard?tour=1" className="rounded-2xl bg-brand-600 px-5 py-3.5 font-semibold text-white transition hover:bg-brand-700">
              {me.user.tourDone ? 'Take the tour again' : 'Take a 1-minute tour'}
            </Link>
            <Link href="/dashboard" className="rounded-2xl border border-slate-300 px-5 py-3.5 font-semibold transition hover:bg-slate-50">
              Go to dashboard
            </Link>
            <label className="flex items-center gap-2 text-sm text-slate-600 sm:ml-auto">
              <input type="checkbox" checked={hidden} onChange={(e) => toggleHidden(e.target.checked)} className="size-[18px] accent-brand-600" />
              Don&apos;t show this again
            </label>
          </div>
        </div>
      </div>
      <p className="absolute bottom-6 text-xs text-slate-500">Powered by seds.pk · 051-8449970</p>
    </main>
  );
}
