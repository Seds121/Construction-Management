import {
  ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { ApiError, ErrorCode } from '@seds/contracts';
import { ThrottlerException } from '@nestjs/throttler';
import type { Response } from 'express';
import type { z } from 'zod';

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly fields?: Record<string, string[]>,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Record') => new AppError(404, 'not_found', `${what} not found`);
export const forbidden = (msg = 'You do not have permission to do this') => new AppError(403, 'forbidden', msg);
export const conflict = (msg: string) => new AppError(409, 'conflict', msg);
export const unauthenticated = (msg = 'Please sign in') => new AppError(401, 'unauthenticated', msg);

/** Validates input with a shared Zod schema and turns failures into a 400 with field messages. */
export function parse<S extends z.ZodTypeAny>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const fields: Record<string, string[]> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join('.') || '_';
    (fields[key] ??= []).push(issue.message);
  }
  throw new AppError(400, 'validation_failed', 'Some fields need attention', fields);
}

/** Postgres error helpers. */
export function pgCode(err: unknown): { code?: string; constraint?: string } {
  let e: unknown = err;
  // drizzle wraps driver errors in `cause`
  for (let i = 0; i < 3 && e; i++) {
    const c = e as { code?: string; constraint?: string; cause?: unknown };
    if (c.code && /^[0-9A-Z]{5}$/.test(c.code)) return { code: c.code, constraint: c.constraint };
    e = c.cause;
  }
  return {};
}

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const { status, body } = this.toResponse(exception);
    if (status >= 500) this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    res.status(status).json(body);
  }

  private toResponse(exception: unknown): { status: number; body: ApiError } {
    if (exception instanceof AppError) {
      return {
        status: exception.status,
        body: { code: exception.code, message: exception.message, ...(exception.fields ? { fields: exception.fields } : {}) },
      };
    }
    if (exception instanceof ThrottlerException) {
      return { status: 429, body: { code: 'rate_limited', message: 'Too many attempts. Try again in a minute.' } };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const code: ErrorCode =
        status === 404 ? 'not_found' : status === 401 ? 'unauthenticated' : status === 403 ? 'forbidden' : status === 413 || status === 400 ? 'validation_failed' : 'internal';
      return { status, body: { code, message: exception.message } };
    }
    const pg = pgCode(exception);
    if (pg.code === '23505') return { status: 409, body: { code: 'conflict', message: 'This record already exists' } };
    if (pg.code === '23514') return { status: 400, body: { code: 'validation_failed', message: 'The values break a business rule' } };
    if (pg.code === '42501') return { status: 403, body: { code: 'forbidden', message: 'Not allowed' } };
    return { status: HttpStatus.INTERNAL_SERVER_ERROR, body: { code: 'internal', message: 'Something went wrong' } };
  }
}
