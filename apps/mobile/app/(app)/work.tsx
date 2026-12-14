import { newIdempotencyKey } from '@seds/api-client';
import { UNIT_LABELS, type Measurement } from '@seds/contracts';
import { Decimal, formatPKR, money } from '@seds/domain';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { FormScreen, Muted, SavedScreen } from '@/components/form';
import { Button, Choice, Field, Label } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { notSaved, today } from '@/lib/photo';

/** Team work completed: quantity × the job's agreed rate, or a fixed job's value. */
export default function WorkForm() {
  const [assignmentId, setAssignmentId] = useState('');
  const [qty, setQty] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [description, setDescription] = useState('');
  const [key, setKey] = useState(newIdempotencyKey);
  const [saved, setSaved] = useState<Measurement | null>(null);
  const jobs = useQuery({ queryKey: ['assignments', 'active'], queryFn: () => api.teams.assignments({ status: 'active' }) });
  const job = jobs.data?.find((j) => j.id === assignmentId);
  const fixed = job?.unit === 'fixed';
  const value = job?.rate && /^\d+(\.\d+)?$/.test(qty) ? money(new Decimal(qty).times(job.rate)) : null;
  const save = useMutation({
    mutationFn: () => api.teams.addWork({ assignmentId, date, qty: fixed ? null : qty.trim(), amount: fixed ? amount.trim() : null, description: description || null }, key),
    onSuccess: setSaved,
    onError: (e) => notSaved(errorMessage(e)),
  });
  if (saved) {
    return (
      <SavedScreen
        title="Work recorded"
        lines={[`${saved.team.name} · ${saved.project.name}`, `${formatPKR(saved.amount)} of work`, ...(Number(saved.advanceApplied) > 0 ? [`${formatPKR(saved.advanceApplied)} covered by the advance`] : [])]}
        onAnother={() => (setSaved(null), setQty(''), setAmount(''), setDescription(''), setKey(newIdempotencyKey()))}
      />
    );
  }
  return (
    <FormScreen title="Team work completed" hint="Any advance already paid to the team on this project is applied automatically.">
      <Label>Team and project</Label>
      <Choice options={(jobs.data ?? []).map((j) => ({ value: j.id, label: `${j.team.name} · ${j.project.name}` }))} value={assignmentId} onChange={setAssignmentId} />
      {job && <Muted>{job.rate ? `Agreed rate ${formatPKR(job.rate)} per ${UNIT_LABELS[job.unit]}` : 'Fixed job: enter its value'}</Muted>}
      {fixed ? (
        <Field label="Value of the job (PKR)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
      ) : (
        <Field label={`Completed quantity${job ? ` (${UNIT_LABELS[job.unit]})` : ''}`} keyboardType="decimal-pad" value={qty} onChangeText={setQty} />
      )}
      {value && <Muted>Work value {formatPKR(value)}</Muted>}
      <Field label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} />
      <Field label="Description (optional)" value={description} onChangeText={setDescription} placeholder="e.g. Ground-floor slab steel" />
      <Button title={save.isPending ? 'Saving…' : 'Save work'} disabled={save.isPending || !assignmentId || (fixed ? !amount : !qty)} onPress={() => save.mutate()} />
    </FormScreen>
  );
}
