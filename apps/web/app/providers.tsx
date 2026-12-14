'use client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useMe } from '@/lib/session';
import { ColorThemeProvider, ThemeProvider } from '@/lib/theme';

/** Basic or company colours for whoever is signed in. */
function CompanyColors({ children }: { children: ReactNode }) {
  const { data: me } = useMe();
  return <ColorThemeProvider company={me?.company}>{children}</ColorThemeProvider>;
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }));
  return (
    <ThemeProvider>
      <QueryClientProvider client={client}>
        <CompanyColors>{children}</CompanyColors>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
