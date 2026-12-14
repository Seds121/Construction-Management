/** Every route must declare its access rule; a route without one would be refused, but we fail the build instead. */
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';
import { ACCESS_KEY, type AccessRule } from '../src/common/access';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';

describe('route access declarations', () => {
  it('every route declares public, authenticated, platform or tenant access', () => {
    const mod = AppModule.forRoot(
      loadConfig({ DATABASE_URL: 'x', DATABASE_URL_PLATFORM: 'x', JWT_SECRET: 'x'.repeat(32) }),
    );
    const missing: string[] = [];
    const routes: string[] = [];
    for (const ctrl of mod.controllers ?? []) {
      const base = Reflect.getMetadata(PATH_METADATA, ctrl) as string;
      const classRule = Reflect.getMetadata(ACCESS_KEY, ctrl) as AccessRule | undefined;
      for (const name of Object.getOwnPropertyNames(ctrl.prototype)) {
        const handler = ctrl.prototype[name];
        if (typeof handler !== 'function' || name === 'constructor') continue;
        const path = Reflect.getMetadata(PATH_METADATA, handler) as string | undefined;
        if (path === undefined) continue;
        const method = RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as number];
        const label = `${method} /${[base, path].filter((p) => p && p !== '/').join('/')}`;
        routes.push(label);
        const rule = (Reflect.getMetadata(ACCESS_KEY, handler) as AccessRule | undefined) ?? classRule;
        if (!rule) missing.push(label);
        if (rule?.kind === 'tenant') expect(rule.module, label).toBeTruthy();
      }
    }
    expect(routes.length).toBeGreaterThan(15);
    expect(missing).toEqual([]);
  });
});
