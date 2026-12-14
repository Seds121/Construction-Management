import { newIdempotencyKey } from '@seds/api-client';
import type { PaymentMethod, Receipt } from '@seds/contracts';
import { formatPKR } from '@seds/domain';
import { useMutation, useQuery } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Choice, Field, Label } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { sharePdf } from '@/lib/documents';
import { colors } from '@/theme';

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

  if (saved) {
    return (
      <SafeAreaView style={s.safe}>
        <View style={s.pad}>
          <Text style={s.h1}>Receipt {saved.number}</Text>
          <Text style={s.muted}>
            {formatPKR(saved.amount)} from {saved.customer.name} for {saved.project.name}
          </Text>
          <Button title="Share receipt PDF" onPress={() => sharePdf(api.receipts.documentPath(saved.id), saved.number).catch((e) => Alert.alert('Could not share', errorMessage(e)))} />
          <Button
            variant="secondary"
            title="Record another payment"
            onPress={() => {
              setSaved(null);
              setAmount('');
              setReference('');
              setPhoto(null);
              setStageId('');
              setKey(newIdempotencyKey());
            }}
          />
          <Button variant="secondary" title="Done" onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.safe}>
      <ScrollView contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
        <Text style={s.h1}>Client payment</Text>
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
        <Button variant="secondary" title={photo ? 'Retake receipt photo' : 'Photograph receipt (optional)'} onPress={takePhoto} />
        {photo && <Text style={s.muted}>Photo attached</Text>}
        <Button title={save.isPending ? 'Saving…' : 'Save payment'} disabled={save.isPending || !projectId || !amount} onPress={() => save.mutate()} />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  pad: { padding: 20, gap: 12 },
  h1: { fontSize: 20, fontWeight: '700', color: colors.text },
  muted: { color: colors.muted },
});
