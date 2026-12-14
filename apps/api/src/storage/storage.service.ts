import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Inject, Injectable } from '@nestjs/common';
import { CONFIG, type Config } from '../config';
import { AppError } from '../common/errors';

export const IMAGE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

/**
 * Private object storage. Keys always start with companies/<company_id>/ so a
 * company's files can be listed, exported or removed together. Files are only
 * reachable through short-lived signed URLs the API issues after its checks.
 *
 * Drivers: "s3" (Cloudflare R2, AWS S3) for servers, "local" for development and tests.
 */
@Injectable()
export class StorageService {
  private readonly s3?: S3Client;

  constructor(@Inject(CONFIG) private readonly config: Config) {
    if (config.STORAGE_DRIVER === 's3') {
      this.s3 = new S3Client({
        region: config.S3_REGION,
        endpoint: config.S3_ENDPOINT,
        credentials:
          config.S3_ACCESS_KEY_ID && config.S3_SECRET_ACCESS_KEY
            ? { accessKeyId: config.S3_ACCESS_KEY_ID, secretAccessKey: config.S3_SECRET_ACCESS_KEY }
            : undefined,
      });
    }
  }

  companyKey(companyId: string, kind: string, ext: string): string {
    return `companies/${companyId}/${kind}/${randomUUID()}.${ext}`;
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    if (this.s3) {
      await this.s3.send(new PutObjectCommand({ Bucket: this.config.S3_BUCKET, Key: key, Body: body, ContentType: contentType }));
      return;
    }
    const file = this.localPath(key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, body);
    await writeFile(`${file}.type`, contentType);
  }

  /** Reads a stored object (used to embed logos in generated documents). */
  async get(key: string): Promise<{ body: Buffer; contentType: string } | null> {
    try {
      if (this.s3) {
        const out = await this.s3.send(new GetObjectCommand({ Bucket: this.config.S3_BUCKET, Key: key }));
        const bytes = await out.Body?.transformToByteArray();
        return bytes ? { body: Buffer.from(bytes), contentType: out.ContentType ?? 'application/octet-stream' } : null;
      }
      const file = this.localPath(key);
      const [body, contentType] = await Promise.all([readFile(file), readFile(`${file}.type`, 'utf8')]);
      return { body, contentType };
    } catch {
      return null;
    }
  }

  /** A URL that expires. Local URLs are relative to the API origin. */
  async signedUrl(key: string, ttlSeconds = 300): Promise<string> {
    if (this.s3) {
      return getSignedUrl(this.s3, new GetObjectCommand({ Bucket: this.config.S3_BUCKET, Key: key }), { expiresIn: ttlSeconds });
    }
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    const payload = Buffer.from(JSON.stringify({ k: key, e: exp })).toString('base64url');
    return `/api/v1/files/${payload}.${this.sign(payload)}`;
  }

  /** Resolves a local signed token to file contents (local driver only). */
  async readSigned(token: string): Promise<{ body: Buffer; contentType: string }> {
    const [payload, sig] = token.split('.');
    if (!payload || !sig || this.s3) throw new AppError(404, 'not_found', 'File not found');
    const expected = Buffer.from(this.sign(payload));
    const given = Buffer.from(sig);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw new AppError(404, 'not_found', 'File not found');
    const { k, e } = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { k: string; e: number };
    if (e < Date.now() / 1000) throw new AppError(404, 'not_found', 'Link expired');
    const file = this.localPath(k);
    try {
      const [body, contentType] = await Promise.all([readFile(file), readFile(`${file}.type`, 'utf8')]);
      return { body, contentType };
    } catch {
      throw new AppError(404, 'not_found', 'File not found');
    }
  }

  private sign(payload: string): string {
    return createHmac('sha256', this.config.JWT_SECRET).update(`file:${payload}`).digest('base64url');
  }

  private localPath(key: string): string {
    const root = path.resolve(this.config.STORAGE_LOCAL_DIR);
    const full = path.resolve(root, key);
    if (!full.startsWith(root + path.sep)) throw new AppError(400, 'validation_failed', 'Invalid file key');
    return full;
  }
}
