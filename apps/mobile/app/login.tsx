import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Feather } from '@expo/vector-icons';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Field } from '@/components/ui';
import { type Palette, radius, useColors, useThemedStyles } from '@/theme';

export default function Login() {
  const { me, signIn, justSignedIn } = useSession();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const c = useColors();
  const styles = useThemedStyles(makeStyles);

  // Straight after signing in, the welcome screen shows until the user turns it off.
  if (me) return <Redirect href={justSignedIn && !me.user.welcomeHidden && !me.user.isPlatformAdmin && me.company ? '/welcome' : '/home'} />;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await signIn(identifier.trim(), password);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.wrap}>
        <View style={styles.mark}>
          <Feather name="home" size={26} color={c.white} />
        </View>
        <Text style={styles.title}>Welcome back</Text>
        <Text style={styles.sub}>Sign in to SEDS Construction ERP</Text>
        {error && <Text style={styles.error}>{error}</Text>}
        <View style={{ gap: 14 }}>
          <Field label="Email or phone" autoCapitalize="none" autoComplete="username" value={identifier} onChangeText={setIdentifier} />
          <Field label="Password" secureTextEntry autoComplete="password" value={password} onChangeText={setPassword} onSubmitEditing={submit} />
        </View>
        <Pressable style={[styles.button, busy && { opacity: 0.6 }]} onPress={submit} disabled={busy} accessibilityRole="button">
          {busy ? <ActivityIndicator color={c.white} /> : <Text style={styles.buttonText}>Sign in</Text>}
        </Pressable>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = (c: Palette) => ({
  safe: { flex: 1, backgroundColor: c.bg },
  wrap: { flex: 1, justifyContent: 'center' as const, padding: 24 },
  mark: { width: 56, height: 56, borderRadius: 16, backgroundColor: c.brand, alignItems: 'center' as const, justifyContent: 'center' as const, marginBottom: 24 },
  title: { fontSize: 30, fontWeight: '800' as const, color: c.text, letterSpacing: -0.5 },
  sub: { color: c.muted, marginTop: 4, marginBottom: 28, fontSize: 15 },
  button: { marginTop: 28, backgroundColor: c.brand, borderRadius: radius.md, minHeight: 54, alignItems: 'center' as const, justifyContent: 'center' as const },
  buttonText: { color: c.white, fontWeight: '700' as const, fontSize: 16 },
  error: { backgroundColor: c.dangerSoft, color: c.danger, padding: 12, borderRadius: radius.sm, marginBottom: 12, overflow: 'hidden' as const },
});
