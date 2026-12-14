import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { type ReactNode, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider, useSession } from '@/lib/session';
import { ThemeProvider, useColors } from '@/theme';

/** Theme from the phone's light/dark setting plus the signed-in company's brand colour. */
function Themed({ children }: { children: ReactNode }) {
  const { me } = useSession();
  return <ThemeProvider brandColor={me?.company?.brandColor}>{children}</ThemeProvider>;
}

function Screens() {
  const c = useColors();
  return (
    <>
      <StatusBar style={c.dark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }} />
    </>
  );
}

export default function RootLayout() {
  const [client] = useState(() => new QueryClient());
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={client}>
        <SessionProvider>
          <Themed>
            <Screens />
          </Themed>
        </SessionProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
