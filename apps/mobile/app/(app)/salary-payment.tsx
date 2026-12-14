import { newIdempotencyKey } from '@seds/api-client';
import type { PaymentMethod, SalaryPayment } from '@seds/contracts';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert } from 'react-native';
import { FormScreen, Muted, SavedScreen } from '@/components/form';
import { Button, Choice, Field, Label } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { sharePdf } from '@/lib/documents';
import { METHODS, notSaved, today } from '@/lib/photo';

const thisMonth = () => `${today().slice(0, 7)}-01`;

/** Salary payment (10B): pays one month's salary record, in part or in full. */
export default function SalaryPaymentForm() {
  const [month, setMonth] = useState(thisMonth());
  const [obligationId, setObligationId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [key, setKey] = useState(newIdempotencyKey);
  const [saved, setSaved] = useState<SalaryPayment | null>(null);
  const valid = /^\d{4}-\d{2}-01$/.test(month);
  const records = useQuery({ queryKey: ['salaries', month], queryFn: () => api.salaries.month(month), enabled: valid });
  const open = (records.data?.records ?? []).filter((r) => r.status === 'posted' && r.due !== '0.00');
  const chosen = open.find((r) => r.id === obligationId);
  const save = useMutation({
    mutationFn: () => api.salaries.pay({ obligationId, amount: amount.trim(), date, method }, key),
    onSuccess: setSaved,
    onError: (e) => notSaved(errorMessage(e)),
  });
  if (saved) {
    return (
      <SavedScreen
        title={`Voucher ${saved.number}`}
        lines={[`${formatPKR(saved.amount)} to ${saved.employee.name}`, `Salary for ${saved.month.slice(0, 7)}`]}
        onAnother={() => (setSaved(null), setObligationId(''), setAmount(''), setKey(newIdempotencyKey()), void records.refetch())}
      >
        <Button title="Share voucher PDF" onPress={() => sharePdf(api.salaries.paymentDocumentPath(saved.id), saved.number).catch((e) => Alert.alert('Could not share', errorMessage(e)))} />
      </SavedScreen>
    );
  }
  return (
    <FormScreen title="Salary payment" hint="Pays a month's salary record. Paid salary is not a second expense.">
      <Field label="Month (YYYY-MM-01)" value={month} onChangeText={(v) => (setMonth(v), setObligationId(''))} />
      <Label>Employee</Label>
      <Choice
        options={open.map((r) => ({ value: r.id, label: `${r.employee.name} · due ${formatPKR(r.due)}` }))}
        value={obligationId}
        onChange={(v) => (setObligationId(v), setAmount(open.find((r) => r.id === v)?.due ?? ''))}
      />
      {valid && !records.isLoading && !open.length && <Muted>No unpaid salary for this month. Generate the month's records on the web first.</Muted>}
      {chosen && <Muted>{`Salary ${formatPKR(chosen.amount)} · paid ${formatPKR(chosen.paid)}`}</Muted>}
      <Field label="Amount (PKR)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
      <Field label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} />
      <Label>Method</Label>
      <Choice options={METHODS} value={method} onChange={setMethod} />
      <Button title={save.isPending ? 'Saving…' : 'Save payment'} disabled={save.isPending || !obligationId || !amount} onPress={() => save.mutate()} />
    </FormScreen>
  );
}
