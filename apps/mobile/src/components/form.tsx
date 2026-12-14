import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '@/theme';
import { Button } from './ui';

export function FormScreen({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <SafeAreaView style={f.safe}>
      <ScrollView contentContainerStyle={f.pad} keyboardShouldPersistTaps="handled">
        <Text style={f.h1}>{title}</Text>
        {hint && <Text style={f.muted}>{hint}</Text>}
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

/** Confirmation after a save, with "another" and "done". */
export function SavedScreen({ title, lines, onAnother, children }: { title: string; lines: string[]; onAnother: () => void; children?: ReactNode }) {
  return (
    <SafeAreaView style={f.safe}>
      <View style={f.pad}>
        <Text style={f.h1}>{title}</Text>
        {lines.map((l) => (
          <Text key={l} style={f.muted}>
            {l}
          </Text>
        ))}
        {children}
        <Button variant="secondary" title="Record another" onPress={onAnother} />
        <Button variant="secondary" title="Done" onPress={() => router.back()} />
      </View>
    </SafeAreaView>
  );
}

export const Muted = ({ children }: { children: ReactNode }) => <Text style={f.muted}>{children}</Text>;

const f = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  pad: { padding: 20, gap: 12 },
  h1: { fontSize: 20, fontWeight: '700', color: colors.text },
  muted: { color: colors.muted },
});
