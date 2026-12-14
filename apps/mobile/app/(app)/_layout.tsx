import { Redirect, Stack } from 'expo-router';
import { useSession } from '@/lib/session';

export default function AppLayout() {
  const { me, loading } = useSession();
  if (!loading && !me) return <Redirect href="/login" />;
  return <Stack screenOptions={{ headerShown: false }} />;
}
