'use client';
import { formatPKR } from '@seds/domain';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Details, ReverseCard } from '@/components/ops/common';
import { METHOD_LABELS, STATUS_TONE } from '@/components/sales/lines';
import { Alert, Badge, Card, PageHeader, Spinner } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useCan } from '@/lib/session';

export default function SalaryPaymentPage() {
  const { id } = useParams<{ id: string }>();
  const can = useCan();
  const qc = useQueryClient();
  const r = useQuery({ queryKey: ['salary-payment', id], queryFn: () => api.salaries.payment(id) });
  if (r.isLoading) return <Spinner />;
  if (!r.data) return <Alert>{errorMessage(r.error)}</Alert>;
  const p = r.data;
  return (
    <>
      <PageHeader
        title={`Salary payment ${p.number}`}
        subtitle={`${p.employee.name} · ${p.month.slice(0, 7)}`}
        actions={
          <a className="rounded-md border border-slate-300 bg-surface px-3.5 py-2 text-sm font-medium" href={api.url(api.salaries.paymentDocumentPath(p.id))} target="_blank" rel="noreferrer">
            Voucher PDF
          </a>
        }
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Payment">
          <Details
            rows={[
              ['Amount', <strong key="a">{formatPKR(p.amount)}</strong>],
              ['Employee', <Link key="e" className="text-brand-700 hover:underline" href={`/employees/${p.employee.id}`}>{p.employee.name} ({p.employee.code})</Link>],
              ['Salary for', p.month.slice(0, 7)],
              ['Date', p.date],
              ['Method', `${METHOD_LABELS[p.method]}${p.reference ? ` · ${p.reference}` : ''}`],
              ['Paid from', p.moneyAccount.name],
              ['Entered by', p.enteredBy.name],
              ['Status', <Badge key="s" tone={STATUS_TONE[p.status]}>{p.status}</Badge>],
            ]}
          />
        </Card>
        {can('entry.reverse') && p.status === 'posted' && (
          <ReverseCard what="payment" run={(reason, key) => api.salaries.reversePayment(id, { reason }, key)} onDone={(next) => qc.setQueryData(['salary-payment', id], next)} />
        )}
      </div>
    </>
  );
}
