import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { LoginInput, RefreshInput, SwitchCompanyInput, type TokenPair, UserPrefsInput } from '@seds/contracts';
import type { Request, Response } from 'express';
import { Auth, type AuthContext, Authenticated, Public } from '../common/access';
import { parse } from '../common/errors';
import { CONFIG, type Config } from '../config';
import { ACCESS_COOKIE, REFRESH_COOKIE } from './access.guard';
import { AccessLoader } from './access-loader.service';
import { AuthService } from './auth.service';

const isWeb = (req: Request) => req.headers['x-client'] === 'web';
const device = (req: Request) => (req.headers['user-agent'] ?? '').slice(0, 200) || null;

@Controller()
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly access: AccessLoader,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /**
   * Web clients get httpOnly cookies and no tokens in the body, so page scripts never see them.
   * Mobile clients get the tokens in the body and keep them in the device's secure store.
   */
  private deliver<T extends TokenPair>(req: Request, res: Response, result: T): T {
    if (!isWeb(req)) return result;
    const base = { httpOnly: true, secure: this.config.cookieSecure, sameSite: 'lax' as const };
    res.cookie(ACCESS_COOKIE, result.accessToken, { ...base, path: '/', maxAge: result.expiresIn * 1000 });
    res.cookie(REFRESH_COOKIE, result.refreshToken, {
      ...base,
      path: '/api/v1/auth',
      maxAge: this.config.REFRESH_TOKEN_TTL_DAYS * 86400 * 1000,
    });
    return { ...result, accessToken: '', refreshToken: '' };
  }

  private refreshFrom(req: Request, body: unknown): string | undefined {
    const parsed = parse(RefreshInput, body ?? {});
    return parsed.refreshToken ?? (req.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE];
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('auth/login')
  @HttpCode(200)
  async login(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.auth.login(parse(LoginInput, body), device(req));
    return this.deliver(req, res, result);
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('auth/refresh')
  @HttpCode(200)
  async refresh(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { companyId: _c, ...pair } = await this.auth.refresh(this.refreshFrom(req, body), device(req));
    return this.deliver(req, res, pair);
  }

  @Public()
  @Post('auth/logout')
  @HttpCode(204)
  async logout(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(this.refreshFrom(req, body));
    res.clearCookie(ACCESS_COOKIE, { path: '/' });
    res.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
  }

  @Authenticated()
  @Post('auth/switch-company')
  @HttpCode(200)
  async switchCompany(@Auth() a: AuthContext, @Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { companyId } = parse(SwitchCompanyInput, body);
    const fromBody = (body as { refreshToken?: unknown } | undefined)?.refreshToken;
    const current = (req.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE] ?? (typeof fromBody === 'string' ? fromBody : undefined);
    const result = await this.auth.switchCompany(a.userId, companyId, current, device(req));
    return this.deliver(req, res, result);
  }

  @Authenticated()
  @Get('me')
  me(@Auth() a: AuthContext) {
    return this.access.buildMe(a.userId, a.companyId);
  }

  @Authenticated()
  @Post('me/prefs')
  @HttpCode(200)
  async prefs(@Auth() a: AuthContext, @Body() body: unknown) {
    await this.access.updatePrefs(a.userId, parse(UserPrefsInput, body));
    return this.access.buildMe(a.userId, a.companyId);
  }

  @Public()
  @Get('health')
  health() {
    return { ok: true };
  }
}
