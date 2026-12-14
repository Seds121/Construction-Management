import { newIdempotencyKey } from '@seds/api-client';
import type { PaymentMethod, TeamPayment } from '@seds/contracts';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert } from 'react-native';
import { FormScreen, Muted, SavedScreen } from '@/components/form';
import { Button, Choice, Field, Label } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { sharePdf } from '@/lib/documents';
import { METHODS, notSaved, today, usePhoto } from '@/lib/photo';

export default function TeamPaymentForm() {
  const [teamId, setTeamId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [workReference, setWorkReference] = useState('');
  const [key, setKey] = useState(newIdempotencyKey);
  const [saved, setSaved] = useState<TeamPayment | null>(null);
  const photo = usePhoto('payment.jpg');
  const jobs = useQuery({ queryKey: ['assignments', 'active'], queryFn: () => api.teams.assignments({ status: 'active' }) });
  // Teams and projects come from active jobs, so the picker shows only real pairs.
  const teams = [...new Map((jobs.data ?? []).map((j) => [j.team.id, j.team])).values()];
  const projects = (jobs.data ?? []).filter((j) => j.team.id === teamId).map((j) => j.project);
  const save = useMutation({
    mutationFn: async () => api.teams.pay({ teamId, projectId, date, amount: amount.trim(), method, reference: reference || null, workReference: workReference || null, attachmentId: await photo.upload() }, key),
    onSuccess: setSaved,
    onError: (e) => notSaved(errorMessage(e)),
  });
  if (saved) {
    return (
      <SavedScreen
        title={`Voucher ${saved.number}`}
        lines={[`${formatPKR(saved.amount)} to ${saved.team.name} for ${saved.project.name}`, ...(Number(saved.advance) > 0 ? [`${formatPKR(saved.advance)} held as an advance`] : [])]}
        onAnother={() => (setSaved(null), setAmount(''), setReference(''), setWorkReference(''), photo.clear(), setKey(newIdempotencyKey()))}
      >
        <Button title="Share voucher PDF" onPress={() => sharePdf(api.teams.paymentDocumentPath(saved.id), saved.number).catch((e) => Alert.alert('Could not share', errorMessage(e)))} />
      </SavedScreen>
    );
  }
  return (
    <FormScreen title="Team payment" hint="Settles unpaid work first; anything more is kept as an advance.">
      <Label>Team</Label>
      <Choice options={teams.map((t) => ({ value: t.id, label: t.name }))} value={teamId} onChange={(v) => (setTeamId(v), setProjectId(''))} />
      {!!teamId && (
        <>
          <Label>Project</Label>
          <Choice options={[...new Map(projects.map((p) => [p.id, p])).values()].map((p) => ({ value: p.id, label: p.name }))} value={projectId} onChange={setProjectId} />
        </>
      )}
      {!jobs.isLoading && !teams.length && <Muted>No team is assigned to a project yet.</Muted>}
      <Field label="Amount (PKR)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
      <Field label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} />
      <Label>Method</Label>
      <Choice options={METHODS} value={method} onChange={setMethod} />
      <Field label="Reference (optional)" value={reference} onChangeText={setReference} placeholder="Cheque or transfer no." />
      <Field label="Work reference" value={workReference} onChangeText={setWorkReference} placeholder="e.g. Ground-floor slab" />
      <Button variant="secondary" title={photo.photo ? 'Retake photo' : 'Photograph receipt (optional)'} onPress={photo.take} />
      <Button title={save.isPending ? 'Saving…' : 'Save payment'} disabled={save.isPending || !teamId || !projectId || !amount} onPress={() => save.mutate()} />
    </FormScreen>
  );
}
