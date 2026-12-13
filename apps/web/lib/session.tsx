'use client';
import type { Me } from '@seds/contracts';
import { type Access, can as canDo, type PermissionKey } from '@seds/permissions';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export function useMe() {
  return useQuery<Me | null>({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api.auth.me();
      } catch {
        return null;
      }
    },
    staleTime: 60_000,
  });
}

/** UI-only check; the API enforces the same rule on every call. */
export function useCan() {
  const { data: me } = useMe();
  const access: Access = { modules: me?.modules ?? [], grants: me?.grants ?? [] };
  return (key: PermissionKey) => canDo(access, key);
}
