'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { Alert, Badge, Button, Card, Field, Input, PageHeader, Spinner, Table } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useCan } from '@/lib/session';

export default function CustomersPage() {
  const can = useCan();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const list = useQuery({ queryKey: ['customers', q], queryFn: () => api.customers.list({ q, limit: 100 }) });
  const [form, setForm] = useState({ name: '', phone: '', address: '' });
  const create = useMutation({
    mutationFn: () => api.customers.create({ name: form.name, phone: form.phone || null, address: form.address || null }),
    onSuccess: () => {
      setForm({ name: '', phone: '', address: '' });
      void qc.invalidateQueries({ queryKey: ['customers'] });
    },
  });
  const errs = fieldErrors(create.error);

  return (
    <>
      <PageHeader title="Customers" subtitle="Internal customer records. Customers do not log in; they receive quotations, contracts and statements you send." />
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Card actions={<Input placeholder="Search name, ID or phone" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />}>
          {list.isLoading ? (
            <Spinner />
          ) : (
            <Table head={['ID', 'Name', 'Phone', 'Status']} empty={list.data?.items.length ? undefined : 'No customers yet.'}>
              {list.data?.items.map((c) => (
                <tr key={c.id}>
                  <td className="px-2 py-2 font-mono text-xs">{c.code}</td>
                  <td className="px-2 py-2">
                    <Link className="text-brand-700 hover:underline" href={`/customers/${c.id}`}>
                      {c.name}
                    </Link>
                  </td>
                  <td className="px-2 py-2">{c.phone}</td>
                  <td className="px-2 py-2">
                    <Badge tone={c.status === 'active' ? 'green' : 'slate'}>{c.status}</Badge>
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
        {can('customer.manage') && (
          <Card title="New customer">
            <form
              className="space-y-3"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                create.mutate();
              }}
            >
              <Field label="Name / contact" error={errs.name}>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Mr. ABC" required />
              </Field>
              <Field label="Phone" error={errs.phone}>
                <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </Field>
              <Field label="Correspondence address" error={errs.address}>
                <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              </Field>
              {create.error && !Object.keys(errs).length && <Alert>{errorMessage(create.error)}</Alert>}
              <Button type="submit" disabled={create.isPending}>
                Add customer
              </Button>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
