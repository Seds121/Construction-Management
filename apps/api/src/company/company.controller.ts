import { Body, Controller, Get, HttpCode, Patch, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { UpdateProfileInput } from '@seds/contracts';
import { companyProfile } from '@seds/db';
import { eq } from 'drizzle-orm';
import { AccessLoader } from '../auth/access-loader.service';
import { Tenant, TenantCtx, type TenantContext } from '../common/access';
import { audit } from '../common/audit';
import { AppError, parse } from '../common/errors';
import { TenantDb } from '../db/db.module';
import { IMAGE_TYPES, StorageService } from '../storage/storage.service';

/** Company profile and branding: name, logo, contacts, bank details and document footer. */
@Controller('company')
export class CompanyController {
  constructor(
    private readonly db: TenantDb,
    private readonly access: AccessLoader,
    private readonly storage: StorageService,
  ) {}

  @Tenant('core', 'member')
  @Get('profile')
  profile(@TenantCtx() t: TenantContext) {
    return this.db.run(t, (tx) => this.access.profileInTx(tx, t.companyId));
  }

  @Tenant('core', 'company.manage')
  @Patch('profile')
  update(@TenantCtx() t: TenantContext, @Body() body: unknown) {
    const input = parse(UpdateProfileInput, body);
    return this.db.run(t, async (tx) => {
      const before = await this.access.profileInTx(tx, t.companyId);
      // The registered company name is changed by SEDS (platform console), not here.
      const profileFields = input;
      await tx
        .insert(companyProfile)
        .values({ companyId: t.companyId, ...profileFields })
        .onConflictDoUpdate({ target: companyProfile.companyId, set: { ...profileFields, updatedAt: new Date() } });
      const after = await this.access.profileInTx(tx, t.companyId);
      await audit(tx, t, 'company.profile_update', 'company_profile', t.companyId, before, after);
      return after;
    });
  }

  @Tenant('core', 'company.manage')
  @Post('logo')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024 } }))
  async logo(@TenantCtx() t: TenantContext, @UploadedFile() file: Express.Multer.File | undefined) {
    const ext = file ? IMAGE_TYPES[file.mimetype] : undefined;
    if (!file || !ext) throw new AppError(400, 'validation_failed', 'Upload a PNG, JPEG or WebP image', { file: ['Unsupported file'] });
    const key = this.storage.companyKey(t.companyId, 'branding', ext);
    await this.storage.put(key, file.buffer, file.mimetype);
    return this.db.run(t, async (tx) => {
      await tx.update(companyProfile).set({ logoKey: key, updatedAt: new Date() }).where(eq(companyProfile.companyId, t.companyId));
      await audit(tx, t, 'company.logo_update', 'company_profile', t.companyId, null, { key });
      return this.access.profileInTx(tx, t.companyId);
    });
  }
}
