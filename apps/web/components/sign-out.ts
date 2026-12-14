'use client';
import { api } from '@/lib/api';

export async function signOut() {
  try {
    await api.auth.logout();
  } finally {
    window.location.href = '/login';
  }
}
