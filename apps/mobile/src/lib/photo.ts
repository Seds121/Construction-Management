import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Alert } from 'react-native';
import { api } from './api';

export type Photo = { uri: string; name: string; type: string };

/** Camera photo of a bill or receipt, uploaded as an attachment when the form is saved. */
export function usePhoto(defaultName: string) {
  const [photo, setPhoto] = useState<Photo | null>(null);
  async function take() {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return Alert.alert('Camera', 'Allow camera access to photograph the document.');
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.6 });
    const a = res.canceled ? null : res.assets[0];
    if (a) setPhoto({ uri: a.uri, name: a.fileName ?? defaultName, type: a.mimeType ?? 'image/jpeg' });
  }
  async function upload(): Promise<string | null> {
    if (!photo) return null;
    const fd = new FormData();
    // React Native's FormData takes { uri, name, type } for a local file.
    fd.append('file', photo as unknown as Blob);
    return (await api.request<{ id: string }>('POST', '/attachments', fd)).id;
  }
  return { photo, take, upload, clear: () => setPhoto(null) };
}

export const today = () => new Date().toISOString().slice(0, 10);
export const METHODS = [
  { value: 'cash' as const, label: 'Cash' },
  { value: 'transfer' as const, label: 'Transfer' },
  { value: 'cheque' as const, label: 'Cheque' },
];
export const notSaved = (msg: string) => Alert.alert('Not saved', `${msg}\n\nYou can try again safely; it will only be recorded once.`);
