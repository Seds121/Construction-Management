'use client';
import { MODULE_KEYS, type ModuleKey } from '@seds/permissions';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { ModulePicker } from '@/components/module-picker';
import { Alert, Button, Card, Field, Input, PageHeader } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';

export default function NewCompanyPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const [f, setF] = useState({ name: '', address: '', phone: '', email: '', licenceStart: '', licenceEnd: '' });
  const [admin, setAdmin] = useState({ name: '', email: '', phone: '', password: '' });
  const [modules, setModules] = useState<ModuleKey[]>([...MODULE_KEYS]);

  const create = useMutation({
    mutationFn: () =>
      api.platform.createCompany({
        name: f.name,
        address: f.address || undefined,
        phones: f.phone ? [f.phone] : [],
        email: f.email || undefined,
        licenceStart: f.licenceStart || null,
        licenceEnd: f.licenceEnd || null,
        modules,
        admin: { name: admin.name, email: admin.email || undefined, phone: admin.phone || undefined, password: admin.password },
      }),
    onSuccess: (c) => {
      void qc.invalidateQueries({ queryKey: ['platform'] });
      router.push(`/platform/companies/${c.id}`);
    },
  });
  const errs = fieldErrors(create.error);

  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate();
  }

  return (
    <form onSubmit={submit}>
      <PageHeader title="New company" subtitle="The company ID is generated automatically. Upload the logo after creating." />
      {create.error && (
        <div className="mb-4">
          <Alert>{errorMessage(create.error)}</Alert>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Business details">
          <div className="space-y-3">
            <Field label="Company name" error={errs.name}>
              <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
            </Field>
            <Field label="Address" error={errs.address}>
              <Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
            </Field>
            <Field label="Phone" error={errs['phones.0']}>
              <Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
            </Field>
            <Field label="Email" error={errs.email}>
              <Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Licence start" error={errs.licenceStart}>
                <Input type="date" value={f.licenceStart} onChange={(e) => setF({ ...f, licenceStart: e.target.value })} />
              </Field>
              <Field label="Licence end" error={errs.licenceEnd}>
                <Input type="date" value={f.licenceEnd} onChange={(e) => setF({ ...f, licenceEnd: e.target.value })} />
              </Field>
            </div>
          </div>
        </Card>
        <Card title="First company administrator">
          <div className="space-y-3">
            <Field label="Name" error={errs['admin.name']}>
              <Input value={admin.name} onChange={(e) => setAdmin({ ...admin, name: e.target.value })} required />
            </Field>
            <Field label="Email" error={errs['admin.email']}>
              <Input type="email" value={admin.email} onChange={(e) => setAdmin({ ...admin, email: e.target.value })} />
            </Field>
            <Field label="Phone" hint="Email or phone is used to sign in" error={errs['admin.phone']}>
              <Input value={admin.phone} onChange={(e) => setAdmin({ ...admin, phone: e.target.value })} />
            </Field>
            <Field label="Initial password" hint="At least 10 characters" error={errs['admin.password']}>
              <Input type="password" value={admin.password} onChange={(e) => setAdmin({ ...admin, password: e.target.value })} required />
            </Field>
          </div>
        </Card>
        <Card title="Enabled modules" className="lg:col-span-2">
          <ModulePicker value={modules} onChange={setModules} />
        </Card>
      </div>
      <div className="mt-6">
        <Button type="submit" disabled={create.isPending}>
          Create and activate company
        </Button>
      </div>
    </form>
  );
}
