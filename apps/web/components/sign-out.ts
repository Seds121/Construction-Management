'use client';
import { api } from '@/lib/api';
import { clearCompanyColors } from '@/lib/theme';

export async function signOut() {
  try {
    await api.auth.logout();
  } finally {
    clearCompanyColors();
    window.location.href = '/login';
  }
}
