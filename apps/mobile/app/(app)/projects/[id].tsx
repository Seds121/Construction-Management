import { formatPKR } from '@seds/domain';
import { can } from '@seds/permissions';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Feather } from '@expo/vector-icons';
import { Alert, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ScreenHeader } from '@/components/form';
import { Button, Card, Choice, Field, Label, Stat } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { sharePdf } from '@/lib/documents';
import { useSession } from '@/lib/session';
import { type Palette, useColors, useThemedStyles } from '@/theme';

/** Project view: stage and the cards this user's role allows. Updating the stage has no financial effect. */
export default function ProjectScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me } = useSession();
  const qc = useQueryClient();
  const project = useQuery({ queryKey: ['project', id], queryFn: () => api.projects.get(id) });
  const stages = useQuery({ queryKey: ['stages'], queryFn: api.projects.stages });
  const [stageId, setStageId] = useState('');
  const [note, setNote] = useState('');
  const s = useThemedStyles(styles);
  const c = useColors();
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
        <ScreenHeader title={p.name} hint={`${p.code} · ${p.customer.name} · ${p.status.replace('_', ' ')}`} />
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={s.stageIcon}>
            <Feather name="flag" size={20} color={c.brand} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.muted}>Current stage</Text>
            <Text style={s.stage}>{p.currentStage ?? 'Not set'}</Text>
          </View>
        </Card>
        {can(me, 'project.update_stage') && (
          <>
            <Label>Move to stage</Label>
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
        {can(me, 'receipt.create') && <Button icon="credit-card" title="Record client payment" onPress={() => router.push({ pathname: '/receipt', params: { projectId: p.id } })} />}
        {can(me, 'party.read_balance') && p.contract && (
          <Button
            variant="secondary"
            icon="share"
            title="Share client statement"
            onPress={() => sharePdf(api.customers.statementPath(p.customer.id, p.id), `statement-${p.code}`).catch((e) => Alert.alert('Could not share', errorMessage(e)))}
          />
        )}
        <Text style={s.h2}>Stage history</Text>
        <Card style={{ gap: 12 }}>
          {p.stageLog.length === 0 && <Text style={s.muted}>No stage updates yet.</Text>}
          {p.stageLog.map((l) => (
            <View key={l.id} style={{ flexDirection: 'row', gap: 10 }}>
              <View style={s.dot} />
              <View style={{ flex: 1 }}>
                <Text style={s.logStage}>{l.stage}</Text>
                <Text style={s.muted}>
                  {l.date}
                  {l.note ? ` · ${l.note}` : ''}
                </Text>
              </View>
            </View>
          ))}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = (c: Palette) => ({
  safe: { flex: 1, backgroundColor: c.bg },
  pad: { padding: 20, gap: 14 },
  h2: { fontSize: 16, fontWeight: '700' as const, color: c.text, marginTop: 8 },
  muted: { color: c.muted, fontSize: 13 },
  stage: { fontSize: 17, fontWeight: '700' as const, color: c.text },
  stageIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: c.brandSoft, alignItems: 'center' as const, justifyContent: 'center' as const },
  stats: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 10 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: c.brand, marginTop: 5 },
  logStage: { fontSize: 15, fontWeight: '600' as const, color: c.text },
});
