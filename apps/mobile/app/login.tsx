import { Redirect } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';
import { colors } from '@/theme';

export default function Login() {
  const { me, signIn } = useSession();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (me) return <Redirect href="/home" />;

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
        <Text style={styles.title}>Sign in</Text>
        <Text style={styles.sub}>SEDS Construction ERP</Text>
        {error && <Text style={styles.error}>{error}</Text>}
        <Text style={styles.label}>Email or phone</Text>
        <TextInput style={styles.input} autoCapitalize="none" autoComplete="username" value={identifier} onChangeText={setIdentifier} />
        <Text style={styles.label}>Password</Text>
        <TextInput style={styles.input} secureTextEntry autoComplete="password" value={password} onChangeText={setPassword} onSubmitEditing={submit} />
        <Pressable style={[styles.button, busy && { opacity: 0.6 }]} onPress={submit} disabled={busy}>
          {busy ? <ActivityIndicator color={colors.white} /> : <Text style={styles.buttonText}>Sign in</Text>}
        </Pressable>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  wrap: { flex: 1, justifyContent: 'center', padding: 24 },
  title: { fontSize: 26, fontWeight: '700', color: colors.text },
  sub: { color: colors.muted, marginBottom: 24 },
  label: { fontSize: 14, fontWeight: '600', color: colors.text, marginTop: 12, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 12, backgroundColor: colors.white, fontSize: 16 },
  button: { marginTop: 24, backgroundColor: colors.brand, borderRadius: 8, padding: 14, alignItems: 'center' },
  buttonText: { color: colors.white, fontWeight: '600', fontSize: 16 },
  error: { backgroundColor: '#fef2f2', color: colors.danger, padding: 10, borderRadius: 8, marginBottom: 8 },
});
