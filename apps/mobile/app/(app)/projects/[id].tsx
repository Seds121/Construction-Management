import { formatPKR } from '@seds/domain';
import { can } from '@seds/permissions';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Choice, Field, Label, Stat } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { sharePdf } from '@/lib/documents';
import { useSession } from '@/lib/session';
import { colors } from '@/theme';

/** Project view: stage and the cards this user's role allows. Updating the stage has no financial effect. */
export default function ProjectScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me } = useSession();
  const qc = useQueryClient();
  const project = useQuery({ queryKey: ['project', id], queryFn: () => api.projects.get(id) });
  const stages = useQuery({ queryKey: ['stages'], queryFn: api.projects.stages });
  const [stageId, setStageId] = useState('');
  const [note, setNote] = useState('');
  const update = useMutation({
    mutationFn: () => api.projects.setStage(id, { stageId, date: new Date().toISOString().slice(0, 10), note: note || null }),
    onSuccess: (p) => {
      qc.setQueryData(['project', id], p);
      void qc.invalidateQueries({ queryKey: ['projects'] });
      setStageId('');
      setNote('');
    },
    onError: (e) => Alert.alert('Not saved', errorMessage(e)),
  });
  if (!me) return null;
  const p = project.data;
  if (!p) return <SafeAreaView style={s.safe}><Text style={[s.pad, s.muted]}>{project.error ? errorMessage(project.error) : 'Loading…'}</Text></SafeAreaView>;
  const f = p.financials;
  return (
    <SafeAreaView style={s.safe}>
      <ScrollView contentContainerStyle={s.pad}>
        <Text style={s.h1}>{p.name}</Text>
        <Text style={s.muted}>
          {p.code} · {p.customer.name} · {p.status.replace('_', ' ')}
        </Text>
        <Text style={s.h2}>Current stage: {p.currentStage ?? 'not set'}</Text>
        {can(me, 'project.update_stage') && (
          <>
            <Choice options={(stages.data ?? []).filter((st) => st.status === 'active').map((st) => ({ value: st.id, label: st.name }))} value={stageId} onChange={setStageId} />
            <Field label="Note (optional)" value={note} onChangeText={setNote} />
            <Button title="Update stage" disabled={!stageId || update.isPending} onPress={() => update.mutate()} />
          </>
        )}
        {f && (
          <>
            <Text style={s.h2}>Money</Text>
            <View style={s.stats}>
              <Stat label="Contract value" value={formatPKR(f.contractValue)} />
              <Stat label="Client receipts" value={formatPKR(f.clientReceipts)} />
              <Stat label="Remaining balance" value={formatPKR(f.remainingBalance)} />
              <Stat label="Currently due" value={formatPKR(f.amountDue)} />
              <Stat label="Material costs" value={formatPKR(f.materialCost)} />
              <Stat label="Team costs" value={formatPKR(f.teamCost)} />
            </View>
          </>
        )}
        {can(me, 'receipt.create') && <Button title="Record client payment" onPress={() => router.push({ pathname: '/receipt', params: { projectId: p.id } })} />}
        {can(me, 'party.read_balance') && p.contract && (
          <Button
            variant="secondary"
            title="Share client statement"
            onPress={() => sharePdf(api.customers.statementPath(p.customer.id, p.id), `statement-${p.code}`).catch((e) => Alert.alert('Could not share', errorMessage(e)))}
          />
        )}
        <Label>Stage history</Label>
        {p.stageLog.map((l) => (
          <Text key={l.id} style={s.muted}>
            {l.date} · {l.stage}
            {l.note ? ` · ${l.note}` : ''}
          </Text>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  pad: { padding: 20, gap: 12 },
  h1: { fontSize: 20, fontWeight: '700', color: colors.text },
  h2: { fontSize: 15, fontWeight: '700', color: colors.text, marginTop: 8 },
  muted: { color: colors.muted },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
