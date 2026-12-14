'use client';
import { newIdempotencyKey } from '@seds/api-client';
import type { PaymentMethod, SalaryRecord } from '@seds/contracts';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { LinkButton, MethodSelect, today } from '@/components/ops/common';
import { Alert, Badge, Button, Card, Input, PageHeader, Spinner, Stat, Table } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useCan } from '@/lib/session';

const TONE = { paid: 'green', partial: 'amber', unpaid: 'red' } as const;

function PayRow({ r, month }: { r: SalaryRecord; month: string }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ amount: r.due, date: today(), method: 'cash' as PaymentMethod });
  const [key, setKey] = useState(newIdempotencyKey);
  const pay = useMutation({
    mutationFn: () => api.salaries.pay({ obligationId: r.id, amount: f.amount, date: f.date, method: f.method }, key),
    onSuccess: () => {
      setKey(newIdempotencyKey());
      void qc.invalidateQueries({ queryKey: ['salaries', month] });
    },
  });
  return (
    <form
      className="grid min-w-[30rem] grid-cols-[7rem_9.5rem_8rem_auto] items-center gap-2"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        pay.mutate();
      }}
    >
      <Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} aria-label="Amount" />
      <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} aria-label="Date" />
      <MethodSelect value={f.method} onChange={(m) => setF({ ...f, method: m })} />
      <Button type="submit" disabled={pay.isPending}>Pay</Button>
      {pay.error && <span className="col-span-4 text-xs text-red-700">{errorMessage(pay.error)}</span>}
    </form>
  );
}

export default function SalariesPage() {
  const can = useCan();
  const qc = useQueryClient();
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const m = `${month}-01`;
  const data = useQuery({ queryKey: ['salaries', m], queryFn: () => api.salaries.month(m) });
  const [genKey, setGenKey] = useState(newIdempotencyKey);
  const gen = useMutation({
    mutationFn: () => api.salaries.generate({ month: m }, genKey),
    onSuccess: (next) => {
      setGenKey(newIdempotencyKey());
      qc.setQueryData(['salaries', m], next);
    },
  });
  const s = data.data;
  return (
    <>
      <PageHeader
        title="Monthly salaries"
        subtitle="One salary record per employee per month. Payments settle the record, partly or in full, and are never a second expense."
        actions={
          <div className="flex gap-2">
            <LinkButton href="/employees" secondary>Employees</LinkButton>
            <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-40" />
          </div>
        }
      />
      {s && (
        <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Salary obligations" value={formatPKR(s.totals.amount)} />
          <Stat label="Paid" value={formatPKR(s.totals.paid)} tone="green" />
          <Stat label="Due" value={formatPKR(s.totals.due)} tone={s.totals.due === '0.00' ? undefined : 'red'} />
          <Stat label="Employees" value={s.records.filter((r) => r.status === 'posted').length} />
        </div>
      )}
      {s && s.pendingEmployees.length > 0 && can('salary.manage') && (
        <div className="mb-6">
          <Alert tone="info">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>
                {s.pendingEmployees.length} active employee{s.pendingEmployees.length === 1 ? ' has' : 's have'} no salary record for this month: {s.pendingEmployees.map((e) => e.name).join(', ')}.
              </span>
              <Button onClick={() => gen.mutate()} disabled={gen.isPending}>Generate salary records</Button>
            </div>
          </Alert>
          {gen.error && <Alert>{errorMessage(gen.error)}</Alert>}
        </div>
      )}
      <Card title={`Salary records · ${month}`}>
        {data.isLoading ? (
          <Spinner />
        ) : (
          <Table head={['Employee', 'Designation', 'Salary', 'Paid', 'Due', 'Status', can('salary.manage') ? 'Pay' : '']} empty={s?.records.length ? undefined : 'No salary records for this month yet.'}>
            {s?.records.map((r) => (
              <tr key={r.id} className={r.status === 'reversed' ? 'opacity-50' : undefined}>
                <td className="px-2 py-2"><Link className="text-brand-700 hover:underline" href={`/employees/${r.employee.id}`}>{r.employee.name}</Link></td>
                <td className="px-2 py-2">{r.employee.designation}</td>
                <td className="whitespace-nowrap px-2 py-2">{formatPKR(r.amount)}</td>
                <td className="whitespace-nowrap px-2 py-2">{formatPKR(r.paid)}</td>
                <td className="whitespace-nowrap px-2 py-2">{formatPKR(r.due)}</td>
                <td className="px-2 py-2">{r.status === 'reversed' ? <Badge tone="red">reversed</Badge> : <Badge tone={TONE[r.salaryStatus]}>{r.salaryStatus}</Badge>}</td>
                <td className="px-2 py-2">{can('salary.manage') && r.status === 'posted' && r.due !== '0.00' && <PayRow r={r} month={m} />}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
