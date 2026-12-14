import { newIdempotencyKey } from '@seds/api-client';
import type { Expense, ExpenseAllocation, PaymentMethod } from '@seds/contracts';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert } from 'react-native';
import { FormScreen, SavedScreen } from '@/components/form';
import { Button, Choice, Field, Label } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { sharePdf } from '@/lib/documents';
import { METHODS, notSaved, today, usePhoto } from '@/lib/photo';

const ALLOCATIONS: { value: ExpenseAllocation; label: string }[] = [
  { value: 'company', label: 'Company overhead' },
  { value: 'project', label: 'Project expense' },
];

/** Company expense (10A): recorded once, as overhead or against one project. */
export default function ExpenseForm() {
  const [categoryId, setCategoryId] = useState('');
  const [allocation, setAllocation] = useState<ExpenseAllocation>('company');
  const [projectId, setProjectId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [description, setDescription] = useState('');
  const [key, setKey] = useState(newIdempotencyKey);
  const [saved, setSaved] = useState<Expense | null>(null);
  const photo = usePhoto('receipt.jpg');
  const cats = useQuery({ queryKey: ['expense-categories'], queryFn: () => api.expenses.categories() });
  const projects = useQuery({ queryKey: ['projects', 'options'], queryFn: () => api.projects.options({}), enabled: allocation === 'project' });
  const save = useMutation({
    mutationFn: async () =>
      api.expenses.create(
        { categoryId, allocation, projectId: allocation === 'project' ? projectId : null, date, amount: amount.trim(), method, description, attachmentId: await photo.upload() },
        key,
      ),
    onSuccess: setSaved,
    onError: (e) => notSaved(errorMessage(e)),
  });
  if (saved) {
    return (
      <SavedScreen
        title={`Voucher ${saved.number}`}
        lines={[`${formatPKR(saved.amount)} · ${saved.category.name}`, saved.project ? `Project: ${saved.project.name}` : 'Company overhead']}
        onAnother={() => (setSaved(null), setAmount(''), setDescription(''), photo.clear(), setKey(newIdempotencyKey()))}
      >
        <Button title="Share voucher PDF" onPress={() => sharePdf(api.expenses.documentPath(saved.id), saved.number).catch((e) => Alert.alert('Could not share', errorMessage(e)))} />
      </SavedScreen>
    );
  }
  return (
    <FormScreen title="Company expense" hint="Record it once. If the cost is for one project, record it against that project instead of overhead.">
      <Label>Category</Label>
      <Choice options={(cats.data ?? []).filter((c) => c.status === 'active').map((c) => ({ value: c.id, label: c.name }))} value={categoryId} onChange={setCategoryId} />
      <Field label="Amount (PKR)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
      <Field label="Description" value={description} onChangeText={setDescription} placeholder="e.g. Daily fuel expense" />
      <Field label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} />
      <Label>Method</Label>
      <Choice options={METHODS} value={method} onChange={setMethod} />
      <Label>Allocation</Label>
      <Choice options={ALLOCATIONS} value={allocation} onChange={setAllocation} />
      {allocation === 'project' && (
        <>
          <Label>Project</Label>
          <Choice options={(projects.data ?? []).map((p) => ({ value: p.id, label: p.name }))} value={projectId} onChange={setProjectId} />
        </>
      )}
      <Button variant="secondary" title={photo.photo ? 'Retake photo' : 'Photograph receipt (optional)'} onPress={photo.take} />
      <Button
        title={save.isPending ? 'Saving…' : 'Save expense'}
        disabled={save.isPending || !categoryId || !amount || !description || (allocation === 'project' && !projectId)}
        onPress={() => save.mutate()}
      />
    </FormScreen>
  );
}
