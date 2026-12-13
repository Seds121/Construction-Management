/**
 * Request and response shapes shared by the API, web and mobile apps.
 * The API validates every body with these schemas, and the apps use the same
 * schemas in their forms so validation messages match everywhere.
 */
import { z } from 'zod';
import { MODULE_KEYS, PERMISSION_KEYS, type PermissionKey } from '@seds/permissions';

// ---------------------------------------------------------------------------
// Primitives

export const Id = z.uuid();
export const Money = z
  .string()
  .regex(/^\d{1,12}(\.\d{1,2})?$/, 'Enter an amount in rupees, up to two decimals');
export const PositiveMoney = Money.refine((v) => Number(v) > 0, 'Amount must be greater than zero');
export const IsoDate = z.iso.date();
export const ModuleKeySchema = z.enum(MODULE_KEYS);
export const PermissionKeySchema = z.enum(PERMISSION_KEYS as [PermissionKey, ...PermissionKey[]]);
export const Phone = z.string().trim().min(5).max(30);
export const Email = z.email().trim().toLowerCase();
export const Password = z.string().min(10, 'Use at least 10 characters').max(200);

// ---------------------------------------------------------------------------
// Errors

export const ERROR_CODES = [
  'unauthenticated',
  'invalid_credentials',
  'forbidden',
  'company_suspended',
  'module_disabled',
  'not_found',
  'validation_failed',
  'duplicate_submission',
  'conflict',
  'already_reversed',
  'rate_limited',
  'internal',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const ApiErrorSchema = z.object({
  code: z.enum(ERROR_CODES),
  message: z.string(),
  fields: z.record(z.string(), z.array(z.string())).optional(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

// ---------------------------------------------------------------------------
// Auth

export const LoginInput = z.object({
  /** Email address or phone number. */
  identifier: z.string().trim().min(3).max(200),
  password: z.string().min(1).max(200),
  /** Company to open first; defaults to the user's first active membership. */
  companyId: Id.optional(),
});
export type LoginInput = z.infer<typeof LoginInput>;

export const RefreshInput = z.object({ refreshToken: z.string().min(20).optional() });
export type RefreshInput = z.infer<typeof RefreshInput>;

export const SwitchCompanyInput = z.object({ companyId: Id });
export type SwitchCompanyInput = z.infer<typeof SwitchCompanyInput>;

export const TokenPair = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresIn: z.number(),
});
export type TokenPair = z.infer<typeof TokenPair>;

export const GrantSchema = z.object({ key: PermissionKeySchema, projectScoped: z.boolean() });

export const CompanyStatus = z.enum(['active', 'suspended']);

export const CompanyProfile = z.object({
  companyId: Id,
  code: z.string(),
  name: z.string(),
  status: CompanyStatus,
  logoUrl: z.string().nullable(),
  address: z.string().nullable(),
  phones: z.array(z.string()),
  email: z.string().nullable(),
  bankDetails: z.string().nullable(),
  documentFooter: z.string().nullable(),
});
export type CompanyProfile = z.infer<typeof CompanyProfile>;

export const MembershipSummary = z.object({
  companyId: Id,
  companyName: z.string(),
  roleName: z.string(),
});

export const Me = z.object({
  user: z.object({
    id: Id,
    name: z.string(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
    isPlatformAdmin: z.boolean(),
  }),
  /** Null for SEDS platform admins, who hold no company membership. */
  company: CompanyProfile.nullable(),
  role: z.object({ id: Id, name: z.string() }).nullable(),
  modules: z.array(ModuleKeySchema),
  grants: z.array(GrantSchema),
  memberships: z.array(MembershipSummary),
});
export type Me = z.infer<typeof Me>;

export const LoginResult = TokenPair.extend({ me: Me });
export type LoginResult = z.infer<typeof LoginResult>;

// ---------------------------------------------------------------------------
// SEDS platform administration

export const LicenceFields = z.object({
  licenceStart: IsoDate.nullable().optional(),
  licenceEnd: IsoDate.nullable().optional(),
  limits: z.object({ maxUsers: z.number().int().positive().optional() }).optional(),
});

export const NewUserFields = z
  .object({
    name: z.string().trim().min(2).max(120),
    email: Email.optional(),
    phone: Phone.optional(),
    password: Password,
  })
  .refine((v) => v.email || v.phone, { message: 'Enter an email or a phone number', path: ['email'] });

export const CreateCompanyInput = LicenceFields.extend({
  name: z.string().trim().min(2).max(120),
  address: z.string().trim().max(500).optional(),
  phones: z.array(Phone).max(5).default([]),
  email: Email.optional(),
  modules: z.array(ModuleKeySchema).default([]),
  admin: NewUserFields,
});
export type CreateCompanyInput = z.input<typeof CreateCompanyInput>;

export const UpdateCompanyInput = LicenceFields.extend({
  name: z.string().trim().min(2).max(120).optional(),
  status: CompanyStatus.optional(),
});
export type UpdateCompanyInput = z.infer<typeof UpdateCompanyInput>;

export const SetModulesInput = z.object({ modules: z.array(ModuleKeySchema) });
export type SetModulesInput = z.infer<typeof SetModulesInput>;

export const CreateCompanyAdminInput = NewUserFields;
export type CreateCompanyAdminInput = z.infer<typeof CreateCompanyAdminInput>;

export const ResetPasswordInput = z.object({ password: Password });
export type ResetPasswordInput = z.infer<typeof ResetPasswordInput>;

export const PlatformCompany = z.object({
  id: Id,
  code: z.string(),
  name: z.string(),
  status: CompanyStatus,
  licenceStart: z.string().nullable(),
  licenceEnd: z.string().nullable(),
  limits: z.object({ maxUsers: z.number().optional() }),
  modules: z.array(ModuleKeySchema),
  logoUrl: z.string().nullable(),
  createdAt: z.string(),
  admins: z.array(z.object({ id: Id, name: z.string(), email: z.string().nullable(), phone: z.string().nullable() })),
});
export type PlatformCompany = z.infer<typeof PlatformCompany>;

// ---------------------------------------------------------------------------
// Company administration

export const UpdateProfileInput = z.object({
  address: z.string().trim().max(500).nullable().optional(),
  phones: z.array(Phone).max(5).optional(),
  email: Email.nullable().optional(),
  bankDetails: z.string().trim().max(1000).nullable().optional(),
  documentFooter: z.string().trim().max(1000).nullable().optional(),
});
export type UpdateProfileInput = z.infer<typeof UpdateProfileInput>;

export const UserStatus = z.enum(['active', 'inactive']);

export const CompanyUser = z.object({
  id: Id,
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  roleId: Id,
  roleName: z.string(),
  status: UserStatus,
});
export type CompanyUser = z.infer<typeof CompanyUser>;

export const CreateUserInput = z
  .object({
    name: z.string().trim().min(2).max(120),
    email: Email.optional(),
    phone: Phone.optional(),
    /** Required for a new person; ignored when the email or phone already has an account. */
    password: Password.optional(),
    roleId: Id,
  })
  .refine((v) => v.email || v.phone, { message: 'Enter an email or a phone number', path: ['email'] });
export type CreateUserInput = z.infer<typeof CreateUserInput>;

export const UpdateUserInput = z.object({
  roleId: Id.optional(),
  status: UserStatus.optional(),
});
export type UpdateUserInput = z.infer<typeof UpdateUserInput>;

export const RoleInput = z.object({
  name: z.string().trim().min(2).max(60),
  grants: z.array(GrantSchema),
});
export type RoleInput = z.infer<typeof RoleInput>;

export const Role = z.object({
  id: Id,
  name: z.string(),
  systemKey: z.string().nullable(),
  grants: z.array(GrantSchema),
  userCount: z.number(),
});
export type Role = z.infer<typeof Role>;

// ---------------------------------------------------------------------------
// Finance (ledger core)

export const LedgerAccountType = z.enum(['asset', 'liability', 'equity', 'income', 'expense']);

export const MoneyAccount = z.object({
  id: Id,
  name: z.string(),
  kind: z.enum(['bank', 'cash']),
  ledgerAccountId: Id,
  openingBalance: Money,
  openingDate: z.string().nullable(),
  /** The journal entry that posted the opening balance; reverse it to correct the amount. */
  openingEntryId: Id.nullable(),
  balance: z.string(),
});
export type MoneyAccount = z.infer<typeof MoneyAccount>;

export const SetOpeningBalanceInput = z.object({
  amount: PositiveMoney,
  date: IsoDate,
});
export type SetOpeningBalanceInput = z.infer<typeof SetOpeningBalanceInput>;

export const JournalLine = z.object({
  id: Id,
  ledgerAccountId: Id,
  ledgerAccountName: z.string(),
  debit: z.string(),
  credit: z.string(),
});

export const JournalEntry = z.object({
  id: Id,
  number: z.string(),
  date: z.string(),
  sourceType: z.string(),
  sourceId: Id.nullable(),
  memo: z.string().nullable(),
  reversesId: Id.nullable(),
  reversedById: Id.nullable(),
  postedBy: Id,
  postedAt: z.string(),
  lines: z.array(JournalLine),
});
export type JournalEntry = z.infer<typeof JournalEntry>;

export const ReverseEntryInput = z.object({
  reason: z.string().trim().min(3).max(500),
});
export type ReverseEntryInput = z.infer<typeof ReverseEntryInput>;

// ---------------------------------------------------------------------------
// Lists

export const Page = <T extends z.ZodTypeAny>(item: T) =>
  z.object({ items: z.array(item), total: z.number(), page: z.number(), limit: z.number() });

export const ListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(100).optional(),
});
export type ListQuery = z.infer<typeof ListQuery>;

/** Header every money-posting POST must carry. */
export const IDEMPOTENCY_HEADER = 'idempotency-key';
