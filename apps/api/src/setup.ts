import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import type { Config } from './config';

/** Shared by main.ts and the tests so both run the same middleware. */
export function configureApp(app: INestApplication, config: Config) {
  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  app.enableCors({
    origin: config.corsOrigins,
    credentials: true,
    allowedHeaders: ['content-type', 'authorization', 'idempotency-key', 'x-client', 'x-requested-with'],
  });
  const http = app.getHttpAdapter().getInstance() as { set?: (k: string, v: unknown) => void; disable?: (k: string) => void };
  http.set?.('trust proxy', 1);
  http.disable?.('x-powered-by');
  // Security headers on every API response. Documents set their own content type and CSP.
  app.use((_req: unknown, res: { setHeader: (k: string, v: string) => void }, next: () => void) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('cross-origin-resource-policy', 'same-site');
    res.setHeader('cache-control', 'no-store');
    next();
  });
}
