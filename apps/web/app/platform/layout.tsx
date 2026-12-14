'use client';
import { Building2, LogOut } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect } from 'react';
import { signOut } from '@/components/sign-out';
import { ThemeToggle } from '@/components/theme-toggle';
import { Spinner } from '@/components/ui';
import { useMe } from '@/lib/session';

/** SEDS console: companies, licences, modules, branding and first administrators. */
export default function PlatformLayout({ children }: { children: ReactNode }) {
  const { data: me, isLoading } = useMe();
  const router = useRouter();
  useEffect(() => {
    if (isLoading) return;
    if (!me) router.replace('/login');
    else if (!me.user.isPlatformAdmin) router.replace('/dashboard');
  }, [me, isLoading, router]);
  if (isLoading || !me?.user.isPlatformAdmin) return <Spinner />;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between bg-rail px-4 text-white md:px-8">
        <Link href="/platform" className="flex items-center gap-3 font-display font-extrabold tracking-tight">
          <span className="flex size-9 items-center justify-center rounded-xl bg-brand-600">
            <Building2 className="size-5" aria-hidden />
          </span>
          SEDS · Platform console
        </Link>
        <div className="flex items-center gap-3 text-sm">
          <span className="hidden text-white/60 sm:inline">{me.user.name}</span>
          <ThemeToggle className="border-white/10 bg-white/5 text-white/80 hover:text-white" />
          <button onClick={signOut} className="flex items-center gap-2 rounded-xl px-3 py-2 text-white/70 hover:bg-white/10 hover:text-white">
            <LogOut className="size-4" aria-hidden />
            Sign out
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl p-4 md:p-8">{children}</main>
    </div>
  );
}
