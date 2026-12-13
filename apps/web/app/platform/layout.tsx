'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect } from 'react';
import { signOut } from '@/components/sign-out';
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
      <header className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-4 py-3 text-white md:px-8">
        <Link href="/platform" className="font-semibold">
          SEDS · Platform console
        </Link>
        <div className="flex items-center gap-4 text-sm">
          <span className="hidden text-slate-300 sm:inline">{me.user.name}</span>
          <button onClick={signOut} className="text-slate-200 hover:text-white">
            Sign out
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl p-4 md:p-8">{children}</main>
    </div>
  );
}
