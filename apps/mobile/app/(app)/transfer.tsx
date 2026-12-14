import { newIdempotencyKey } from '@seds/api-client';
import { UNIT_LABELS, type Transfer } from '@seds/contracts';
import { Decimal, formatPKR, money } from '@seds/domain';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { FormScreen, Muted, SavedScreen } from '@/components/form';
import { Button, Choice, Field, Label } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { notSaved, today } from '@/lib/photo';

const qtyText = (v: string) => v.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');

/** Leftover material moved to another site at its original recorded cost. */
export default function TransferForm() {
  const [fromProjectId, setFrom] = useState('');
  const [toProjectId, setTo] = useState('');
  const [purchaseLineId, setLine] = useState('');
  const [qty, setQty] = useState('');
  const [date, setDate] = useState(today());
  const [remarks, setRemarks] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [key, setKey] = useState(newIdempotencyKey);
  const [saved, setSaved] = useState<Transfer | null>(null);
  const projects = useQuery({ queryKey: ['projects', 'options', 'transfer'], queryFn: () => api.projects.options({ permission: 'transfer.create' }) });
  const sources = useQuery({ queryKey: ['transfer-sources', fromProjectId], queryFn: () => api.transfers.sources(fromProjectId), enabled: !!fromProjectId });
  const src = sources.data?.find((s) => s.purchaseLineId === purchaseLineId);
  const value = src && /^\d+(\.\d+)?$/.test(qty) ? money(new Decimal(qty).times(src.unitRate)) : null;
  const save = useMutation({
    mutationFn: () => api.transfers.create({ fromProjectId, toProjectId, purchaseLineId, qty: qty.trim(), date, remarks: remarks || null }, key),
    onSuccess: setSaved,
    onError: (e) => notSaved(errorMessage(e)),
  });
  if (saved) {
    return (
      <SavedScreen
        title={`Transfer ${saved.number}`}
        lines={[`${qtyText(saved.qty)} ${UNIT_LABELS[saved.unit]} ${saved.material.name}`, `${saved.fromProject.name} → ${saved.toProject.name}`, `Value ${formatPKR(saved.value)}`]}
        onAnother={() => (setSaved(null), setQty(''), setLine(''), setRemarks(''), setConfirmed(false), setKey(newIdempotencyKey()))}
      />
    );
  }
  return (
    <FormScreen title="Material transfer" hint="No purchase, payment or expense is created. Only the recorded cost moves between projects.">
      <Label>From project</Label>
      <Choice options={(projects.data ?? []).map((p) => ({ value: p.id, label: p.name }))} value={fromProjectId} onChange={(v) => (setFrom(v), setLine(''))} />
      <Label>To project</Label>
      <Choice options={(projects.data ?? []).filter((p) => p.id !== fromProjectId).map((p) => ({ value: p.id, label: p.name }))} value={toProjectId} onChange={setTo} />
      {!!fromProjectId && (
        <>
          <Label>Material (original purchase)</Label>
          <Choice options={(sources.data ?? []).map((s) => ({ value: s.purchaseLineId, label: `${s.material.name} · ${s.purchaseNumber}` }))} value={purchaseLineId} onChange={setLine} />
          {sources.data?.length === 0 && <Muted>No purchased material is recorded on this project.</Muted>}
        </>
      )}
      {src && <Muted>Recorded quantity available: {qtyText(src.recordedAvailable)} {UNIT_LABELS[src.unit]} at {formatPKR(src.unitRate)}. This is not physical stock.</Muted>}
      <Field label="Quantity" keyboardType="decimal-pad" value={qty} onChangeText={setQty} />
      {value && <Muted>Transferred value {formatPKR(value)}</Muted>}
      <Field label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} />
      <Field label="Remarks (optional)" value={remarks} onChangeText={setRemarks} />
      <Button variant={confirmed ? 'primary' : 'secondary'} title={confirmed ? '✓ Material is physically at the sending site' : 'Confirm the material is physically there'} onPress={() => setConfirmed(!confirmed)} />
      <Button title={save.isPending ? 'Saving…' : 'Save transfer'} disabled={save.isPending || !confirmed || !purchaseLineId || !toProjectId || !qty} onPress={() => save.mutate()} />
    </FormScreen>
  );
}
