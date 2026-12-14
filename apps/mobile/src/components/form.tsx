import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { type Palette, radius, useColors, useThemedStyles } from '@/theme';
import { Button } from './ui';

/** Screen title with a back button. */
export function ScreenHeader({ title, hint }: { title: string; hint?: string }) {
  const f = useThemedStyles(styles);
  const c = useColors();
  return (
    <View style={f.header}>
      {router.canGoBack() && (
        <Pressable onPress={() => router.back()} style={f.back} accessibilityRole="button" accessibilityLabel="Back" hitSlop={8}>
          <Feather name="chevron-left" size={22} color={c.text} />
        </Pressable>
      )}
      <View style={{ flex: 1 }}>
        <Text style={f.h1}>{title}</Text>
        {hint ? <Text style={f.muted}>{hint}</Text> : null}
      </View>
    </View>
  );
}

export function FormScreen({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  const f = useThemedStyles(styles);
  return (
    <SafeAreaView style={f.safe}>
      <ScrollView contentContainerStyle={f.pad} keyboardShouldPersistTaps="handled">
        <ScreenHeader title={title} hint={hint} />
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

/** Confirmation after a save, with "another" and "done". */
export function SavedScreen({ title, lines, onAnother, children }: { title: string; lines: string[]; onAnother: () => void; children?: ReactNode }) {
  const f = useThemedStyles(styles);
  const c = useColors();
  return (
    <SafeAreaView style={f.safe}>
      <View style={[f.pad, { flex: 1, justifyContent: 'center' }]}>
        <View style={f.done}>
          <Feather name="check" size={32} color={c.green} />
        </View>
        <Text style={[f.h1, { textAlign: 'center' }]}>{title}</Text>
        {lines.map((l) => (
          <Text key={l} style={[f.muted, { textAlign: 'center' }]}>
            {l}
          </Text>
        ))}
        <View style={{ height: 8 }} />
        {children}
        <Button variant="secondary" icon="plus" title="Record another" onPress={onAnother} />
        <Button variant="secondary" title="Done" onPress={() => router.back()} />
      </View>
    </SafeAreaView>
  );
}

export const Muted = ({ children }: { children: ReactNode }) => {
  const f = useThemedStyles(styles);
  return <Text style={f.muted}>{children}</Text>;
};

const styles = (c: Palette) => ({
  safe: { flex: 1, backgroundColor: c.bg },
  pad: { padding: 20, gap: 14 },
  header: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, marginBottom: 4 },
  back: { width: 44, height: 44, borderRadius: radius.sm, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, alignItems: 'center' as const, justifyContent: 'center' as const },
  h1: { fontSize: 22, fontWeight: '800' as const, color: c.text, letterSpacing: -0.3 },
  muted: { color: c.muted, fontSize: 14 },
  done: {
    alignSelf: 'center' as const,
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: c.dark ? 'rgba(74,222,128,0.14)' : '#e8f7ee',
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    marginBottom: 8,
  },
});
