import type { Me } from '@seds/contracts';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, onSignedOut, tokens } from './api';

interface Session {
  me: Me | null;
  loading: boolean;
  signIn: (identifier: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  switchCompany: (companyId: string) => Promise<void>;
  refresh: () => Promise<void>;
  /** True right after signing in on this screen (not when a saved session is restored). */
  justSignedIn: boolean;
  /** Saves the user's welcome-screen and tour choices. */
  updatePrefs: (input: { welcomeHidden?: boolean; tourDone?: boolean }) => Promise<void>;
}

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [justSignedIn, setJustSignedIn] = useState(false);

  const refresh = useCallback(async () => {
    if (!(await tokens.getRefresh())) {
      setMe(null);
      return;
    }
    try {
      setMe(await api.auth.me());
    } catch {
      setMe(null);
    }
  }, []);

  useEffect(() => {
    onSignedOut(() => setMe(null));
    void refresh().finally(() => setLoading(false));
  }, [refresh]);

  const value = useMemo<Session>(
    () => ({
      me,
      loading,
      refresh,
      justSignedIn,
      async signIn(identifier, password) {
        const result = await api.auth.login({ identifier, password });
        setJustSignedIn(true);
        setMe(result.me);
      },
      async updatePrefs(input) {
        setMe(await api.auth.updatePrefs(input));
      },
      async signOut() {
        try {
          await api.auth.logout();
        } finally {
          await tokens.clear();
          setJustSignedIn(false);
          setMe(null);
        }
      },
      async switchCompany(companyId) {
        const result = await api.request<{ accessToken: string; refreshToken: string; me: Me }>('POST', '/auth/switch-company', {
          companyId,
          refreshToken: (await tokens.getRefresh()) ?? undefined,
        });
        await tokens.set(result.accessToken, result.refreshToken);
        setMe(result.me);
      },
    }),
    [me, loading, refresh, justSignedIn],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession() {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}
