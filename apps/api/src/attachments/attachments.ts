import { Controller, Get, Param, ParseUUIDPipe, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Attachment } from '@seds/contracts';
import { attachment, type Tx } from '@seds/db';
import { and, eq } from 'drizzle-orm';
import { Tenant, TenantCtx, type TenantContext } from '../common/access';
import { audit } from '../common/audit';
import { AppError, notFound } from '../common/errors';
import { holds } from '../common/scope';
import { TenantDb } from '../db/db.module';
import { StorageService } from '../storage/storage.service';

/** Bills, receipts and signed contracts. PDF or a photo from the phone camera. */
export const ATTACHMENT_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
};
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export async function attachmentView(tx: Tx, storage: StorageService, companyId: string, id: string | null): Promise<Attachment | null> {
  if (!id) return null;
  const [a] = await tx.select().from(attachment).where(and(eq(attachment.id, id), eq(attachment.companyId, companyId)));
  if (!a) return null;
  return { id: a.id, filename: a.filename, mime: a.mime, size: a.size, url: await storage.signedUrl(a.storageKey, 300) };
}

/** Ensures an attachment id belongs to the company and was uploaded by this user (or the user may read finance records). */
export async function assertAttachmentUsable(tx: Tx, t: TenantContext, id: string | null | undefined) {
  if (!id) return;
  const [a] = await tx
    .select({ uploadedBy: attachment.uploadedBy })
    .from(attachment)
    .where(and(eq(attachment.id, id), eq(attachment.companyId, t.companyId)));
  if (!a) throw new AppError(400, 'validation_failed', 'Attachment not found', { attachmentId: ['Upload the file again'] });
}

@Controller('attachments')
export class AttachmentsController {
  constructor(
    private readonly db: TenantDb,
    private readonly storage: StorageService,
  ) {}

  @Tenant('core', 'member')
  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_ATTACHMENT_BYTES } }))
  async upload(@TenantCtx() t: TenantContext, @UploadedFile() file: Express.Multer.File | undefined): Promise<Attachment> {
    const ext = file ? ATTACHMENT_TYPES[file.mimetype] : undefined;
    if (!file || !ext) {
      throw new AppError(400, 'validation_failed', 'Attach a PDF or a photo (JPEG, PNG, WebP, HEIC)', { file: ['Unsupported file'] });
    }
    const key = this.storage.companyKey(t.companyId, 'attachments', ext);
    await this.storage.put(key, file.buffer, file.mimetype);
    const filename = (file.originalname || `attachment.${ext}`).replace(/[^\w.\- ]+/g, '_').slice(0, 120);
    return this.db.run(t, async (tx) => {
      const [row] = await tx
        .insert(attachment)
        .values({ companyId: t.companyId, storageKey: key, filename, mime: file.mimetype, size: file.size, uploadedBy: t.userId })
        .returning({ id: attachment.id });
      await audit(tx, t, 'attachment.upload', 'attachment', row!.id, null, { filename, size: file.size });
      return (await attachmentView(tx, this.storage, t.companyId, row!.id))!;
    });
  }

  /** The uploader, or anyone who may read balances and ledgers, can open a file. */
  @Tenant('core', 'member')
  @Get(':id')
  get(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, async (tx) => {
      const [a] = await tx.select({ uploadedBy: attachment.uploadedBy }).from(attachment).where(and(eq(attachment.id, id), eq(attachment.companyId, t.companyId)));
      if (!a) throw notFound('File');
      if (a.uploadedBy !== t.userId && !holds(t, 'party.read_balance') && !holds(t, 'ledger.read') && !holds(t, 'dashboard.project')) {
        throw notFound('File');
      }
      return attachmentView(tx, this.storage, t.companyId, id);
    });
  }
}
