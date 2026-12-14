import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native';
import { colors } from '@/theme';

export function Label({ children }: { children: ReactNode }) {
  return <Text style={styles.label}>{children}</Text>;
}

export function Field(props: TextInputProps & { label: string; error?: string }) {
  const { label, error, style, ...rest } = props;
  return (
    <View style={{ gap: 4 }}>
      <Label>{label}</Label>
      <TextInput placeholderTextColor={colors.muted} {...rest} style={[styles.input, style]} />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

export function Button({ title, onPress, disabled, variant = 'primary' }: { title: string; onPress: () => void; disabled?: boolean; variant?: 'primary' | 'secondary' }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[variant === 'primary' ? styles.primary : styles.secondary, disabled && { opacity: 0.5 }]}
      accessibilityRole="button"
    >
      <Text style={variant === 'primary' ? styles.primaryText : styles.secondaryText}>{title}</Text>
    </Pressable>
  );
}

/** A short list of choices as tappable chips (no native picker needed). */
export function Choice<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T | ''; onChange: (v: T) => void }) {
  return (
    <View style={styles.chips}>
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => onChange(o.value)} style={[styles.chip, value === o.value && styles.chipOn]}>
          <Text style={[styles.chipText, value === o.value && styles.chipTextOn]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  label: { fontSize: 13, fontWeight: '600', color: colors.text },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 12, fontSize: 16, backgroundColor: colors.white, color: colors.text },
  error: { color: colors.danger, fontSize: 12 },
  primary: { backgroundColor: colors.brand, borderRadius: 8, padding: 14, alignItems: 'center' },
  primaryText: { color: colors.white, fontWeight: '700', fontSize: 16 },
  secondary: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 14, alignItems: 'center', backgroundColor: colors.white },
  secondaryText: { color: colors.text, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.white },
  chipOn: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
  chipText: { color: colors.text },
  chipTextOn: { color: colors.brand, fontWeight: '700' },
  stat: { flexBasis: '47%', flexGrow: 1, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 12 },
  statLabel: { fontSize: 11, color: colors.muted, textTransform: 'uppercase' },
  statValue: { fontSize: 16, fontWeight: '700', color: colors.text, marginTop: 2 },
});
