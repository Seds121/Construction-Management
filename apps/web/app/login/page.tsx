'use client';
import { useQueryClient } from '@tanstack/react-query';
import { Building2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { ThemeToggle } from '@/components/theme-toggle';
import { Alert, Button, Field, Input } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { me } = await api.auth.login({ identifier, password });
      qc.setQueryData(['me'], me);
      router.replace(me.user.isPlatformAdmin ? '/platform' : me.user.welcomeHidden ? '/dashboard' : '/welcome');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="relative hidden overflow-hidden bg-rail p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div aria-hidden className="absolute -top-32 -right-32 size-[28rem] rounded-full bg-brand-600/30 blur-3xl" />
        <div aria-hidden className="absolute -bottom-40 -left-24 size-[24rem] rounded-full bg-[#0891b2]/20 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-xl bg-brand-600">
            <Building2 className="size-6" aria-hidden />
          </span>
          <span className="font-display text-lg font-extrabold tracking-tight">SEDS Construction ERP</span>
        </div>
        <div className="relative max-w-md space-y-4">
          <h2 className="text-4xl leading-tight font-extrabold tracking-tight">Every project, payment and site team in one place.</h2>
          <p className="text-white/60">Quotations, client payments, teams, suppliers, expenses and reports for your construction company, on the web and on your phone.</p>
        </div>
        <p className="relative text-xs text-white/40">© SEDS</p>
      </section>
      <section className="relative flex items-center justify-center p-6">
        <ThemeToggle className="absolute top-4 right-4" />
        <form onSubmit={submit} className="w-full max-w-sm space-y-5">
          <div className="space-y-1.5">
            <span className="mb-6 flex size-11 items-center justify-center rounded-xl bg-brand-600 text-white lg:hidden">
              <Building2 className="size-6" aria-hidden />
            </span>
            <h1 className="text-3xl font-extrabold tracking-tight">Welcome back</h1>
            <p className="text-sm text-slate-500">Sign in to SEDS Construction ERP</p>
          </div>
          {error && <Alert>{error}</Alert>}
          <Field label="Email or phone">
            <Input autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required />
          </Field>
          <Field label="Password">
            <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          <Button type="submit" disabled={busy} className="h-11 w-full">
            {busy ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>
      </section>
    </main>
  );
}
