'use client';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { LinkButton } from '@/components/ops/common';
import { Alert, Button, Card, Field, Input, PageHeader, Select, Spinner, Table } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useCan } from '@/lib/session';

const KIND: Record<string, string> = { material: 'Material', transport: 'Transport', other: 'Other' };

export default function SuppliersPage() {
  const can = useCan();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const list = useQuery({ queryKey: ['suppliers', q], queryFn: () => api.suppliers.list({ q, limit: 100 }) });
  const empty = { name: '', kind: 'material' as 'material' | 'transport' | 'other', phone: '', address: '', bankDetails: '' };
  const [f, setF] = useState(empty);
  const [open, setOpen] = useState(false);
  const create = useMutation({
    mutationFn: () => api.suppliers.create({ name: f.name, kind: f.kind, phone: f.phone || null, address: f.address || null, bankDetails: f.bankDetails || null }),
    onSuccess: () => (qc.invalidateQueries({ queryKey: ['suppliers'] }), setF(empty), setOpen(false)),
  });
  const errs = fieldErrors(create.error);
  const showBalance = list.data?.items.some((s) => s.balance);
  return (
    <>
      <PageHeader
        title="Suppliers"
        actions={
          <div className="flex gap-2">
            {can('supplier_payment.create') && <LinkButton href="/supplier-payments/new" secondary>Pay a supplier</LinkButton>}
            {can('purchase.create') && <LinkButton href="/purchases/new">Record purchase</LinkButton>}
            {(can('supplier.manage') || can('purchase.create')) && <Button variant="secondary" onClick={() => setOpen(!open)}>New supplier</Button>}
          </div>
        }
      />
      {open && (
        <Card title="New supplier" className="mb-6">
          <form
            className="grid gap-4 sm:grid-cols-3"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              create.mutate();
            }}
          >
            <Field label="Name" error={errs.name}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></Field>
            <Field label="Type">
              <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as typeof f.kind })}>
                <option value="material">Material supplier</option>
                <option value="transport">Transport provider</option>
                <option value="other">Other</option>
              </Select>
            </Field>
            <Field label="Phone" error={errs.phone}><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
            <Field label="Address (optional)"><Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
            <Field label="Bank details (optional)"><Input value={f.bankDetails} onChange={(e) => setF({ ...f, bankDetails: e.target.value })} /></Field>
            <div className="sm:col-span-3">
              {create.error && <Alert>{errorMessage(create.error)}</Alert>}
              <Button type="submit" className="mt-2" disabled={create.isPending}>Save supplier</Button>
            </div>
          </form>
        </Card>
      )}
      <Card actions={<Input placeholder="Name, ID or phone" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />}>
        {list.isLoading ? (
          <Spinner />
        ) : (
          <Table head={['ID', 'Supplier', 'Type', 'Phone', ...(showBalance ? ['Purchases', 'Paid', 'Outstanding'] : [])]} empty={list.data?.items.length ? undefined : 'No suppliers yet.'}>
            {list.data?.items.map((s) => (
              <tr key={s.id}>
                <td className="px-2 py-2 text-slate-500">{s.code}</td>
                <td className="px-2 py-2"><Link className="text-brand-700 hover:underline" href={`/suppliers/${s.id}`}>{s.name}</Link></td>
                <td className="px-2 py-2">{KIND[s.kind]}</td>
                <td className="px-2 py-2">{s.phone}</td>
                {showBalance && s.balance && (
                  <>
                    <td className="px-2 py-2">{formatPKR(s.balance.purchases)}</td>
                    <td className="px-2 py-2">{formatPKR(s.balance.paid)}</td>
                    <td className={`px-2 py-2 font-medium ${Number(s.balance.balance) > 0 ? 'text-red-700' : ''}`}>{formatPKR(s.balance.balance)}</td>
                  </>
                )}
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
