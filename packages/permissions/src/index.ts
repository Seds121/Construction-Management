/**
 * Module licensing and role permissions shared by the API, web and mobile apps.
 *
 * The server is the authority: every API route declares one module key and one
 * permission key and a global guard enforces them. The apps use the same
 * helpers only to hide actions the server would refuse anyway.
 */

/** Modules SEDS can enable or disable per company. `core` is always on. */
export const MODULE_KEYS = [
  'projects',
  'sales',
  'teams',
  'purchasing',
  'transfers',
  'expenses',
  'finance',
  'documents',
] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

/** Pseudo-module for routes every active company has (auth, profile, users, shared pickers). */
export const CORE_MODULE = 'core' as const;
export type RouteModule = ModuleKey | typeof CORE_MODULE;

export const MODULE_LABELS: Record<ModuleKey, string> = {
  projects: 'Projects and customers',
  sales: 'Quotations, contracts and receipts',
  teams: 'Team payments',
  purchasing: 'Material purchases and suppliers',
  transfers: 'Material transfers',
  expenses: 'Company expenses and salaries',
  finance: 'Accounts, ledger and reports',
  documents: 'Documents and exports',
};

export function isModuleKey(value: string): value is ModuleKey {
  return (MODULE_KEYS as readonly string[]).includes(value);
}

export interface PermissionDef {
  key: string;
  label: string;
  /** The module that must be enabled for this permission to mean anything. */
  module: RouteModule;
  /** Whether a role may hold this permission limited to assigned projects. */
  scopable: boolean;
}

const def = (key: string, label: string, module: RouteModule, scopable = false): PermissionDef => ({
  key,
  label,
  module,
  scopable,
});

export const PERMISSIONS = [
  def('dashboard.company', 'Company totals and profit', 'finance'),
  def('dashboard.project', 'Project dashboard', 'projects', true),
  def('customer.manage', 'Create and edit customers', 'projects'),
  def('project.create', 'Create and edit projects and budgets', 'projects'),
  def('project.update_stage', 'Update project stage', 'projects', true),
  def('contract.create', 'Create contracts, variations and payment stages', 'sales'),
  def('quotation.create', 'Create quotations', 'sales'),
  def('quotation.setup', 'Manage quotation templates, work items and terms', 'sales'),
  def('receipt.create', 'Enter client payments', 'sales', true),
  def('team.manage', 'Manage teams and assign them to projects', 'teams'),
  def('team_payment.create', 'Enter team work and payments', 'teams', true),
  def('supplier.manage', 'Manage suppliers and materials', 'purchasing'),
  def('purchase.create', 'Enter material purchases', 'purchasing', true),
  def('supplier_payment.create', 'Enter supplier payments', 'purchasing', true),
  def('transfer.create', 'Enter material transfers', 'transfers', true),
  def('expense.create', 'Enter company expenses', 'expenses'),
  def('salary.manage', 'Manage employees and salary records', 'expenses'),
  def('entry.reverse', 'Correct posted transactions', 'core'),
  def('ledger.read', 'View accounts and ledger', 'finance'),
  def('account.manage', 'Set up company accounts and opening balance', 'finance'),
  def('report.export', 'Export financial reports', 'finance'),
  def('party.read_minimal', 'See names and IDs to pick a record', 'core'),
  def('party.read_balance', 'See balances and ledgers', 'core', true),
  def('company.manage', 'Edit company profile and branding', 'core'),
  def('user.manage', 'Manage users', 'core'),
  def('role.manage', 'Manage roles', 'core'),
] as const satisfies readonly PermissionDef[];

export type PermissionKey = (typeof PERMISSIONS)[number]['key'];
export const PERMISSION_KEYS = PERMISSIONS.map((p) => p.key) as PermissionKey[];

export function isPermissionKey(value: string): value is PermissionKey {
  return (PERMISSION_KEYS as string[]).includes(value);
}

export function permissionDef(key: PermissionKey): PermissionDef {
  const found = PERMISSIONS.find((p) => p.key === key);
  if (!found) throw new Error(`Unknown permission ${key}`);
  return found;
}

/** A permission held by a role, possibly limited to the user's assigned projects. */
export interface Grant {
  key: PermissionKey;
  projectScoped: boolean;
}

export type SystemRoleKey = 'owner' | 'accountant' | 'site_manager' | 'data_entry';

/** "all" = granted company-wide, "assigned" = granted with project scope. */
type DefaultLevel = 'all' | 'assigned';

/**
 * Default roles seeded for every new company. They mirror the requirements'
 * proposed defaults; "Optional" there means unticked here, and each company
 * can edit these roles or add its own.
 */
export const DEFAULT_ROLES: Record<
  SystemRoleKey,
  { name: string; grants: Partial<Record<PermissionKey, DefaultLevel>> }
> = {
  owner: {
    name: 'Owner',
    grants: Object.fromEntries(PERMISSION_KEYS.map((k) => [k, 'all'])) as Record<PermissionKey, DefaultLevel>,
  },
  accountant: {
    name: 'Accountant',
    grants: {
      'dashboard.company': 'all',
      'dashboard.project': 'all',
      'receipt.create': 'all',
      'team.manage': 'all',
      'supplier.manage': 'all',
      'team_payment.create': 'all',
      'purchase.create': 'all',
      'supplier_payment.create': 'all',
      'transfer.create': 'all',
      'expense.create': 'all',
      'salary.manage': 'all',
      'entry.reverse': 'all',
      'ledger.read': 'all',
      'account.manage': 'all',
      'report.export': 'all',
      'party.read_minimal': 'all',
      'party.read_balance': 'all',
    },
  },
  site_manager: {
    name: 'Site manager',
    grants: {
      'dashboard.project': 'assigned',
      'project.update_stage': 'assigned',
      'receipt.create': 'assigned',
      'team_payment.create': 'assigned',
      'purchase.create': 'assigned',
      'supplier_payment.create': 'assigned',
      'transfer.create': 'assigned',
      'party.read_minimal': 'all',
      'party.read_balance': 'assigned',
    },
  },
  data_entry: {
    name: 'Data entry',
    grants: {
      'receipt.create': 'all',
      'team_payment.create': 'all',
      'purchase.create': 'all',
      'supplier_payment.create': 'all',
      'transfer.create': 'all',
      'expense.create': 'all',
      'party.read_minimal': 'all',
    },
  },
};

export function defaultGrants(role: SystemRoleKey): Grant[] {
  return Object.entries(DEFAULT_ROLES[role].grants).map(([key, level]) => ({
    key: key as PermissionKey,
    projectScoped: level === 'assigned',
  }));
}

/** What the signed-in user may do in the current company, as returned by GET /me. */
export interface Access {
  modules: ModuleKey[];
  grants: Grant[];
}

export function moduleEnabled(access: Pick<Access, 'modules'>, module: RouteModule): boolean {
  return module === CORE_MODULE || access.modules.includes(module);
}

/**
 * True when the user holds the permission and its module is enabled.
 * Project-scoped grants count as held; the server narrows them to assigned projects.
 */
export function can(access: Access, key: PermissionKey): boolean {
  const def = permissionDef(key);
  if (!moduleEnabled(access, def.module)) return false;
  return access.grants.some((g) => g.key === key);
}

export function isProjectScoped(access: Access, key: PermissionKey): boolean {
  const grant = access.grants.find((g) => g.key === key);
  return grant?.projectScoped ?? false;
}

/** Data-entry forms the apps offer, each tied to the permission that allows it. */
export const ENTRY_FORMS = [
  { key: 'client_receipt', label: 'Client receipt', permission: 'receipt.create', phase: 2 },
  { key: 'work_measurement', label: 'Team work completed', permission: 'team_payment.create', phase: 3 },
  { key: 'team_payment', label: 'Team payment', permission: 'team_payment.create', phase: 3 },
  { key: 'purchase', label: 'Material purchase', permission: 'purchase.create', phase: 3 },
  { key: 'supplier_payment', label: 'Supplier payment', permission: 'supplier_payment.create', phase: 3 },
  { key: 'transfer', label: 'Material transfer', permission: 'transfer.create', phase: 3 },
  { key: 'expense', label: 'Company expense', permission: 'expense.create', phase: 4 },
  { key: 'salary_payment', label: 'Salary payment', permission: 'salary.manage', phase: 4 },
] as const satisfies readonly { key: string; label: string; permission: PermissionKey; phase: number }[];

export function allowedEntryForms(access: Access) {
  return ENTRY_FORMS.filter((f) => can(access, f.permission));
}
