import { Feather } from '@expo/vector-icons';
import { allowedEntryForms } from '@seds/permissions';
import { Image } from 'expo-image';
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, type IconName } from '@/components/ui';
import { absoluteUrl } from '@/lib/api';
import { useSession } from '@/lib/session';
import { type Palette, radius, useColors, useThemedStyles } from '@/theme';

const TOUR: { icon: IconName; title: string; body: string }[] = [
  { icon: 'grid', title: 'Home', body: 'Your company account, money received this month and what is due, at a glance.' },
  { icon: 'edit-3', title: 'Quick entry', body: 'Record client payments, team payments, purchases and expenses in a few taps. Attach a photo of the bill.' },
  { icon: 'home', title: 'Projects', body: 'Open any site to see its stage, payments and progress.' },
  { icon: 'droplet', title: 'Your colours', body: 'Use the Basic / Company switch on the home screen to change colours. Dark mode follows your phone.' },
];

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** Shown right after signing in, until the user turns it off. */
export default function Welcome() {
  const { me, updatePrefs } = useSession();
  const c = useColors();
  const s = useThemedStyles(styles);
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  if (!me?.company) return <Redirect href={me ? '/home' : '/login'} />;
  const company = me.company;
  const logo = absoluteUrl(company.logoUrl);
  const forms = allowedEntryForms(me).map((f) => f.key);

  const quick: { icon: IconName; label: string; route: string }[] = [
    ...(forms.includes('client_receipt') ? [{ icon: 'credit-card' as const, label: 'Record a client payment', route: '/receipt' }] : []),
    ...(forms.includes('expense') ? [{ icon: 'file-text' as const, label: 'Add an expense', route: '/expense' }] : []),
    { icon: 'grid', label: 'Open home', route: '/home' },
  ];

  async function setHidden(v: boolean) {
    setSaving(true);
    try {
      await updatePrefs({ welcomeHidden: v });
    } finally {
      setSaving(false);
    }
  }

  async function endTour() {
    if (!me!.user.tourDone) await updatePrefs({ tourDone: true }).catch(() => undefined);
    router.replace('/home');
  }

  if (tourStep !== null) {
    const step = TOUR[tourStep]!;
    const last = tourStep === TOUR.length - 1;
    return (
      <SafeAreaView style={s.safe}>
        <View style={[s.wrap, { justifyContent: 'center' }]}>
          <Text style={s.kicker}>
            Step {tourStep + 1} of {TOUR.length}
          </Text>
          <View style={s.tourIcon}>
            <Feather name={step.icon} size={34} color={c.brand} />
          </View>
          <Text style={s.h1}>{step.title}</Text>
          <Text style={s.body}>{step.body}</Text>
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
            {TOUR.map((t, i) => (
              <View key={t.title} style={{ width: 22, height: 6, borderRadius: 9, backgroundColor: i <= tourStep ? c.brand : c.border }} />
            ))}
          </View>
          <View style={{ marginTop: 'auto', gap: 10 }}>
            <Button title={last ? 'Finish' : 'Next'} onPress={() => (last ? void endTour() : setTourStep(tourStep + 1))} />
            <Button variant="secondary" title="Skip tour" onPress={() => void endTour()} />
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.safe}>
      <ScrollView contentContainerStyle={[s.wrap, { flexGrow: 1 }]}>
        {logo ? (
          <Image source={{ uri: logo }} style={[s.logo, { backgroundColor: c.white }]} contentFit="contain" accessibilityLabel={`${company.name} logo`} />
        ) : (
          <View style={[s.logo, { backgroundColor: c.brand }]}>
            <Text style={s.logoText}>{initials(company.name)}</Text>
          </View>
        )}
        <View>
          <Text style={s.kicker}>{company.name}</Text>
          <Text style={s.h1}>Welcome to Construction Management Software</Text>
          <Text style={s.body}>
            {greeting()}, {me.user.name}.
          </Text>
        </View>
        <View style={{ gap: 10 }}>
          {quick.map((q) => (
            <Pressable key={q.route} onPress={() => router.replace(q.route as never)} style={({ pressed }) => [s.quick, pressed && { opacity: 0.8 }]} accessibilityRole="button">
              <View style={s.quickIcon}>
                <Feather name={q.icon} size={18} color={c.brand} />
              </View>
              <Text style={s.quickText}>{q.label}</Text>
            </Pressable>
          ))}
        </View>
        <View style={{ marginTop: 'auto', gap: 10 }}>
          <Button title={me.user.tourDone ? 'Take the tour again' : 'Take a quick tour'} onPress={() => setTourStep(0)} />
          <Button variant="secondary" title="Continue" onPress={() => router.replace('/home')} />
          <View style={s.hideRow}>
            <Text style={s.small}>Don&apos;t show this again</Text>
            <Switch value={me.user.welcomeHidden} disabled={saving} onValueChange={(v) => void setHidden(v)} trackColor={{ true: c.brand }} accessibilityLabel="Don't show this again" />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = (c: Palette) => ({
  safe: { flex: 1, backgroundColor: c.bg },
  wrap: { flex: 1, padding: 24, paddingTop: 40, gap: 22 },
  logo: { width: 64, height: 64, borderRadius: 18, alignItems: 'center' as const, justifyContent: 'center' as const },
  logoText: { color: c.white, fontWeight: '800' as const, fontSize: 22 },
  kicker: { color: c.muted, fontSize: 14, fontWeight: '600' as const },
  h1: { color: c.text, fontSize: 28, fontWeight: '800' as const, lineHeight: 34, marginTop: 8, letterSpacing: -0.4 },
  body: { color: c.muted, fontSize: 16, marginTop: 10, lineHeight: 23 },
  small: { color: c.muted, fontSize: 14 },
  quick: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, padding: 14, backgroundColor: c.card, borderRadius: radius.md, borderWidth: 1, borderColor: c.border },
  quickIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: c.brandSoft, alignItems: 'center' as const, justifyContent: 'center' as const },
  quickText: { color: c.text, fontWeight: '600' as const, fontSize: 15 },
  tourIcon: { width: 72, height: 72, borderRadius: 22, backgroundColor: c.brandSoft, alignItems: 'center' as const, justifyContent: 'center' as const, marginTop: 8 },
  hideRow: { flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'space-between' as const, paddingVertical: 4 },
});
