import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import jwt from 'jsonwebtoken';
import { CONFIG, type Config } from '../config';

export interface AccessClaims {
  sub: string;
  /** Current company, or null for platform admins and users without a company. */
  cid: string | null;
  /** SEDS platform administrator. */
  pa: boolean;
}

@Injectable()
export class TokensService {
  constructor(@Inject(CONFIG) private readonly config: Config) {}

  signAccess(claims: AccessClaims): string {
    return jwt.sign(claims, this.config.JWT_SECRET, {
      algorithm: 'HS256',
      expiresIn: this.config.ACCESS_TOKEN_TTL_SECONDS,
      issuer: 'seds-erp',
      audience: 'seds-erp',
    });
  }

  verifyAccess(token: string): AccessClaims | null {
    try {
      const payload = jwt.verify(token, this.config.JWT_SECRET, {
        algorithms: ['HS256'],
        issuer: 'seds-erp',
        audience: 'seds-erp',
      }) as jwt.JwtPayload & AccessClaims;
      if (typeof payload.sub !== 'string') return null;
      return { sub: payload.sub, cid: payload.cid ?? null, pa: payload.pa === true };
    } catch {
      return null;
    }
  }

  /** Opaque refresh token; only its SHA-256 is stored. */
  newRefreshToken(): { token: string; hash: string } {
    const token = randomBytes(32).toString('base64url');
    return { token, hash: this.hashRefresh(token) };
  }

  hashRefresh(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  get accessTtl() {
    return this.config.ACCESS_TOKEN_TTL_SECONDS;
  }

  get refreshTtlMs() {
    return this.config.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;
  }
}

@Injectable()
export class PasswordService {
  hash(password: string): Promise<string> {
    // argon2id with the library defaults (19 MiB, t=2, p=1), as OWASP recommends.
    return hash(password);
  }

  async verify(hashed: string, password: string): Promise<boolean> {
    try {
      return await verify(hashed, password);
    } catch {
      return false;
    }
  }
}
