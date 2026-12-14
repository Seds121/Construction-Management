import type { PermissionKey } from '@seds/permissions';
import type { TenantContext } from './access';
import { notFound } from './errors';

/**
 * Project scope: the fifth access check. A role may hold a permission for all
 * projects or only for the projects its user is assigned to. Records outside
 * the scope answer 404, as if they did not exist.
 */

/** null = every project; otherwise the project ids the user may act on through any of these permissions. */
export function projectScope(t: TenantContext, keys: PermissionKey | PermissionKey[]): string[] | null {
  const wanted = Array.isArray(keys) ? keys : [keys];
  const held = t.grants.filter((g) => wanted.includes(g.key));
  if (held.some((g) => !g.projectScoped)) return null;
  if (!held.length) return [];
  return t.assignedProjectIds;
}

export function holds(t: TenantContext, key: PermissionKey): boolean {
  return t.grants.some((g) => g.key === key);
}

/** True when the user may act on this project through any of the permissions. */
export function inScope(t: TenantContext, keys: PermissionKey | PermissionKey[], projectId: string): boolean {
  const scope = projectScope(t, keys);
  return scope === null || scope.includes(projectId);
}

export function assertInScope(t: TenantContext, keys: PermissionKey | PermissionKey[], projectId: string, what = 'Project') {
  if (!inScope(t, keys, projectId)) throw notFound(what);
}
