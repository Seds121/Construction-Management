import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { api, tokens } from './api';

/**
 * Downloads a generated PDF (receipt, statement) with the user's token and opens
 * the phone's share sheet, so staff can send it on WhatsApp or print it.
 */
export async function sharePdf(path: string, filename: string) {
  // Any API call refreshes an expired access token first.
  await api.auth.me();
  const token = await tokens.get();
  const dir = new Directory(Paths.cache, 'documents');
  if (!dir.exists) dir.create();
  const target = new File(dir, `${filename.replace(/[^\w.-]+/g, '-')}.pdf`);
  if (target.exists) target.delete();
  const file = await File.downloadFileAsync(api.url(path), target, { headers: { authorization: `Bearer ${token ?? ''}`, 'x-client': 'mobile' } });
  await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', dialogTitle: filename, UTI: 'com.adobe.pdf' });
}
