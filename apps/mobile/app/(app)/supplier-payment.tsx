import { newIdempotencyKey } from '@seds/api-client';
import type { PaymentMethod, SupplierPayment } from '@seds/contracts';
import { Decimal, formatPKR } from '@seds/domain';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert } from 'react-native';
import { FormScreen, Muted, SavedScreen } from '@/components/form';
import { Button, Choice, Field, Label } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { sharePdf } from '@/lib/documents';
import { METHODS, notSaved, today, usePhoto } from '@/lib/photo';

/** Supplier payment, applied to the oldest open invoices first; any remainder is a supplier advance. */
export default function SupplierPaymentForm() {
  const [supplierId, setSupplierId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [key, setKey] = useState(newIdempotencyKey);
  const [saved, setSaved] = useState<SupplierPayment | null>(null);
  const photo = usePhoto('payment.jpg');
  const suppliers = useQuery({ queryKey: ['suppliers', 'picker'], queryFn: () => api.suppliers.list({ limit: 100 }) });
  const open = useQuery({ queryKey: ['purchases', 'open', supplierId], queryFn: () => api.purchases.list({ supplierId, outstanding: true, limit: 100 }), enabled: !!supplierId });
  const invoices = [...(open.data?.items ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  const owed = invoices.reduce((s, i) => s.plus(i.outstanding), new Decimal(0));
  function allocations() {
    let left = /^\d+(\.\d+)?$/.test(amount.trim()) ? new Decimal(amount.trim()) : new Decimal(0);
    const out: { invoiceId: string; amount: string }[] = [];
    for (const i of invoices) {
      if (left.lte(0)) break;
      const take = Decimal.min(left, i.outstanding);
      out.push({ invoiceId: i.id, amount: take.toFixed(2) });
      left = left.minus(take);
    }
    return out;
  }
  const save = useMutation({
    mutationFn: async () => api.supplierPayments.create({ supplierId, date, amount: amount.trim(), method, reference: reference || null, attachmentId: await photo.upload(), allocations: allocations() }, key),
    onSuccess: setSaved,
    onError: (e) => notSaved(errorMessage(e)),
  });
  if (saved) {
    return (
      <SavedScreen
        title={`Voucher ${saved.number}`}
        lines={[`${formatPKR(saved.amount)} to ${saved.supplier.name}`, `Applied to ${saved.allocations.length} invoice(s)`, ...(Number(saved.unallocated) > 0 ? [`${formatPKR(saved.unallocated)} held as an advance`] : [])]}
        onAnother={() => (setSaved(null), setAmount(''), setReference(''), photo.clear(), setKey(newIdempotencyKey()))}
      >
        <Button title="Share voucher PDF" onPress={() => sharePdf(api.supplierPayments.documentPath(saved.id), saved.number).catch((e) => Alert.alert('Could not share', errorMessage(e)))} />
      </SavedScreen>
    );
  }
  return (
    <FormScreen title="Supplier payment" hint="Applied to the oldest open invoices first. No new material cost is recorded.">
      <Label>Supplier</Label>
      <Choice options={(suppliers.data?.items ?? []).map((s) => ({ value: s.id, label: s.name }))} value={supplierId} onChange={setSupplierId} />
      {!!supplierId && <Muted>{invoices.length ? `${invoices.length} open invoice(s), ${formatPKR(owed)} owed` : 'No open invoices: the payment will be held as an advance.'}</Muted>}
      <Field label="Amount (PKR)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
      <Field label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} />
      <Label>Method</Label>
      <Choice options={METHODS} value={method} onChange={setMethod} />
      <Field label="Reference (optional)" value={reference} onChangeText={setReference} placeholder="Cheque or transfer no." />
      <Button variant="secondary" title={photo.photo ? 'Retake photo' : 'Photograph receipt (optional)'} onPress={photo.take} />
      <Button title={save.isPending ? 'Saving…' : 'Save payment'} disabled={save.isPending || !supplierId || !amount} onPress={() => save.mutate()} />
    </FormScreen>
  );
}
