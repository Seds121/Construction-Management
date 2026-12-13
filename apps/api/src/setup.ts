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
}
