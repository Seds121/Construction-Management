'use client';
import type { PlatformCompany } from '@seds/contracts';
import type { ModuleKey } from '@seds/permissions';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { ModulePicker } from '@/components/module-picker';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { ActivityRow, CompanyLogo, LicenceBadge } from '@/components/platform';
import { Alert, Badge, Button, Card, Field, Input, Spinner } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';

export default function CompanyDetailPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const key = ['platform', 'company', id];
  const { data: c, isLoading } = useQuery({ queryKey: key, queryFn: () => api.platform.getCompany(id) });
  const set = (next: PlatformCompany) => {
    qc.setQueryData(key, next);
    void qc.invalidateQueries({ queryKey: ['platform'] });
  };

  const [modules, setModules] = useState<ModuleKey[]>([]);
  const [licence, setLicence] = useState({ name: '', licenceStart: '', licenceEnd: '', maxUsers: '' });
  useEffect(() => {
    if (!c) return;
    setModules(c.modules);
    setLicence({ name: c.name, licenceStart: c.licenceStart ?? '', licenceEnd: c.licenceEnd ?? '', maxUsers: c.limits.maxUsers?.toString() ?? '' });
  }, [c]);

  const saveModules = useMutation({ mutationFn: () => api.platform.setModules(id, { modules }), onSuccess: set });
  const saveLicence = useMutation({
    mutationFn: () =>
      api.platform.updateCompany(id, {
        name: licence.name,
        licenceStart: licence.licenceStart || null,
        licenceEnd: licence.licenceEnd || null,
        limits: licence.maxUsers ? { maxUsers: Number(licence.maxUsers) } : {},
      }),
    onSuccess: set,
  });
  const status = useMutation({ mutationFn: (s: 'active' | 'suspended') => api.platform.updateCompany(id, { status: s }), onSuccess: set });
  const logo = useMutation({ mutationFn: (f: File) => api.platform.uploadLogo(id, f, f.name), onSuccess: set });

  if (isLoading || !c) return <Spinner />;

  return (
    <>
      <Link href="/platform/companies" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" aria-hidden /> All companies
      </Link>
      <section className="mb-6 flex flex-col gap-4 rounded-3xl border border-slate-200 bg-surface p-5 shadow-card sm:flex-row sm:items-center md:p-6">
        <CompanyLogo name={c.name} logoUrl={c.logoUrl} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl font-extrabold tracking-tight">{c.name}</h1>
            <LicenceBadge c={c} />
          </div>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-500">
            <span className="font-mono">{c.code}</span>
            <span>Created {new Date(c.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
            <span>{c.modules.length} modules</span>
            <span>
              {c.admins.length} administrator{c.admins.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>
        {c.status === 'active' ? (
          <Button variant="danger" onClick={() => confirm(`Suspend ${c.name}? Its users are signed out; records are kept.`) && status.mutate('suspended')}>
            Suspend
          </Button>
        ) : (
          <Button onClick={() => status.mutate('active')}>Reactivate</Button>
        )}
      </section>
      {c.status === 'suspended' && (
        <div className="mb-4">
          <Alert>This company is suspended. Its users cannot sign in; all records are kept.</Alert>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Logo">
          <div className="flex flex-col items-center gap-3">
            {c.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={c.logoUrl} alt="" className="h-24 w-24 object-contain" />
            ) : (
              <div className="flex h-24 w-24 items-center justify-center rounded bg-slate-100 text-xs text-slate-500">No logo</div>
            )}
            <label className="cursor-pointer text-sm font-medium text-brand-700">
              Upload logo
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && logo.mutate(e.target.files[0])} />
            </label>
            {logo.error && <Alert>{errorMessage(logo.error)}</Alert>}
          </div>
        </Card>
        <Card title="Licence" className="lg:col-span-2">
          <form
            className="grid gap-3 sm:grid-cols-2"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              saveLicence.mutate();
            }}
          >
            <Field label="Company name" error={fieldErrors(saveLicence.error).name}>
              <Input value={licence.name} onChange={(e) => setLicence({ ...licence, name: e.target.value })} />
            </Field>
            <Field label="User limit" hint="Blank for no limit">
              <Input inputMode="numeric" value={licence.maxUsers} onChange={(e) => setLicence({ ...licence, maxUsers: e.target.value })} />
            </Field>
            <Field label="Licence start">
              <Input type="date" value={licence.licenceStart} onChange={(e) => setLicence({ ...licence, licenceStart: e.target.value })} />
            </Field>
            <Field label="Licence end" hint="Stored for reference; expiry is not enforced yet">
              <Input type="date" value={licence.licenceEnd} onChange={(e) => setLicence({ ...licence, licenceEnd: e.target.value })} />
            </Field>
            <div className="sm:col-span-2">
              {saveLicence.error && <Alert>{errorMessage(saveLicence.error)}</Alert>}
              <Button type="submit" disabled={saveLicence.isPending}>
                Save licence
              </Button>
            </div>
          </form>
        </Card>
        <Card title="Enabled modules" className="lg:col-span-2">
          <ModulePicker value={modules} onChange={setModules} />
          <p className="mt-3 text-xs text-slate-500">A disabled module disappears from the company's screens and its API routes stop answering.</p>
          {saveModules.error && <Alert>{errorMessage(saveModules.error)}</Alert>}
          <Button className="mt-3" onClick={() => saveModules.mutate()} disabled={saveModules.isPending}>
            Save modules
          </Button>
        </Card>
        <AdminsCard company={c} onChange={set} />
        <CompanyActivity companyId={c.id} />
      </div>
    </>
  );
}

function AdminsCard({ company, onChange }: { company: PlatformCompany; onChange: (c: PlatformCompany) => void }) {
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '' });
  const [reset, setReset] = useState<{ userId: string; password: string } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () =>
      api.platform.createAdmin(company.id, { name: form.name, email: form.email || undefined, phone: form.phone || undefined, password: form.password }),
    onSuccess: (c) => {
      onChange(c);
      setForm({ name: '', email: '', phone: '', password: '' });
    },
  });
  const resetPw = useMutation({
    mutationFn: () => api.platform.resetAdminPassword(company.id, reset!.userId, { password: reset!.password }),
    onSuccess: () => {
      setReset(null);
      setDone('Password reset. The administrator has been signed out everywhere.');
    },
  });
  const errs = fieldErrors(add.error);

  return (
    <Card title="Company administrators">
      <ul className="mb-4 space-y-2 text-sm">
        {company.admins.map((a) => (
          <li key={a.id} className="flex items-center justify-between gap-2">
            <span>
              {a.name} <span className="text-slate-500">{a.email ?? a.phone}</span>
            </span>
            <button className="text-xs text-brand-700" onClick={() => setReset({ userId: a.id, password: '' })}>
              Reset password
            </button>
          </li>
        ))}
        {!company.admins.length && <Badge tone="amber">No administrator</Badge>}
      </ul>
      {done && <Alert tone="success">{done}</Alert>}
      {reset && (
        <form
          className="mb-4 space-y-2"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            resetPw.mutate();
          }}
        >
          <Field label="New password" error={fieldErrors(resetPw.error).password}>
            <Input type="password" value={reset.password} onChange={(e) => setReset({ ...reset, password: e.target.value })} />
          </Field>
          <Button type="submit" disabled={resetPw.isPending}>
            Set password
          </Button>
        </form>
      )}
      <form
        className="space-y-2 border-t border-slate-100 pt-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          add.mutate();
        }}
      >
        <div className="text-sm font-medium">Add administrator</div>
        {add.error && <Alert>{errorMessage(add.error)}</Alert>}
        <Input placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        {errs.name && <p className="text-xs text-red-600">{errs.name[0]}</p>}
        <Input placeholder="Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <Input placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        <Input placeholder="Initial password" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <Button type="submit" variant="secondary" disabled={add.isPending}>
          Add administrator
        </Button>
      </form>
    </Card>
  );
}

function CompanyActivity({ companyId }: { companyId: string }) {
  const q = useQuery({ queryKey: ['platform', 'activity', companyId, 'card'], queryFn: () => api.platform.activity({ companyId, limit: 10 }) });
  const items = q.data?.items ?? [];
  return (
    <Card
      title="Console activity"
      className="lg:col-span-3"
      actions={
        <Link href="/platform/activity" className="text-sm font-semibold text-brand-700 hover:underline">
          Full log
        </Link>
      }
    >
      {items.length ? (
        <ul>
          {items.map((e, i) => (
            <ActivityRow key={e.id} e={e} last={i === items.length - 1} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-500">{q.isLoading ? 'Loading…' : 'No console activity for this company yet.'}</p>
      )}
    </Card>
  );
}
