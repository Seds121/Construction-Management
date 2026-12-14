import { extractPalette } from '@seds/domain';
import sharp from 'sharp';

/** The main colours of an uploaded logo (empty if the image can't be read). */
export async function logoPalette(image: Buffer): Promise<string[]> {
  try {
    const { data } = await sharp(image).resize(64, 64, { fit: 'inside', kernel: 'nearest' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return extractPalette(new Uint8Array(data.buffer, data.byteOffset, data.length));
  } catch {
    return [];
  }
}
