import { describe, expect, it } from 'vitest';
import { allowedEntryForms, can, defaultGrants, isProjectScoped, PERMISSION_KEYS, type Access } from './index';

const ALL_MODULES: Access['modules'] = ['projects', 'sales', 'teams', 'purchasing', 'transfers', 'expenses', 'finance', 'documents'];
const access = (role: Parameters<typeof defaultGrants>[0], modules = ALL_MODULES): Access => ({ modules, grants: defaultGrants(role) });

describe('default roles (requirements section 02)', () => {
  it('owner holds every permission', () => {
    const owner = access('owner');
    for (const key of PERMISSION_KEYS) expect(can(owner, key)).toBe(true);
  });

  it('data entry can enter payments and expenses but not see profit, reverse or manage users', () => {
    const de = access('data_entry');
    expect(can(de, 'expense.create')).toBe(true);
    expect(can(de, 'receipt.create')).toBe(true);
    expect(can(de, 'dashboard.company')).toBe(false);
    expect(can(de, 'entry.reverse')).toBe(false);
    expect(can(de, 'report.export')).toBe(false);
    expect(can(de, 'user.manage')).toBe(false);
    expect(can(de, 'party.read_balance')).toBe(false);
  });

  it('site manager has project-scoped entry and no company totals', () => {
    const sm = access('site_manager');
    expect(can(sm, 'purchase.create')).toBe(true);
    expect(isProjectScoped(sm, 'purchase.create')).toBe(true);
    expect(can(sm, 'dashboard.company')).toBe(false);
    expect(can(sm, 'expense.create')).toBe(false);
  });

  it('accountant cannot manage users or create projects by default', () => {
    const acc = access('accountant');
    expect(can(acc, 'user.manage')).toBe(false);
    expect(can(acc, 'project.create')).toBe(false);
    expect(can(acc, 'entry.reverse')).toBe(true);
  });
});

describe('module licensing', () => {
  it('a permission is not usable when its module is disabled', () => {
    const owner = access('owner', ['projects', 'sales', 'teams']);
    expect(can(owner, 'purchase.create')).toBe(false);
    expect(can(owner, 'expense.create')).toBe(false);
    expect(can(owner, 'team_payment.create')).toBe(true);
    expect(can(owner, 'user.manage')).toBe(true);
  });

  it('entry forms follow both module and permission', () => {
    const forms = allowedEntryForms(access('data_entry', ['projects', 'sales', 'teams'])).map((f) => f.key);
    expect(forms).toEqual(['client_receipt', 'work_measurement', 'team_payment']);
  });
});
