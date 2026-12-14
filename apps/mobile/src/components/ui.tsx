import { Feather } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, Text, TextInput, type TextInputProps, View, type ViewStyle } from 'react-native';
import { type Palette, radius, shadow, useColors, useThemedStyles } from '@/theme';

export type IconName = ComponentProps<typeof Feather>['name'];

export function Label({ children }: { children: ReactNode }) {
  const s = useThemedStyles(styles);
  return <Text style={s.label}>{children}</Text>;
}

export function Field(props: TextInputProps & { label: string; error?: string }) {
  const { label, error, style, ...rest } = props;
  const s = useThemedStyles(styles);
  const c = useColors();
  return (
    <View style={{ gap: 6 }}>
      <Label>{label}</Label>
      <TextInput placeholderTextColor={c.muted} keyboardAppearance={c.dark ? 'dark' : 'light'} {...rest} style={[s.input, error ? { borderColor: c.danger } : null, style]} />
      {error ? <Text style={s.error}>{error}</Text> : null}
    </View>
  );
}

export function Button({
  title,
  onPress,
  disabled,
  variant = 'primary',
  icon,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: 'primary' | 'secondary';
  icon?: IconName;
}) {
  const s = useThemedStyles(styles);
  const c = useColors();
  const primary = variant === 'primary';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [primary ? s.primary : s.secondary, pressed && { opacity: 0.85 }, disabled && { opacity: 0.5 }]}
      accessibilityRole="button"
    >
      {icon && <Feather name={icon} size={18} color={primary ? c.white : c.text} />}
      <Text style={primary ? s.primaryText : s.secondaryText}>{title}</Text>
    </Pressable>
  );
}

/** A short list of choices as tappable chips (no native picker needed). */
export function Choice<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T | ''; onChange: (v: T) => void }) {
  const s = useThemedStyles(styles);
  return (
    <View style={s.chips}>
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => onChange(o.value)} style={[s.chip, value === o.value && s.chipOn]} accessibilityRole="radio" accessibilityState={{ selected: value === o.value }}>
          <Text style={[s.chipText, value === o.value && s.chipTextOn]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Stat({ label, value, tone }: { label: string; value: string; tone?: 'green' | 'amber' | 'danger' }) {
  const s = useThemedStyles(styles);
  const c = useColors();
  return (
    <View style={s.stat}>
      <Text style={s.statLabel}>{label}</Text>
      <Text style={[s.statValue, tone ? { color: tone === 'danger' ? c.danger : c[tone] } : null]}>{value}</Text>
    </View>
  );
}

/** A rounded surface for grouping content. */
export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const s = useThemedStyles(styles);
  return <View style={[s.card, style]}>{children}</View>;
}

export const styles = (c: Palette) => ({
  label: { fontSize: 13, fontWeight: '600' as const, color: c.text },
  input: { borderWidth: 1, borderColor: c.border, borderRadius: radius.sm, paddingHorizontal: 14, paddingVertical: 13, fontSize: 16, backgroundColor: c.card, color: c.text },
  error: { color: c.danger, fontSize: 12 },
  primary: { flexDirection: 'row' as const, gap: 8, backgroundColor: c.brand, borderRadius: radius.md, minHeight: 52, paddingHorizontal: 16, alignItems: 'center' as const, justifyContent: 'center' as const },
  primaryText: { color: c.white, fontWeight: '700' as const, fontSize: 16 },
  secondary: {
    flexDirection: 'row' as const,
    gap: 8,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: radius.md,
    minHeight: 50,
    paddingHorizontal: 16,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: c.card,
  },
  secondaryText: { color: c.text, fontWeight: '600' as const, fontSize: 15 },
  chips: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8 },
  chip: { borderWidth: 1, borderColor: c.border, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: c.card },
  chipOn: { borderColor: c.brand, backgroundColor: c.brand },
  chipText: { color: c.text, fontSize: 14 },
  chipTextOn: { color: c.white, fontWeight: '700' as const },
  stat: { flexBasis: '47%' as const, flexGrow: 1, backgroundColor: c.card, borderWidth: 1, borderColor: c.border, borderRadius: radius.md, padding: 14, ...(c.dark ? {} : shadow) },
  statLabel: { fontSize: 12, color: c.muted, fontWeight: '500' as const },
  statValue: { fontSize: 17, fontWeight: '800' as const, color: c.text, marginTop: 4 },
  card: { backgroundColor: c.card, borderWidth: 1, borderColor: c.border, borderRadius: radius.lg, padding: 16, ...(c.dark ? {} : shadow) },
});
