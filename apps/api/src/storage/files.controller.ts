import { Controller, Get, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../common/access';
import { StorageService } from './storage.service';

/** Serves local-driver signed links. With S3/R2 the signed URL points at the bucket instead. */
@Controller('files')
export class FilesController {
  constructor(private readonly storage: StorageService) {}

  @Public()
  @Get(':token')
  async get(@Param('token') token: string, @Res() res: Response) {
    const file = await this.storage.readSigned(token);
    res.setHeader('content-type', file.contentType);
    res.setHeader('cache-control', 'private, max-age=300');
    res.setHeader('x-content-type-options', 'nosniff');
    res.send(file.body);
  }
}
