import { newIdempotencyKey } from '@seds/api-client';
import { UNIT_LABELS, type PaymentMethod, type Purchase, type Unit } from '@seds/contracts';
import { Decimal, formatPKR, money, sumMoney } from '@seds/domain';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { FormScreen, Muted, SavedScreen } from '@/components/form';
import { Button, Choice, Field, Label } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { METHODS, notSaved, today, usePhoto } from '@/lib/photo';

type Line = { materialId: string; unit: Unit; qty: string; unitRate: string };
const num = (s: string) => /^\d+(\.\d+)?$/.test(s.trim());
const blank = (): Line => ({ materialId: '', unit: 'bag', qty: '', unitRate: '' });

/** Material purchase delivered to a site, with one or more materials and optional payment now. */
export default function PurchaseForm() {
  const [supplierId, setSupplierId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [delivery, setDelivery] = useState('');
  const [paidNow, setPaidNow] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [date, setDate] = useState(today());
  const [key, setKey] = useState(newIdempotencyKey);
  const [saved, setSaved] = useState<Purchase | null>(null);
  const photo = usePhoto('bill.jpg');
  const suppliers = useQuery({ queryKey: ['suppliers', 'picker'], queryFn: () => api.suppliers.list({ limit: 100 }) });
  const projects = useQuery({ queryKey: ['projects', 'options', 'purchase'], queryFn: () => api.projects.options({ permission: 'purchase.create' }) });
  const materials = useQuery({ queryKey: ['materials'], queryFn: api.suppliers.materials });
  const value = (l: Line) => (num(l.qty) && num(l.unitRate) ? money(new Decimal(l.qty).times(l.unitRate)) : new Decimal(0));
  const total = sumMoney(lines.map(value)).plus(num(delivery) ? delivery : 0);
  const set = (i: number, p: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const save = useMutation({
    mutationFn: async () =>
      api.purchases.create(
        {
          supplierId,
          projectId,
          date,
          invoiceRef: invoiceRef || null,
          lines: lines.filter((l) => l.materialId).map((l) => ({ ...l, qty: l.qty.trim(), unitRate: l.unitRate.trim() })),
          deliveryCharge: delivery.trim() || '0',
          paidNow: paidNow.trim() || '0',
          method: Number(paidNow || 0) > 0 ? method : null,
          attachmentId: await photo.upload(),
        },
        key,
      ),
    onSuccess: setSaved,
    onError: (e) => notSaved(errorMessage(e)),
  });
  if (saved) {
    return (
      <SavedScreen
        title={`Purchase ${saved.number}`}
        lines={[`${saved.supplier.name} · ${saved.project.name}`, `Total ${formatPKR(saved.total)}, paid now ${formatPKR(saved.paidNow)}`, `Supplier balance ${formatPKR(saved.outstanding)}`]}
        onAnother={() => (setSaved(null), setLines([blank()]), setDelivery(''), setPaidNow(''), setInvoiceRef(''), photo.clear(), setKey(newIdempotencyKey()))}
      />
    );
  }
  return (
    <FormScreen title="Material purchase" hint="Delivered direct to the site. No warehouse stock is kept.">
      <Label>Supplier</Label>
      <Choice options={(suppliers.data?.items ?? []).map((s) => ({ value: s.id, label: s.name }))} value={supplierId} onChange={setSupplierId} />
      <Label>Project</Label>
      <Choice options={(projects.data ?? []).map((p) => ({ value: p.id, label: p.name }))} value={projectId} onChange={setProjectId} />
      {lines.map((l, i) => (
        <Line key={i} index={i} line={l} set={set} materials={materials.data ?? []} value={value(l)} />
      ))}
      <Button variant="secondary" title="Add another material" onPress={() => setLines([...lines, blank()])} />
      <Field label="Delivery charges (same supplier)" keyboardType="decimal-pad" value={delivery} onChangeText={setDelivery} />
      <Muted>Total purchase cost {formatPKR(total)}</Muted>
      <Field label="Paid now (PKR)" keyboardType="decimal-pad" value={paidNow} onChangeText={setPaidNow} placeholder="0" />
      {Number(paidNow || 0) > 0 && <Choice options={METHODS} value={method} onChange={setMethod} />}
      <Field label="Invoice / challan no. (optional)" value={invoiceRef} onChangeText={setInvoiceRef} />
      <Field label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} />
      <Button variant="secondary" title={photo.photo ? 'Retake bill photo' : 'Photograph bill (optional)'} onPress={photo.take} />
      <Button title={save.isPending ? 'Saving…' : 'Save purchase'} disabled={save.isPending || !supplierId || !projectId || total.lte(0)} onPress={() => save.mutate()} />
    </FormScreen>
  );
}

function Line({ index, line, set, materials, value }: { index: number; line: Line; set: (i: number, p: Partial<Line>) => void; materials: { id: string; name: string; defaultUnit: Unit; status: string }[]; value: Decimal }) {
  return (
    <>
      <Label>Material {index + 1}</Label>
      <Choice
        options={materials.filter((m) => m.status === 'active').map((m) => ({ value: m.id, label: m.name }))}
        value={line.materialId}
        onChange={(v) => set(index, { materialId: v, unit: materials.find((m) => m.id === v)?.defaultUnit ?? line.unit })}
      />
      {!!line.materialId && (
        <>
          <Field label={`Quantity (${UNIT_LABELS[line.unit]})`} keyboardType="decimal-pad" value={line.qty} onChangeText={(v) => set(index, { qty: v })} />
          <Field label="Unit rate (PKR)" keyboardType="decimal-pad" value={line.unitRate} onChangeText={(v) => set(index, { unitRate: v })} />
          <Muted>Line value {formatPKR(value)}</Muted>
        </>
      )}
    </>
  );
}
