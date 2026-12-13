'use client';
import { newIdempotencyKey } from '@seds/api-client';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Alert, Button, Card, Field, Input, PageHeader, Spinner } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useCan } from '@/lib/session';

export default function AccountsPage() {
  const qc = useQueryClient();
  const can = useCan();
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: api.finance.accounts });
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  // One key per form opening: a double click or retry posts once.
  const [idemKey, setIdemKey] = useState(newIdempotencyKey);

  const opening = useMutation({
    mutationFn: (accountId: string) => api.finance.setOpeningBalance(accountId, { amount, date }, idemKey),
    onSuccess: () => {
      setAmount('');
      setIdemKey(newIdempotencyKey());
      void qc.invalidateQueries({ queryKey: ['accounts'] });
    },
  });
  const reverse = useMutation({
    mutationFn: (entryId: string) => api.finance.reverse(entryId, { reason: 'Opening balance corrected' }, newIdempotencyKey()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['accounts'] }),
  });

  if (accounts.isLoading) return <Spinner />;

  return (
    <>
      <PageHeader title="Company account" subtitle="Balance = opening balance + money received − money paid." />
      {accounts.error && <Alert>{errorMessage(accounts.error)}</Alert>}
      <div className="grid gap-6 lg:grid-cols-2">
        {accounts.data?.map((a) => (
          <Card key={a.id} title={a.name}>
            <div className="text-3xl font-semibold">{formatPKR(a.balance)}</div>
            <p className="mt-1 text-sm text-slate-600">
              Opening balance {formatPKR(a.openingBalance)}
              {a.openingDate ? ` on ${a.openingDate}` : ' (not set)'}
            </p>
            {can('account.manage') && !a.openingDate && (
              <form
                className="mt-4 grid gap-3 sm:grid-cols-3"
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  opening.mutate(a.id);
                }}
              >
                <Field label="Opening balance (PKR)" error={fieldErrors(opening.error).amount}>
                  <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="1000000" required />
                </Field>
                <Field label="As of" error={fieldErrors(opening.error).date}>
                  <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
                </Field>
                <div className="flex items-end">
                  <Button type="submit" disabled={opening.isPending}>
                    Set opening balance
                  </Button>
                </div>
                {opening.error && !Object.keys(fieldErrors(opening.error)).length && (
                  <div className="sm:col-span-3">
                    <Alert>{errorMessage(opening.error)}</Alert>
                  </div>
                )}
              </form>
            )}
            {can('entry.reverse') && a.openingEntryId && (
              // Corrections are reversals: the original entry stays in history.
              <Button variant="secondary" className="mt-4" disabled={reverse.isPending} onClick={() => reverse.mutate(a.openingEntryId!)}>
                Reverse opening balance
              </Button>
            )}
            {reverse.error && <Alert>{errorMessage(reverse.error)}</Alert>}
          </Card>
        ))}
      </div>
    </>
  );
}
