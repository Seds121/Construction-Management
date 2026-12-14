import { Redirect } from 'expo-router';
import { Splash, useMinimumSplash } from '@/components/splash';
import { useSession } from '@/lib/session';

export default function Index() {
  const { me, loading } = useSession();
  const splash = useMinimumSplash(loading);
  if (splash) return <Splash />;
  return <Redirect href={me ? '/home' : '/login'} />;
}
