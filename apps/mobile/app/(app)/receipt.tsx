import { newIdempotencyKey } from '@seds/api-client';
import type { PaymentMethod, Receipt } from '@seds/contracts';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Text } from 'react-native';
import { FormScreen, Muted, SavedScreen } from '@/components/form';
import { Button, Card, Choice, Field, Label } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { sharePdf } from '@/lib/documents';
import { useColors } from '@/theme';

type Photo = { uri: string; name: string; type: string };

/** Client payment form. The idempotency key is made when the form opens, so a retry after a dropped connection posts once. */
export default function ReceiptForm() {
  const params = useLocalSearchParams<{ projectId?: string }>();
  const [projectId, setProjectId] = useState(params.projectId ?? '');
  const [stageId, setStageId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [key, setKey] = useState(newIdempotencyKey);
  const [saved, setSaved] = useState<Receipt | null>(null);

  const projects = useQuery({ queryKey: ['projects', 'options', 'receipt'], queryFn: () => api.projects.options({ permission: 'receipt.create' }) });
  const stages = useQuery({ queryKey: ['payment-stages', projectId], queryFn: () => api.projects.paymentStages(projectId), enabled: !!projectId });

  const save = useMutation({
    mutationFn: async () => {
      let attachmentId: string | null = null;
      if (photo) {
        const fd = new FormData();
        // React Native's FormData takes { uri, name, type } for a local file.
        fd.append('file', photo as unknown as Blob);
        attachmentId = (await api.request<{ id: string }>('POST', '/attachments', fd)).id;
      }
      return api.receipts.create(
        {
          projectId,
          date,
          amount: amount.trim(),
          method,
          reference: reference || null,
          attachmentId,
          allocations: stageId ? [{ paymentStageId: stageId, amount: amount.trim() }] : [],
        },
        key,
      );
    },
    onSuccess: setSaved,
    onError: (e) => Alert.alert('Not saved', `${errorMessage(e)}\n\nYou can try again safely; it will only be recorded once.`),
  });

  async function takePhoto() {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return Alert.alert('Camera', 'Allow camera access to photograph the receipt.');
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.6 });
    const a = res.canceled ? null : res.assets[0];
    if (a) setPhoto({ uri: a.uri, name: a.fileName ?? 'receipt.jpg', type: a.mimeType ?? 'image/jpeg' });
  }

  const c = useColors();

  if (saved) {
    return (
      <SavedScreen
        title={`Receipt ${saved.number}`}
        lines={[`${formatPKR(saved.amount)} from ${saved.customer.name} for ${saved.project.name}`]}
        onAnother={() => {
          setSaved(null);
          setAmount('');
          setReference('');
          setPhoto(null);
          setStageId('');
          setKey(newIdempotencyKey());
        }}
      >
        <Button icon="share" title="Share receipt PDF" onPress={() => sharePdf(api.receipts.documentPath(saved.id), saved.number).catch((e) => Alert.alert('Could not share', errorMessage(e)))} />
      </SavedScreen>
    );
  }

  return (
    <FormScreen title="Client payment" hint="Money received from a customer">
      <Card style={{ alignItems: 'center' }}>
        <Muted>Amount (PKR)</Muted>
        <Text style={{ fontSize: 30, fontWeight: '800', color: /^\d+(\.\d+)?$/.test(amount.trim()) ? c.text : c.muted, marginTop: 2 }}>{/^\d+(\.\d+)?$/.test(amount.trim()) ? formatPKR(amount.trim()) : 'Rs. 0'}</Text>
      </Card>
      <Label>Project</Label>
      <Choice
        options={(projects.data ?? []).map((p) => ({ value: p.id, label: `${p.name} · ${p.customerName}` }))}
        value={projectId}
        onChange={(v) => {
          setProjectId(v);
          setStageId('');
        }}
      />
      {!!projectId && (
        <>
          <Label>Payment stage</Label>
          <Choice options={[{ value: '', label: 'Advance' }, ...(stages.data ?? []).map((st) => ({ value: st.id, label: st.name }))]} value={stageId} onChange={setStageId} />
        </>
      )}
      <Field label="Amount (PKR)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} placeholder="250000" />
      <Field label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} />
      <Label>Method</Label>
      <Choice
        options={[
          { value: 'cash', label: 'Cash' },
          { value: 'transfer', label: 'Transfer' },
          { value: 'cheque', label: 'Cheque' },
        ]}
        value={method}
        onChange={setMethod}
      />
      <Field label="Reference (optional)" value={reference} onChangeText={setReference} placeholder="Cheque or transfer no." />
      <Button variant="secondary" icon="camera" title={photo ? 'Retake receipt photo' : 'Photograph receipt (optional)'} onPress={takePhoto} />
      {photo && <Muted>Photo attached</Muted>}
      <Button icon="check" title={save.isPending ? 'Saving…' : 'Save payment'} disabled={save.isPending || !projectId || !amount} onPress={() => save.mutate()} />
    </FormScreen>
  );
}
