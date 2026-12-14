'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Splash } from '@/components/splash';
import { useMe } from '@/lib/session';

export default function Home() {
  const { data: me, isLoading } = useMe();
  const router = useRouter();
  useEffect(() => {
    if (isLoading) return;
    if (!me) router.replace('/login');
    else if (me.user.isPlatformAdmin) router.replace('/platform');
    else router.replace('/dashboard');
  }, [me, isLoading, router]);
  return <Splash />;
}
