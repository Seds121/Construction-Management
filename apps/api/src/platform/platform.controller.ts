import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CreateCompanyAdminInput, CreateCompanyInput, ResetPasswordInput, SetModulesInput, UpdateCompanyInput } from '@seds/contracts';
import { Auth, type AuthContext, ClientIp, PlatformOnly } from '../common/access';
import { parse } from '../common/errors';
import { PlatformService } from './platform.service';

const LOGO_LIMIT = { limits: { fileSize: 2 * 1024 * 1024 } };

@PlatformOnly()
@Controller('platform/companies')
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Get()
  list() {
    return this.platform.list();
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.platform.get(id);
  }

  @Post()
  create(@Body() body: unknown, @Auth() a: AuthContext, @ClientIp() ip: string | null) {
    const input = parse(CreateCompanyInput, body);
    return this.platform.create(input, { userId: a.userId, ip });
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Auth() a: AuthContext, @ClientIp() ip: string | null) {
    return this.platform.update(id, parse(UpdateCompanyInput, body), { userId: a.userId, ip });
  }

  @Put(':id/modules')
  setModules(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Auth() a: AuthContext, @ClientIp() ip: string | null) {
    return this.platform.setModules(id, parse(SetModulesInput, body).modules, { userId: a.userId, ip });
  }

  @Post(':id/logo')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', LOGO_LIMIT))
  logo(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Auth() a: AuthContext,
    @ClientIp() ip: string | null,
  ) {
    return this.platform.uploadLogo(id, file, { userId: a.userId, ip });
  }

  @Post(':id/admin')
  createAdmin(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Auth() a: AuthContext, @ClientIp() ip: string | null) {
    return this.platform.createAdmin(id, parse(CreateCompanyAdminInput, body), { userId: a.userId, ip });
  }

  @Post(':id/admin/:userId/password')
  @HttpCode(204)
  async resetPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() body: unknown,
    @Auth() a: AuthContext,
    @ClientIp() ip: string | null,
  ) {
    await this.platform.resetAdminPassword(id, userId, parse(ResetPasswordInput, body).password, { userId: a.userId, ip });
  }
}
