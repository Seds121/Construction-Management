'use client';
import { Building2, History, LayoutDashboard, LogOut, type LucideIcon, Menu, Plus, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import { initials } from '@/components/platform';
import { signOut } from '@/components/sign-out';
import { SedsMark, Splash, useSplash } from '@/components/splash';
import { ThemeToggle } from '@/components/theme-toggle';
import { cx } from '@/components/ui';
import { useMe } from '@/lib/session';

const NAV: { href: string; label: string; icon: LucideIcon; exact?: boolean }[] = [
  { href: '/platform', label: 'Overview', icon: LayoutDashboard, exact: true },
  { href: '/platform/companies', label: 'Companies', icon: Building2 },
  { href: '/platform/activity', label: 'Activity log', icon: History },
];

/** SEDS console: companies, licences, modules, branding, first administrators and the console's activity log. */
export default function PlatformLayout({ children }: { children: ReactNode }) {
  const { data: me, isLoading } = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const splash = useSplash(isLoading);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => setMenuOpen(false), [pathname]);
  useEffect(() => {
    if (isLoading) return;
    if (!me) router.replace('/login');
    else if (!me.user.isPlatformAdmin) router.replace('/dashboard');
  }, [me, isLoading, router]);
  if (splash || !me?.user.isPlatformAdmin) return <Splash />;

  const sidebar = (
    <div className="flex h-full flex-col gap-6 overflow-y-auto px-3 py-5 text-slate-300 [color-scheme:dark]">
      <Link href="/platform" className="flex items-center gap-3 px-2">
        <SedsMark size={40} />
        <div className="min-w-0">
          <div className="font-display text-lg leading-tight font-extrabold tracking-tight text-white">SEDS</div>
          <div className="truncate text-xs text-white/50">Platform console</div>
        </div>
      </Link>
      <Link
        href="/platform/companies/new"
        className="mx-2 flex items-center justify-center gap-2 rounded-xl bg-brand-600 px-3 py-2.5 text-sm font-semibold text-white shadow-lg shadow-brand-600/25 transition hover:bg-brand-700"
      >
        <Plus className="size-4" aria-hidden />
        New company
      </Link>
      <nav className="flex-1">
        <div className="px-3 pb-1.5 text-[11px] font-semibold tracking-wider text-white/35 uppercase">Console</div>
        <ul className="space-y-0.5">
          {NAV.map((n) => {
            const active = n.exact ? pathname === n.href : pathname.startsWith(n.href) && !pathname.startsWith('/platform/companies/new');
            return (
              <li key={n.href}>
                <Link
                  href={n.href}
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
      </nav>
      <div className="mx-2 rounded-2xl border border-white/10 bg-white/5 p-3 text-xs text-white/55">
        SEDS manages licences, modules and administrators. Company finances stay private to each company.
      </div>
      <div className="border-t border-white/10 pt-3">
        <div className="flex items-center gap-3 px-3 py-2">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">{initials(me.user.name)}</div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm text-white/85">{me.user.name}</div>
            <div className="text-[11px] text-white/45">SEDS administrator</div>
          </div>
          <button onClick={signOut} className="rounded-lg p-1.5 text-white/50 hover:bg-white/10 hover:text-white" aria-label="Sign out" title="Sign out">
            <LogOut className="size-4" aria-hidden />
          </button>
        </div>
        <p className="px-3 pt-2 text-[11px] text-white/35">seds.pk · 051-8449970</p>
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
          <div className="flex min-w-0 flex-1 items-center gap-2 font-semibold md:hidden">
            <SedsMark size={28} /> SEDS console
          </div>
          <div className="hidden flex-1 text-sm text-slate-500 md:block">
            {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </div>
          <ThemeToggle />
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}
