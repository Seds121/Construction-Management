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

export const ThemeModeSchema = z.enum(['company', 'basic']);
export const ColorThemeSchema = z.object({ primary: z.string(), sidebar: z.string(), accent: z.string() });

export const CompanyProfile = z.object({
  companyId: Id,
  code: z.string(),
  name: z.string(),
  status: CompanyStatus,
  logoUrl: z.string().nullable(),
  brandColor: z.string().nullable(),
  address: z.string().nullable(),
  phones: z.array(z.string()),
  email: z.string().nullable(),
  bankDetails: z.string().nullable(),
  documentFooter: z.string().nullable(),
  quotationTerms: z.string().nullable(),
  aiQuotationEnabled: z.boolean(),
  /** How the company is described as Second Party on agreements; null = name and address. */
  agreementParty: z.string().nullable(),
  signatoryName: z.string().nullable(),
  signatoryCnic: z.string().nullable(),
  signatoryPhone: z.string().nullable(),
  /** Colours found in the logo, most prominent first. */
  logoPalette: z.array(z.string()),
  themeSidebarColor: z.string().nullable(),
  themeAccentColor: z.string().nullable(),
  themeDefault: ThemeModeSchema,
  themeUserSwitch: z.boolean(),
  themePdf: z.boolean(),
  /** The worked-out company theme; null when there is no logo or chosen colour yet. */
  companyTheme: ColorThemeSchema.nullable(),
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
    /** Ticked "Don't show this again" on the welcome screen. */
    welcomeHidden: z.boolean(),
    /** Finished or skipped the first-login tour. */
    tourDone: z.boolean(),
  }),
  /** Null for SEDS platform admins, who hold no company membership. */
  company: CompanyProfile.nullable(),
  role: z.object({ id: Id, name: z.string() }).nullable(),
  modules: z.array(ModuleKeySchema),
  grants: z.array(GrantSchema),
  memberships: z.array(MembershipSummary),
});
export type Me = z.infer<typeof Me>;

export const UserPrefsInput = z.object({
  welcomeHidden: z.boolean().optional(),
  tourDone: z.boolean().optional(),
});
export type UserPrefsInput = z.infer<typeof UserPrefsInput>;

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

/** One SEDS console action (create company, suspend, modules, logo, administrators). */
export const PlatformActivity = z.object({
  id: Id,
  at: z.string(),
  action: z.string(),
  actorName: z.string().nullable(),
  companyId: Id.nullable(),
  companyName: z.string().nullable(),
  companyCode: z.string().nullable(),
  detail: z.unknown(),
  ip: z.string().nullable(),
});
export type PlatformActivity = z.infer<typeof PlatformActivity>;

export const PlatformActivityQuery = z.object({
  companyId: Id.optional(),
  /** Action prefix, e.g. company.update or company.admin */
  action: z.string().trim().max(60).optional(),
  /** Paging cursor: nextBefore from the previous page. */
  before: z.string().regex(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z~[0-9a-f-]{36}$/, 'Invalid cursor').optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export type PlatformActivityQuery = z.infer<typeof PlatformActivityQuery>;

export const PlatformActivityPage = z.object({ items: z.array(PlatformActivity), nextBefore: z.string().nullable() });
export type PlatformActivityPage = z.infer<typeof PlatformActivityPage>;

/** A user's latest sign-in, for the SEDS console. */
export const PlatformSignIn = z.object({
  userId: Id,
  name: z.string(),
  isPlatformAdmin: z.boolean(),
  companyName: z.string().nullable(),
  at: z.string(),
});
export type PlatformSignIn = z.infer<typeof PlatformSignIn>;

/** SEDS console home: licences, users and recent activity across all companies. No business figures. */
export const PlatformOverview = z.object({
  companies: z.object({ total: z.number(), active: z.number(), suspended: z.number(), expiringSoon: z.number(), expired: z.number() }),
  users: z.object({ total: z.number(), signedInLast7Days: z.number(), openSessions: z.number() }),
  modules: z.array(z.object({ key: ModuleKeySchema, companies: z.number() })),
  growth: z.array(z.object({ month: z.string(), companies: z.number(), users: z.number() })),
  perCompany: z.array(z.object({ companyId: Id, users: z.number(), lastSignInAt: z.string().nullable() })),
  recentActivity: z.array(PlatformActivity),
  recentSignIns: z.array(PlatformSignIn),
});
export type PlatformOverview = z.infer<typeof PlatformOverview>;

// ---------------------------------------------------------------------------
// Company administration

export const HexColor = z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #2563eb');

export const UpdateProfileInput = z.object({
  brandColor: HexColor.transform((v) => v.toLowerCase()).nullable().optional(),
  themeSidebarColor: HexColor.transform((v) => v.toLowerCase()).nullable().optional(),
  themeAccentColor: HexColor.transform((v) => v.toLowerCase()).nullable().optional(),
  themeDefault: ThemeModeSchema.optional(),
  themeUserSwitch: z.boolean().optional(),
  themePdf: z.boolean().optional(),
  address: z.string().trim().max(500).nullable().optional(),
  phones: z.array(Phone).max(5).optional(),
  email: Email.nullable().optional(),
  bankDetails: z.string().trim().max(1000).nullable().optional(),
  documentFooter: z.string().trim().max(1000).nullable().optional(),
  quotationTerms: z.string().trim().max(5000).nullable().optional(),
  aiQuotationEnabled: z.boolean().optional(),
  agreementParty: z.string().trim().max(1000).nullable().optional(),
  signatoryName: z.string().trim().max(120).nullable().optional(),
  signatoryCnic: z.string().trim().max(20).nullable().optional(),
  signatoryPhone: z.string().trim().max(30).nullable().optional(),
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

// ---------------------------------------------------------------------------
// Phase 2: attachments, customers, quotations, projects, contracts, receipts

const Text = (max: number) => z.string().trim().min(1).max(max);
const OptText = (max: number) => z.string().trim().max(max).nullable().optional();
/** Area in square feet, up to two decimals. */
export const Area = z.string().regex(/^\d{1,10}(\.\d{1,2})?$/, 'Enter an area in sq. ft.').refine((v) => Number(v) > 0, 'Area must be greater than zero');
export const Qty = z.string().regex(/^\d{1,10}(\.\d{1,3})?$/, 'Enter a quantity').refine((v) => Number(v) > 0, 'Quantity must be greater than zero');
export const Percent = z.string().regex(/^\d{1,3}(\.\d{1,2})?$/, 'Enter a percentage').refine((v) => Number(v) > 0 && Number(v) <= 100, 'Between 0 and 100');

export const Attachment = z.object({ id: Id, filename: z.string(), mime: z.string(), size: z.number(), url: z.string() });
export type Attachment = z.infer<typeof Attachment>;

export const CustomerStatus = z.enum(['active', 'archived']);
export const CustomerInput = z.object({
  name: Text(120),
  /** "S/o Mr. ...", "W/o Mr. ..." as written on agreements. */
  relation: OptText(150),
  cnic: OptText(20),
  phone: OptText(30),
  address: OptText(500),
  notes: OptText(1000),
});
export type CustomerInput = z.infer<typeof CustomerInput>;
export const UpdateCustomerInput = CustomerInput.partial().extend({ status: CustomerStatus.optional() });
export type UpdateCustomerInput = z.infer<typeof UpdateCustomerInput>;

export const CustomerMinimal = z.object({ id: Id, code: z.string(), name: z.string() });
export type CustomerMinimal = z.infer<typeof CustomerMinimal>;
export const Customer = CustomerMinimal.extend({
  relation: z.string().nullable(),
  cnic: z.string().nullable(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  notes: z.string().nullable(),
  status: CustomerStatus,
  createdAt: z.string(),
});
export type Customer = z.infer<typeof Customer>;

export const ContractType = z.enum(['without_material', 'with_material', 'fixed', 'custom']);
export type ContractType = z.infer<typeof ContractType>;
export const CONTRACT_TYPE_LABELS: Record<ContractType, string> = {
  without_material: 'Labour only (without material)',
  with_material: 'With material',
  fixed: 'Fixed price',
  custom: 'Custom',
};

export const ServiceLineInput = z
  .object({
    description: Text(200),
    calcType: z.enum(['fixed', 'qty_rate']),
    qty: Qty.nullable().optional(),
    rate: PositiveMoney.nullable().optional(),
    amount: PositiveMoney.nullable().optional(),
    /** Quotations only: unit shown on the line (SFT, RFT, Lump sum …). */
    unit: OptText(30),
    /** Quotations only: full work description / specification. */
    details: OptText(4000),
  })
  .refine((l) => (l.calcType === 'fixed' ? !!l.amount : !!l.qty && !!l.rate), { message: 'Enter the amount, or quantity and rate', path: ['amount'] });
export type ServiceLineInput = z.infer<typeof ServiceLineInput>;

export const FloorLineInput = z.object({ description: Text(100), area: Area, rate: PositiveMoney.nullable().optional() });
export type FloorLineInput = z.infer<typeof FloorLineInput>;

const ValueFields = {
  contractType: ContractType,
  coveredArea: Area.nullable().optional(),
  rate: PositiveMoney.nullable().optional(),
  /** Fixed and custom contracts only. */
  baseValue: PositiveMoney.nullable().optional(),
  services: z.array(ServiceLineInput).max(50).default([]),
  discount: Money.nullable().optional(),
};

export const SECTION_STYLES = ['paragraph', 'numbered', 'lettered', 'bullets'] as const;
export const SectionStyle = z.enum(SECTION_STYLES);
export const SECTION_STYLE_LABELS: Record<z.infer<typeof SectionStyle>, string> = { paragraph: 'Paragraph', numbered: '1. 2. 3.', lettered: 'a) b) c)', bullets: '• Bullets' };
/**
 * level 1 = numbered main heading (1 CONTRACT VALUE); level 2 = sub-heading written as is (a) WORK NOT INCLUDED, I. SUB STRUCTURE).
 * Body lines become list items for numbered, lettered and bullet styles. A line may also be
 * {{value_table}}, {{payment_schedule}} or {{bank_details}} to place those blocks there.
 */
export const DocumentKind = z.enum(['quotation', 'agreement']);
export type DocumentKind = z.infer<typeof DocumentKind>;
export const QuoteSection = z.object({
  heading: Text(150),
  body: z.string().trim().max(10000).default(''),
  level: z.union([z.literal(1), z.literal(2)]).default(1),
  style: SectionStyle.default('paragraph'),
});
export type QuoteSection = z.infer<typeof QuoteSection>;
/** A milestone is a percentage of the main work value or a fixed amount; days = estimated days after the previous one. */
export const PaymentMilestone = z
  .object({
    milestone: Text(200),
    percent: Percent.nullable().optional(),
    amount: PositiveMoney.nullable().optional(),
    days: z.number().int().min(0).max(1000).nullable().optional(),
  })
  .refine((m) => !!m.percent !== !!m.amount, { message: 'Enter a percentage or an amount', path: ['percent'] });
export type PaymentMilestone = z.input<typeof PaymentMilestone>;
const percentTotal = (rows: { percent?: string | null }[]) => Math.round(rows.reduce((a, r) => a + Number(r.percent ?? 0) * 100, 0));
export const PaymentSchedule = z
  .array(PaymentMilestone)
  .max(20)
  .refine((rows) => rows.every((r) => !!r.percent) || rows.every((r) => !!r.amount), 'Use percentages for all milestones or amounts for all milestones')
  .refine((rows) => rows.length === 0 || !rows[0]!.percent || percentTotal(rows) === 10000, 'Milestone percentages must add up to 100');

/** Everything on a quotation except who and where: what templates and the AI assistant fill in. */
export const QuotationDraftFields = {
  ...ValueFields,
  validUntil: IsoDate.nullable().optional(),
  terms: OptText(10000),
  /** Work description of the main (area or fixed price) item. */
  baseDescription: OptText(4000),
  sections: z.array(QuoteSection).max(40).default([]),
  /** Percentages of, or amounts adding up to, the main work value. */
  paymentSchedule: PaymentSchedule.default([]),
  templateId: Id.nullable().optional(),
  /** Area by floor (Ground floor, First floor, Mumty); the covered area is their sum. */
  floors: z.array(FloorLineInput).max(20).default([]),
  documentKind: DocumentKind.default('quotation'),
  /** Heading of the document; may use {{customer}} and {{location}}. */
  documentTitle: OptText(300),
  /** Short list of what the rate includes, printed on a quotation (an agreement prints the full scope). */
  includedInRate: OptText(4000),
  /** Items charged separately if required, one per line as "Item | Unit | Rate"; printed on a quotation. */
  extraItems: OptText(4000),
};

export const QuotationInput = z.object({
  customerId: Id,
  location: Text(300),
  ...QuotationDraftFields,
});
export type QuotationInput = z.input<typeof QuotationInput>;

export const QuotationStatus = z.enum(['draft', 'sent', 'accepted', 'declined', 'superseded']);
export const ValueLine = z.object({
  id: Id,
  description: z.string(),
  calcType: z.enum(['fixed', 'qty_rate']).nullable(),
  qty: z.string().nullable(),
  rate: z.string().nullable(),
  amount: z.string(),
  unit: z.string().nullable().optional(),
  details: z.string().nullable().optional(),
});
export const Quotation = z.object({
  id: Id,
  number: z.string(),
  version: z.number(),
  supersedesId: Id.nullable(),
  customer: CustomerMinimal.extend({ relation: z.string().nullable(), cnic: z.string().nullable(), address: z.string().nullable() }),
  location: z.string(),
  contractType: ContractType,
  coveredArea: z.string().nullable(),
  rate: z.string().nullable(),
  baseValue: z.string(),
  extrasValue: z.string(),
  discount: z.string(),
  total: z.string(),
  validUntil: z.string().nullable(),
  terms: z.string().nullable(),
  baseDescription: z.string().nullable(),
  sections: z.array(QuoteSection),
  /** Amounts are computed by the server from the main work value. */
  paymentSchedule: z.array(z.object({ milestone: z.string(), percent: z.string(), amount: z.string(), days: z.number().nullable() })),
  /** Whether the milestones were entered as percentages or fixed amounts. */
  scheduleBy: z.enum(['percent', 'amount']),
  templateId: Id.nullable(),
  floors: z.array(z.object({ description: z.string(), area: z.string(), rate: z.string().nullable(), amount: z.string() })),
  documentKind: DocumentKind,
  documentTitle: z.string().nullable(),
  includedInRate: z.string().nullable(),
  extraItems: z.string().nullable(),
  status: QuotationStatus,
  sentAt: z.string().nullable(),
  decidedAt: z.string().nullable(),
  createdAt: z.string(),
  lines: z.array(ValueLine),
  /** Project created from this quotation, if any. */
  projectId: Id.nullable(),
  versions: z.array(z.object({ id: Id, version: z.number(), status: QuotationStatus, total: z.string() })),
});
export type Quotation = z.infer<typeof Quotation>;
export const QuotationListItem = Quotation.pick({ id: true, number: true, version: true, customer: true, location: true, contractType: true, total: true, status: true, createdAt: true, projectId: true });
export type QuotationListItem = z.infer<typeof QuotationListItem>;

export const ContractInput = z.object({
  ...ValueFields,
  scope: OptText(2000),
  floors: z.array(FloorLineInput).max(20).default([]),
  signedRef: OptText(200),
  attachmentId: Id.nullable().optional(),
});
export type ContractInput = z.input<typeof ContractInput>;

export const PaymentStageInput = z
  .object({
    id: Id.optional(),
    name: Text(100),
    percent: Percent.nullable().optional(),
    amount: PositiveMoney.nullable().optional(),
    dueDate: IsoDate.nullable().optional(),
  })
  .refine((s) => !!s.percent || !!s.amount, { message: 'Enter a percentage or an amount', path: ['amount'] });
export type PaymentStageInput = z.infer<typeof PaymentStageInput>;
export const SetPaymentStagesInput = z.object({ stages: z.array(PaymentStageInput).max(40) });
export type SetPaymentStagesInput = z.input<typeof SetPaymentStagesInput>;

export const ProjectStatus = z.enum(['active', 'on_hold', 'completed']);
export type ProjectStatus = z.infer<typeof ProjectStatus>;

export const CreateProjectInput = z
  .object({
    name: Text(120),
    customerId: Id.optional(),
    siteAddress: OptText(500),
    startDate: IsoDate.nullable().optional(),
    expectedCompletion: IsoDate.nullable().optional(),
    /** Copies customer, type, area, rate and services from an accepted quotation. */
    fromQuotationId: Id.optional(),
    contract: ContractInput.optional(),
    paymentStages: z.array(PaymentStageInput).max(40).default([]),
  })
  .refine((p) => p.fromQuotationId || (p.customerId && p.contract), {
    message: 'Choose a customer and enter the contract, or start from an accepted quotation',
    path: ['customerId'],
  });
export type CreateProjectInput = z.input<typeof CreateProjectInput>;

export const UpdateProjectInput = z.object({
  name: Text(120).optional(),
  siteAddress: OptText(500),
  status: ProjectStatus.optional(),
  startDate: IsoDate.nullable().optional(),
  expectedCompletion: IsoDate.nullable().optional(),
});
export type UpdateProjectInput = z.infer<typeof UpdateProjectInput>;

export const UpdateContractInput = z.object({
  scope: OptText(2000),
  signedRef: OptText(200),
  attachmentId: Id.nullable().optional(),
});
export type UpdateContractInput = z.infer<typeof UpdateContractInput>;

export const VariationInput = z.object({
  date: IsoDate,
  description: Text(500),
  kind: z.enum(['addition', 'reduction']),
  amount: PositiveMoney,
});
export type VariationInput = z.infer<typeof VariationInput>;

export const SetProjectStageInput = z.object({ stageId: Id, date: IsoDate, note: OptText(500) });
export type SetProjectStageInput = z.infer<typeof SetProjectStageInput>;

export const BudgetCategory = z.enum(['material', 'team', 'other']);
export const SetBudgetInput = z.object({ lines: z.array(z.object({ category: BudgetCategory, amount: Money })).max(3) });
export type SetBudgetInput = z.infer<typeof SetBudgetInput>;

export const SetUserProjectsInput = z.object({ projectIds: z.array(Id).max(500) });
export type SetUserProjectsInput = z.infer<typeof SetUserProjectsInput>;

export const StageTemplate = z.object({ id: Id, name: z.string(), sequence: z.number(), status: z.enum(['active', 'archived']) });
export type StageTemplate = z.infer<typeof StageTemplate>;
export const StageTemplateInput = z.object({
  name: Text(60),
  sequence: z.number().int().min(0).max(10000),
  status: z.enum(['active', 'archived']).optional(),
});
export type StageTemplateInput = z.infer<typeof StageTemplateInput>;

export const ProjectMinimal = z.object({ id: Id, code: z.string(), name: z.string(), customerName: z.string(), status: ProjectStatus });
export type ProjectMinimal = z.infer<typeof ProjectMinimal>;

export const ProjectListItem = ProjectMinimal.extend({
  customerId: Id,
  siteAddress: z.string().nullable(),
  currentStage: z.string().nullable(),
  lastActivityAt: z.string(),
  contractValue: z.string().nullable(),
});
export type ProjectListItem = z.infer<typeof ProjectListItem>;

export const PaymentStageView = z.object({
  id: Id,
  name: z.string(),
  sequence: z.number(),
  percent: z.string().nullable(),
  amount: z.string(),
  dueDate: z.string().nullable(),
  becameDueAt: z.string().nullable(),
  received: z.string(),
  outstanding: z.string(),
});
export type PaymentStageView = z.infer<typeof PaymentStageView>;

export const ContractView = z.object({
  id: Id,
  quotationId: Id.nullable(),
  contractType: ContractType,
  scope: z.string().nullable(),
  coveredArea: z.string().nullable(),
  rate: z.string().nullable(),
  baseValue: z.string(),
  extrasValue: z.string(),
  discount: z.string(),
  originalValue: z.string(),
  revisedValue: z.string(),
  signedRef: z.string().nullable(),
  attachment: Attachment.nullable(),
  floors: z.array(ValueLine.extend({ area: z.string().nullable() })),
  services: z.array(ValueLine),
  variations: z.array(z.object({ id: Id, date: z.string(), description: z.string(), kind: z.enum(['addition', 'reduction']), amount: z.string() })),
  stages: z.array(PaymentStageView),
  summary: z.object({
    received: z.string(),
    remainingBalance: z.string(),
    amountDue: z.string(),
    unallocated: z.string(),
    scheduled: z.string(),
    unscheduled: z.string(),
    additions: z.string(),
    reductions: z.string(),
  }),
});
export type ContractView = z.infer<typeof ContractView>;

export const ProjectFinancials = z.object({
  contractValue: z.string(),
  clientReceipts: z.string(),
  remainingBalance: z.string(),
  amountDue: z.string(),
  materialCost: z.string(),
  teamCost: z.string(),
  otherCost: z.string(),
  totalCost: z.string(),
  supplierPayable: z.string(),
  teamPayable: z.string(),
  /** Receipts less payments recorded against this project. */
  netCashFlow: z.string(),
  /** Money paid out for this project (12B): payments, not incurred cost. */
  materialPaid: z.string(),
  teamPaid: z.string(),
  otherPaid: z.string(),
  totalPaidOut: z.string(),
  budget: z.array(z.object({ category: BudgetCategory, amount: z.string(), actual: z.string() })),
});
export type ProjectFinancials = z.infer<typeof ProjectFinancials>;

export const ProjectDetail = ProjectListItem.extend({
  customer: CustomerMinimal.extend({ phone: z.string().nullable() }),
  startDate: z.string().nullable(),
  expectedCompletion: z.string().nullable(),
  currentStageId: Id.nullable(),
  stageLog: z.array(z.object({ id: Id, stage: z.string(), date: z.string(), note: z.string().nullable(), createdAt: z.string() })),
  /** Null when the user may not see contract figures. */
  contract: ContractView.nullable(),
  financials: ProjectFinancials.nullable(),
  assignedUserIds: z.array(Id),
});
export type ProjectDetail = z.infer<typeof ProjectDetail>;

export const PaymentMethod = z.enum(['cash', 'transfer', 'cheque']);
export type PaymentMethod = z.infer<typeof PaymentMethod>;
export const AllocationInput = z.object({ paymentStageId: Id, amount: PositiveMoney });
export const ReceiptInput = z.object({
  projectId: Id,
  /** Optional check: must match the project's customer. */
  customerId: Id.optional(),
  date: IsoDate,
  amount: PositiveMoney,
  method: PaymentMethod,
  reference: OptText(100),
  description: OptText(300),
  /** Defaults to the company account. */
  moneyAccountId: Id.optional(),
  attachmentId: Id.nullable().optional(),
  /** Parts of the receipt applied to payment stages; the rest is held as an advance. */
  allocations: z.array(AllocationInput).max(40).default([]),
});
export type ReceiptInput = z.input<typeof ReceiptInput>;
export const AllocateReceiptInput = z.object({ allocations: z.array(AllocationInput).min(1).max(40) });
export type AllocateReceiptInput = z.infer<typeof AllocateReceiptInput>;

export const Receipt = z.object({
  id: Id,
  number: z.string(),
  customer: CustomerMinimal,
  project: z.object({ id: Id, code: z.string(), name: z.string() }),
  date: z.string(),
  amount: z.string(),
  method: PaymentMethod,
  reference: z.string().nullable(),
  description: z.string().nullable(),
  moneyAccount: z.object({ id: Id, name: z.string() }),
  attachment: Attachment.nullable(),
  status: z.enum(['posted', 'reversed']),
  journalEntryId: Id,
  reversalEntryId: Id.nullable(),
  enteredBy: z.object({ id: Id, name: z.string() }),
  createdAt: z.string(),
  allocations: z.array(z.object({ paymentStageId: Id, stageName: z.string(), amount: z.string() })),
  unallocated: z.string(),
});
export type Receipt = z.infer<typeof Receipt>;

export const ReceiptListQuery = ListQuery.extend({ projectId: Id.optional(), customerId: Id.optional(), from: IsoDate.optional(), to: IsoDate.optional() });
export type ReceiptListQuery = z.input<typeof ReceiptListQuery>;

/** Customer-facing payment statement. Built from a customer-safe query: no costs, rates paid, salaries or balances. */
export const CustomerStatement = z.object({
  statementDate: z.string(),
  company: z.object({
    name: z.string(),
    logoUrl: z.string().nullable(),
    address: z.string().nullable(),
    phones: z.array(z.string()),
    email: z.string().nullable(),
    documentFooter: z.string().nullable(),
  }),
  customer: z.object({ code: z.string(), name: z.string(), phone: z.string().nullable(), address: z.string().nullable() }),
  project: z.object({ code: z.string(), name: z.string(), siteAddress: z.string().nullable() }),
  contract: z.object({
    contractType: ContractType,
    coveredArea: z.string().nullable(),
    originalValue: z.string(),
    contractValue: z.string(),
    variations: z.array(z.object({ date: z.string(), description: z.string(), kind: z.enum(['addition', 'reduction']), amount: z.string() })),
  }),
  payments: z.array(z.object({ date: z.string(), receiptNumber: z.string(), description: z.string(), method: PaymentMethod, amount: z.string() })),
  totalReceived: z.string(),
  remainingBalance: z.string(),
});
export type CustomerStatement = z.infer<typeof CustomerStatement>;

// ---------------------------------------------------------------------------
// Phase 3: teams, work, team payments, suppliers, materials, purchases,
// supplier payments, purchase returns and material transfers

export const UNITS = ['tonne', 'kg', 'sq_ft', 'cu_ft', 'running_ft', 'bag', 'trolley', 'qty', 'day', 'fixed', 'other'] as const;
export const Unit = z.enum(UNITS);
export type Unit = z.infer<typeof Unit>;
export const UNIT_LABELS: Record<Unit, string> = {
  tonne: 'Tonne',
  kg: 'Kg',
  sq_ft: 'Sq. ft.',
  cu_ft: 'Cu. ft.',
  running_ft: 'Running ft.',
  bag: 'Bag',
  trolley: 'Trolley',
  qty: 'Quantity',
  day: 'Day',
  fixed: 'Fixed job',
  other: 'Other',
};
export const RecordStatus = z.enum(['active', 'archived']);
export const PostingStatus = z.enum(['posted', 'reversed']);
const Minimal = z.object({ id: Id, code: z.string(), name: z.string() });
const ProjectRef = Minimal;
const UserRef = z.object({ id: Id, name: z.string() });

export const CatalogItem = z.object({ id: Id, name: z.string(), defaultUnit: Unit, status: RecordStatus });
export type CatalogItem = z.infer<typeof CatalogItem>;
export const CatalogItemInput = z.object({ name: Text(80), defaultUnit: Unit, status: RecordStatus.optional() });
export type CatalogItemInput = z.infer<typeof CatalogItemInput>;

const PartyFields = {
  name: Text(120),
  phone: OptText(30),
  address: OptText(500),
  bankDetails: OptText(500),
};
export const TeamInput = z.object({ ...PartyFields, categoryId: Id.nullable().optional(), leader: OptText(120) });
export type TeamInput = z.infer<typeof TeamInput>;
export const UpdateTeamInput = TeamInput.partial().extend({ status: RecordStatus.optional() });
export type UpdateTeamInput = z.infer<typeof UpdateTeamInput>;

/** Work value, payments and balances of a team (on one project or in total). */
export const TeamBalance = z.object({
  workValue: z.string(),
  paid: z.string(),
  /** Unpaid work (team payable). */
  payable: z.string(),
  /** Paid in advance and not yet applied to work. */
  advance: z.string(),
  /** Payable less advance: what the company still owes the team (negative = team owes back). */
  balance: z.string(),
});
export type TeamBalance = z.infer<typeof TeamBalance>;

export const Team = Minimal.extend({
  category: z.object({ id: Id, name: z.string() }).nullable(),
  leader: z.string().nullable(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  bankDetails: z.string().nullable(),
  status: RecordStatus,
  createdAt: z.string(),
  /** Null when the user may not see balances. */
  balance: TeamBalance.nullable(),
});
export type Team = z.infer<typeof Team>;

export const AssignmentInput = z
  .object({
    teamId: Id,
    projectId: Id,
    categoryId: Id.nullable().optional(),
    unit: Unit,
    /** Agreed rate per unit. Not used for fixed jobs, whose value is entered with the work. */
    rate: PositiveMoney.nullable().optional(),
    estimatedQty: Qty.nullable().optional(),
    scope: OptText(500),
  })
  .refine((a) => a.unit === 'fixed' || !!a.rate, { message: 'Enter the agreed rate', path: ['rate'] });
export type AssignmentInput = z.infer<typeof AssignmentInput>;

export const Assignment = z.object({
  id: Id,
  team: Minimal,
  project: ProjectRef,
  category: z.object({ id: Id, name: z.string() }).nullable(),
  unit: Unit,
  rate: z.string().nullable(),
  estimatedQty: z.string().nullable(),
  scope: z.string().nullable(),
  status: z.enum(['active', 'closed']),
  measuredQty: z.string(),
  workValue: z.string(),
  createdAt: z.string(),
});
export type Assignment = z.infer<typeof Assignment>;

export const MeasurementInput = z
  .object({
    assignmentId: Id,
    date: IsoDate,
    /** Completed quantity; the value is quantity × the assignment's rate. */
    qty: Qty.nullable().optional(),
    /** Value of a fixed job. */
    amount: PositiveMoney.nullable().optional(),
    description: OptText(300),
  })
  .refine((m) => !!m.qty !== !!m.amount, { message: 'Enter the completed quantity, or the value for a fixed job', path: ['qty'] });
export type MeasurementInput = z.infer<typeof MeasurementInput>;

export const Measurement = z.object({
  id: Id,
  assignmentId: Id,
  team: Minimal,
  project: ProjectRef,
  date: z.string(),
  unit: Unit,
  qty: z.string().nullable(),
  rate: z.string().nullable(),
  amount: z.string(),
  /** Part of an earlier advance applied to this work. */
  advanceApplied: z.string(),
  description: z.string().nullable(),
  status: PostingStatus,
  journalEntryId: Id,
  reversalEntryId: Id.nullable(),
  enteredBy: UserRef,
  createdAt: z.string(),
});
export type Measurement = z.infer<typeof Measurement>;

export const TeamPaymentInput = z.object({
  teamId: Id,
  projectId: Id,
  assignmentId: Id.nullable().optional(),
  date: IsoDate,
  amount: PositiveMoney,
  method: PaymentMethod,
  reference: OptText(100),
  workReference: OptText(200),
  moneyAccountId: Id.optional(),
  attachmentId: Id.nullable().optional(),
});
export type TeamPaymentInput = z.infer<typeof TeamPaymentInput>;

export const TeamPayment = z.object({
  id: Id,
  number: z.string(),
  team: Minimal,
  project: ProjectRef,
  assignmentId: Id.nullable(),
  date: z.string(),
  amount: z.string(),
  /** Settled unpaid work; the rest is held as an advance. */
  appliedToPayable: z.string(),
  advance: z.string(),
  method: PaymentMethod,
  reference: z.string().nullable(),
  workReference: z.string().nullable(),
  moneyAccount: z.object({ id: Id, name: z.string() }),
  attachment: Attachment.nullable(),
  status: PostingStatus,
  journalEntryId: Id,
  reversalEntryId: Id.nullable(),
  enteredBy: UserRef,
  createdAt: z.string(),
});
export type TeamPayment = z.infer<typeof TeamPayment>;

/** One team across all its projects. */
export const TeamLedger = z.object({
  team: Minimal,
  projects: z.array(TeamBalance.extend({ project: ProjectRef })),
  total: TeamBalance,
  entries: z.array(
    z.object({
      date: z.string(),
      kind: z.enum(['work', 'payment']),
      id: Id,
      reference: z.string(),
      project: ProjectRef,
      description: z.string(),
      workValue: z.string(),
      paid: z.string(),
      status: PostingStatus,
    }),
  ),
});
export type TeamLedger = z.infer<typeof TeamLedger>;

export const SupplierKind = z.enum(['material', 'transport', 'other']);
export const SupplierInput = z.object({ ...PartyFields, kind: SupplierKind.default('material') });
export type SupplierInput = z.input<typeof SupplierInput>;
export const UpdateSupplierInput = z.object(PartyFields).partial().extend({ kind: SupplierKind.optional(), status: RecordStatus.optional() });
export type UpdateSupplierInput = z.infer<typeof UpdateSupplierInput>;

export const SupplierBalance = z.object({
  purchases: z.string(),
  returns: z.string(),
  paid: z.string(),
  /** Owed to the supplier (supplier payable). */
  outstanding: z.string(),
  /** Paid in advance and not yet applied to invoices. */
  advance: z.string(),
  /** Outstanding less advance. */
  balance: z.string(),
});
export type SupplierBalance = z.infer<typeof SupplierBalance>;

export const Supplier = Minimal.extend({
  kind: SupplierKind,
  phone: z.string().nullable(),
  address: z.string().nullable(),
  bankDetails: z.string().nullable(),
  status: RecordStatus,
  createdAt: z.string(),
  balance: SupplierBalance.nullable(),
});
export type Supplier = z.infer<typeof Supplier>;

export const PurchaseLineInput = z.object({ materialId: Id, unit: Unit, qty: Qty, unitRate: PositiveMoney });
export type PurchaseLineInput = z.infer<typeof PurchaseLineInput>;
export const PurchaseInput = z
  .object({
    supplierId: Id,
    projectId: Id,
    date: IsoDate,
    invoiceRef: OptText(100),
    /** Empty only for a transport-only bill (delivery charge from a separate provider). */
    lines: z.array(PurchaseLineInput).max(50),
    deliveryCharge: Money.default('0'),
    paidNow: Money.default('0'),
    method: PaymentMethod.nullable().optional(),
    moneyAccountId: Id.optional(),
    attachmentId: Id.nullable().optional(),
  })
  .refine((p) => p.lines.length > 0 || Number(p.deliveryCharge) > 0, { message: 'Add at least one material line', path: ['lines'] })
  .refine((p) => Number(p.paidNow) === 0 || !!p.method, { message: 'Choose how it was paid', path: ['method'] });
export type PurchaseInput = z.input<typeof PurchaseInput>;

export const PurchaseLine = z.object({
  id: Id,
  material: z.object({ id: Id, name: z.string() }),
  unit: Unit,
  qty: z.string(),
  unitRate: z.string(),
  amount: z.string(),
  returnedQty: z.string(),
  transferredOutQty: z.string(),
});
export type PurchaseLine = z.infer<typeof PurchaseLine>;

export const Purchase = z.object({
  id: Id,
  number: z.string(),
  supplier: Minimal,
  project: ProjectRef,
  date: z.string(),
  invoiceRef: z.string().nullable(),
  lines: z.array(PurchaseLine),
  subtotal: z.string(),
  deliveryCharge: z.string(),
  total: z.string(),
  paidNow: z.string(),
  method: PaymentMethod.nullable(),
  moneyAccount: z.object({ id: Id, name: z.string() }).nullable(),
  /** Later payments and advances applied to this invoice. */
  allocated: z.string(),
  returns: z.array(z.object({ id: Id, date: z.string(), material: z.string(), qty: z.string(), amount: z.string(), reason: z.string(), status: PostingStatus })),
  returned: z.string(),
  outstanding: z.string(),
  attachment: Attachment.nullable(),
  status: PostingStatus,
  journalEntryId: Id,
  reversalEntryId: Id.nullable(),
  enteredBy: UserRef,
  createdAt: z.string(),
});
export type Purchase = z.infer<typeof Purchase>;

export const PurchaseListItem = Purchase.pick({ id: true, number: true, supplier: true, project: true, date: true, invoiceRef: true, total: true, paidNow: true, outstanding: true, status: true });
export type PurchaseListItem = z.infer<typeof PurchaseListItem>;
export const PurchaseListQuery = ListQuery.extend({
  supplierId: Id.optional(),
  projectId: Id.optional(),
  materialId: Id.optional(),
  from: IsoDate.optional(),
  to: IsoDate.optional(),
  /** cash: paid in full at purchase; credit: something left to pay at purchase. */
  payment: z.enum(['cash', 'credit']).optional(),
  outstanding: z.coerce.boolean().optional(),
});
export type PurchaseListQuery = z.input<typeof PurchaseListQuery>;

export const InvoiceAllocationInput = z.object({ invoiceId: Id, amount: PositiveMoney });
export const SupplierPaymentInput = z.object({
  supplierId: Id,
  date: IsoDate,
  amount: PositiveMoney,
  method: PaymentMethod,
  reference: OptText(100),
  moneyAccountId: Id.optional(),
  attachmentId: Id.nullable().optional(),
  /** Invoices this payment settles; the rest is held as a supplier advance. */
  allocations: z.array(InvoiceAllocationInput).max(50).default([]),
});
export type SupplierPaymentInput = z.input<typeof SupplierPaymentInput>;
export const ApplyAdvanceInput = z.object({ date: IsoDate.optional(), allocations: z.array(InvoiceAllocationInput).min(1).max(50) });
export type ApplyAdvanceInput = z.infer<typeof ApplyAdvanceInput>;

export const SupplierPayment = z.object({
  id: Id,
  number: z.string(),
  supplier: Minimal,
  date: z.string(),
  amount: z.string(),
  method: PaymentMethod,
  reference: z.string().nullable(),
  moneyAccount: z.object({ id: Id, name: z.string() }),
  attachment: Attachment.nullable(),
  allocations: z.array(z.object({ invoiceId: Id, invoiceNumber: z.string(), invoiceRef: z.string().nullable(), project: ProjectRef, amount: z.string(), appliedLater: z.boolean() })),
  unallocated: z.string(),
  status: PostingStatus,
  journalEntryId: Id,
  reversalEntryId: Id.nullable(),
  enteredBy: UserRef,
  createdAt: z.string(),
});
export type SupplierPayment = z.infer<typeof SupplierPayment>;

export const PurchaseReturnInput = z.object({ purchaseLineId: Id, date: IsoDate, qty: Qty, reason: Text(300) });
export type PurchaseReturnInput = z.infer<typeof PurchaseReturnInput>;

export const TransferInput = z
  .object({
    fromProjectId: Id,
    toProjectId: Id,
    /** The original purchase line; its unit rate is the cost basis. */
    purchaseLineId: Id,
    qty: Qty,
    date: IsoDate,
    remarks: OptText(300),
  })
  .refine((t) => t.fromProjectId !== t.toProjectId, { message: 'Choose a different receiving project', path: ['toProjectId'] });
export type TransferInput = z.infer<typeof TransferInput>;

export const Transfer = z.object({
  id: Id,
  number: z.string(),
  fromProject: ProjectRef,
  toProject: ProjectRef,
  material: z.object({ id: Id, name: z.string() }),
  purchase: z.object({ id: Id, number: z.string(), invoiceRef: z.string().nullable(), lineId: Id }),
  qty: z.string(),
  unit: Unit,
  unitCost: z.string(),
  value: z.string(),
  date: z.string(),
  remarks: z.string().nullable(),
  status: PostingStatus,
  journalEntryId: Id,
  reversalEntryId: Id.nullable(),
  enteredBy: UserRef,
  createdAt: z.string(),
});
export type Transfer = z.infer<typeof Transfer>;

/** Purchase lines a project can send: recorded quantity less returns and transfers. Not physical stock. */
export const TransferSource = z.object({
  purchaseLineId: Id,
  purchaseNumber: z.string(),
  invoiceRef: z.string().nullable(),
  date: z.string(),
  material: z.object({ id: Id, name: z.string() }),
  unit: Unit,
  unitRate: z.string(),
  recordedAvailable: z.string(),
});
export type TransferSource = z.infer<typeof TransferSource>;

export const SupplierStatement = z.object({
  supplier: Minimal.extend({ phone: z.string().nullable(), address: z.string().nullable() }),
  from: z.string().nullable(),
  to: z.string().nullable(),
  rows: z.array(
    z.object({
      date: z.string(),
      kind: z.enum(['purchase', 'payment', 'paid_at_purchase', 'return', 'advance_applied']),
      reference: z.string(),
      project: ProjectRef.nullable(),
      description: z.string(),
      debit: z.string(),
      credit: z.string(),
      balance: z.string(),
    }),
  ),
  balance: SupplierBalance,
  openInvoices: z.array(z.object({ id: Id, number: z.string(), invoiceRef: z.string().nullable(), date: z.string(), project: ProjectRef, total: z.string(), outstanding: z.string() })),
});
export type SupplierStatement = z.infer<typeof SupplierStatement>;

export const MaterialPrice = z.object({ date: z.string(), supplier: Minimal, project: ProjectRef, purchaseId: Id, purchaseNumber: z.string(), unit: Unit, qty: z.string(), unitRate: z.string() });
export type MaterialPrice = z.infer<typeof MaterialPrice>;

// ---------------------------------------------------------------------------
// Phase 4: company expenses (10A), salaries (10B), owner transactions (11A),
// reports (11B) and dashboards (12A/12B)

export const ExpenseCategory = z.object({ id: Id, name: z.string(), status: RecordStatus });
export type ExpenseCategory = z.infer<typeof ExpenseCategory>;
export const ExpenseCategoryInput = z.object({ name: Text(80), status: RecordStatus.optional() });
export type ExpenseCategoryInput = z.infer<typeof ExpenseCategoryInput>;

export const ExpenseAllocation = z.enum(['company', 'project']);
export type ExpenseAllocation = z.infer<typeof ExpenseAllocation>;

export const ExpenseInput = z
  .object({
    categoryId: Id,
    date: IsoDate,
    amount: PositiveMoney,
    method: PaymentMethod,
    reference: OptText(100),
    description: Text(300),
    allocation: ExpenseAllocation,
    projectId: Id.nullable().optional(),
    moneyAccountId: Id.optional(),
    attachmentId: Id.nullable().optional(),
  })
  .refine((v) => (v.allocation === 'project') === !!v.projectId, {
    path: ['projectId'],
    message: 'Choose the project for a project expense (and none for company overhead)',
  });
export type ExpenseInput = z.infer<typeof ExpenseInput>;

export const Expense = z.object({
  id: Id,
  number: z.string(),
  category: z.object({ id: Id, name: z.string() }),
  date: z.string(),
  amount: z.string(),
  method: PaymentMethod,
  reference: z.string().nullable(),
  description: z.string(),
  allocation: ExpenseAllocation,
  project: ProjectRef.nullable(),
  moneyAccount: z.object({ id: Id, name: z.string() }),
  attachment: Attachment.nullable(),
  status: PostingStatus,
  journalEntryId: Id,
  reversalEntryId: Id.nullable(),
  enteredBy: UserRef,
  createdAt: z.string(),
});
export type Expense = z.infer<typeof Expense>;

export const ExpenseListQuery = ListQuery.extend({
  categoryId: Id.optional(),
  projectId: Id.optional(),
  allocation: ExpenseAllocation.optional(),
  method: PaymentMethod.optional(),
  from: IsoDate.optional(),
  to: IsoDate.optional(),
});
export type ExpenseListQuery = z.infer<typeof ExpenseListQuery>;

/** First day of a month, YYYY-MM-01. */
export const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/, 'Use the first day of the month (YYYY-MM-01)');

export const EmployeeStatus = z.enum(['active', 'inactive']);
export const EmployeeInput = z.object({
  name: Text(120),
  designation: OptText(80),
  phone: Phone.nullable().optional(),
  joiningDate: IsoDate.nullable().optional(),
  monthlySalary: PositiveMoney,
  /** Month the salary applies from; defaults to the joining month or this month. */
  effectiveMonth: Month.optional(),
});
export type EmployeeInput = z.infer<typeof EmployeeInput>;
export const UpdateEmployeeInput = z.object({
  name: Text(120).optional(),
  designation: OptText(80),
  phone: Phone.nullable().optional(),
  joiningDate: IsoDate.nullable().optional(),
  status: EmployeeStatus.optional(),
});
export type UpdateEmployeeInput = z.infer<typeof UpdateEmployeeInput>;
export const SalaryChangeInput = z.object({ effectiveMonth: Month, amount: PositiveMoney });
export type SalaryChangeInput = z.infer<typeof SalaryChangeInput>;

export const Employee = z.object({
  id: Id,
  code: z.string(),
  name: z.string(),
  designation: z.string().nullable(),
  phone: z.string().nullable(),
  joiningDate: z.string().nullable(),
  status: EmployeeStatus,
  /** Salary in force this month. */
  monthlySalary: z.string().nullable(),
  salaryHistory: z.array(z.object({ effectiveMonth: z.string(), amount: z.string() })),
  /** Unpaid salary across all months. */
  due: z.string(),
});
export type Employee = z.infer<typeof Employee>;

export const SalaryStatus = z.enum(['paid', 'partial', 'unpaid']);
export const SalaryRecord = z.object({
  id: Id,
  employee: Minimal.extend({ designation: z.string().nullable() }),
  month: z.string(),
  amount: z.string(),
  paid: z.string(),
  due: z.string(),
  salaryStatus: SalaryStatus,
  status: PostingStatus,
  journalEntryId: Id,
  payments: z.array(z.object({ id: Id, number: z.string(), date: z.string(), amount: z.string(), method: PaymentMethod, status: PostingStatus })),
});
export type SalaryRecord = z.infer<typeof SalaryRecord>;

export const SalaryMonth = z.object({
  month: z.string(),
  records: z.array(SalaryRecord),
  totals: z.object({ amount: z.string(), paid: z.string(), due: z.string() }),
  /** Active employees who have no salary record for the month yet. */
  pendingEmployees: z.array(Minimal.extend({ monthlySalary: z.string().nullable() })),
});
export type SalaryMonth = z.infer<typeof SalaryMonth>;

export const GenerateSalariesInput = z.object({ month: Month, date: IsoDate.optional() });
export type GenerateSalariesInput = z.infer<typeof GenerateSalariesInput>;

export const SalaryPaymentInput = z.object({
  obligationId: Id,
  date: IsoDate,
  amount: PositiveMoney,
  method: PaymentMethod,
  reference: OptText(100),
  moneyAccountId: Id.optional(),
});
export type SalaryPaymentInput = z.infer<typeof SalaryPaymentInput>;

export const SalaryPayment = z.object({
  id: Id,
  number: z.string(),
  employee: Minimal.extend({ designation: z.string().nullable() }),
  obligationId: Id,
  month: z.string(),
  date: z.string(),
  amount: z.string(),
  method: PaymentMethod,
  reference: z.string().nullable(),
  moneyAccount: z.object({ id: Id, name: z.string() }),
  status: PostingStatus,
  journalEntryId: Id,
  reversalEntryId: Id.nullable(),
  enteredBy: UserRef,
  createdAt: z.string(),
});
export type SalaryPayment = z.infer<typeof SalaryPayment>;

export const OwnerTransactionKind = z.enum(['deposit', 'withdrawal']);
export const OwnerTransactionInput = z.object({
  kind: OwnerTransactionKind,
  date: IsoDate,
  amount: PositiveMoney,
  method: PaymentMethod,
  reference: OptText(100),
  description: OptText(300),
  moneyAccountId: Id.optional(),
});
export type OwnerTransactionInput = z.infer<typeof OwnerTransactionInput>;
export const OwnerTransaction = z.object({
  id: Id,
  number: z.string(),
  kind: OwnerTransactionKind,
  date: z.string(),
  amount: z.string(),
  method: PaymentMethod,
  reference: z.string().nullable(),
  description: z.string().nullable(),
  moneyAccount: z.object({ id: Id, name: z.string() }),
  status: PostingStatus,
  journalEntryId: Id,
  enteredBy: UserRef,
  createdAt: z.string(),
});
export type OwnerTransaction = z.infer<typeof OwnerTransaction>;

/** A tabular report. Every report renders on screen and exports to PDF, Excel and CSV from this one shape. */
export const ReportColumnKind = z.enum(['text', 'date', 'money', 'number', 'percent']);
export const Report = z.object({
  key: z.string(),
  title: z.string(),
  /** Period or filter the figures cover, shown on screen and on exports. */
  subtitle: z.string(),
  columns: z.array(z.object({ key: z.string(), label: z.string(), kind: ReportColumnKind })),
  rows: z.array(z.record(z.string(), z.string().nullable())),
  totals: z.record(z.string(), z.string().nullable()).nullable(),
  /** Headline figures above the table (label, value, kind). */
  summary: z.array(z.object({ label: z.string(), value: z.string(), kind: ReportColumnKind })),
  notes: z.array(z.string()),
});
export type Report = z.infer<typeof Report>;

export const REPORT_KEYS = [
  'cash-ledger',
  'income-expenditure',
  'project-costs',
  'contribution',
  'customer-balances',
  'supplier-payables',
  'team-balances',
  'overheads',
  'salaries',
] as const;
export const ReportKey = z.enum(REPORT_KEYS);
export type ReportKey = z.infer<typeof ReportKey>;
export const REPORT_LABELS: Record<ReportKey, string> = {
  'cash-ledger': 'Company account ledger',
  'income-expenditure': 'Monthly income and expenditure',
  'project-costs': 'Project costs',
  contribution: 'Completed-project contribution',
  'customer-balances': 'Customer balances',
  'supplier-payables': 'Supplier payables',
  'team-balances': 'Team payables and advances',
  overheads: 'Company overheads',
  salaries: 'Salary records',
};

export const ReportQuery = z.object({
  from: IsoDate.optional(),
  to: IsoDate.optional(),
  projectId: Id.optional(),
  accountId: Id.optional(),
  month: Month.optional(),
  status: z.enum(['active', 'on_hold', 'completed']).optional(),
  format: z.enum(['json', 'csv', 'xlsx', 'pdf', 'html']).optional(),
});
export type ReportQuery = z.infer<typeof ReportQuery>;

export const DashboardQuery = z.object({ from: IsoDate.optional(), to: IsoDate.optional() });
export type DashboardQuery = z.infer<typeof DashboardQuery>;

/** Company dashboard (12A). Period figures cover from–to; balances are as of today. */
export const CompanyDashboard = z.object({
  from: z.string().nullable(),
  to: z.string().nullable(),
  activeProjects: z.number(),
  totalContractValue: z.string(),
  clientReceipts: z.string(),
  outstandingClientInvoices: z.string(),
  teamLiabilities: z.string(),
  supplierLiabilities: z.string(),
  salariesDue: z.string(),
  overhead: z.string(),
  cashBalance: z.string(),
  moneyIn: z.string(),
  moneyOut: z.string(),
  monthly: z.array(z.object({ month: z.string(), moneyIn: z.string(), moneyOut: z.string(), overhead: z.string() })),
});
export type CompanyDashboard = z.infer<typeof CompanyDashboard>;

// ---------------------------------------------------------------------------
// Quotation setup: work-item catalog, clause library, templates, AI drafts

export const QuoteItemKind = z.enum(['work', 'material', 'service']);
export const QUOTE_ITEM_KIND_LABELS: Record<z.infer<typeof QuoteItemKind>, string> = { work: 'Work item', material: 'Material', service: 'Service' };
export const QuoteItemInput = z.object({
  name: Text(150),
  kind: QuoteItemKind.default('work'),
  unit: OptText(30),
  calcType: z.enum(['fixed', 'qty_rate']).default('qty_rate'),
  /** Optional: leave empty when the rate is agreed per job. */
  defaultRate: PositiveMoney.nullable().optional(),
  details: OptText(4000),
  /** Clauses added automatically whenever this item is put on a quotation. */
  clauseIds: z.array(Id).max(30).default([]),
  status: RecordStatus.optional(),
});
export type QuoteItemInput = z.input<typeof QuoteItemInput>;
export const QuoteItem = z.object({
  id: Id,
  name: z.string(),
  kind: QuoteItemKind,
  unit: z.string().nullable(),
  calcType: z.enum(['fixed', 'qty_rate']),
  defaultRate: z.string().nullable(),
  details: z.string().nullable(),
  clauseIds: z.array(Id),
  status: RecordStatus,
});
export type QuoteItem = z.infer<typeof QuoteItem>;

export const QuoteClauseInput = z.object({
  section: Text(150),
  title: Text(150),
  /** May use {{rate}}, {{area}}, {{base_value}}, {{total}}, {{valid_until}} and {{company}}. */
  body: Text(5000),
  level: z.union([z.literal(1), z.literal(2)]).default(1),
  style: SectionStyle.default('paragraph'),
  sort: z.number().int().min(0).max(100000).default(0),
  status: RecordStatus.optional(),
});
export type QuoteClauseInput = z.input<typeof QuoteClauseInput>;
export const QuoteClause = z.object({
  id: Id,
  section: z.string(),
  title: z.string(),
  body: z.string(),
  level: z.union([z.literal(1), z.literal(2)]),
  style: SectionStyle,
  sort: z.number(),
  status: RecordStatus,
});
export type QuoteClause = z.infer<typeof QuoteClause>;

export const QuoteTemplateInput = z.object({
  name: Text(120),
  contractType: ContractType,
  defaultRate: PositiveMoney.nullable().optional(),
  baseDescription: OptText(4000),
  validityDays: z.number().int().min(1).max(365).nullable().optional(),
  paymentSchedule: PaymentSchedule.default([]),
  /** Floor names offered on the quotation (Ground floor, First floor, Mumty). */
  floors: z.array(Text(100)).max(20).default([]),
  documentKind: DocumentKind.default('quotation'),
  documentTitle: OptText(300),
  /** Short list of what the rate includes, printed on a quotation (an agreement prints the full scope). */
  includedInRate: OptText(4000),
  /** Items charged separately if required, one per line as "Item | Unit | Rate"; printed on a quotation. */
  extraItems: OptText(4000),
  items: z.array(z.object({ itemId: Id, qty: Qty.nullable().optional() })).max(50).default([]),
  clauseIds: z.array(Id).max(100).default([]),
  status: RecordStatus.optional(),
});
export type QuoteTemplateInput = z.input<typeof QuoteTemplateInput>;
export const QuoteTemplate = z.object({
  id: Id,
  name: z.string(),
  contractType: ContractType,
  defaultRate: z.string().nullable(),
  baseDescription: z.string().nullable(),
  validityDays: z.number().nullable(),
  paymentSchedule: z.array(PaymentMilestone),
  floors: z.array(z.string()),
  documentKind: DocumentKind,
  documentTitle: z.string().nullable(),
  includedInRate: z.string().nullable(),
  extraItems: z.string().nullable(),
  items: z.array(z.object({ itemId: Id, qty: z.string().nullable() })),
  clauseIds: z.array(Id),
  status: RecordStatus,
});
export type QuoteTemplate = z.infer<typeof QuoteTemplate>;

export const QuoteSetup = z.object({ items: z.array(QuoteItem), clauses: z.array(QuoteClause), templates: z.array(QuoteTemplate), aiAvailable: z.boolean() });
export type QuoteSetup = z.infer<typeof QuoteSetup>;

/** Build a quotation draft from a template and/or catalog items. Nothing is saved. */
export const ComposeQuotationInput = z.object({
  templateId: Id.nullable().optional(),
  items: z.array(z.object({ itemId: Id, qty: Qty.nullable().optional() })).max(50).default([]),
  clauseIds: z.array(Id).max(100).default([]),
  coveredArea: Area.nullable().optional(),
  rate: PositiveMoney.nullable().optional(),
});
export type ComposeQuotationInput = z.input<typeof ComposeQuotationInput>;

export const QuotationDraft = z.object({
  contractType: ContractType,
  coveredArea: z.string().nullable(),
  rate: z.string().nullable(),
  baseValue: z.string().nullable(),
  baseDescription: z.string().nullable(),
  services: z.array(ServiceLineInput),
  sections: z.array(QuoteSection),
  paymentSchedule: z.array(PaymentMilestone),
  floors: z.array(z.object({ description: z.string(), area: z.string() })),
  documentKind: DocumentKind,
  documentTitle: z.string().nullable(),
  includedInRate: z.string().nullable(),
  extraItems: z.string().nullable(),
  validUntil: z.string().nullable(),
  templateId: Id.nullable(),
  /** Points the user must check before saving (missing rates, unclear requests …). */
  warnings: z.array(z.string()),
});
export type QuotationDraft = z.infer<typeof QuotationDraft>;

export const AiQuotationInput = z.object({ prompt: z.string().trim().min(10).max(2000) });
export type AiQuotationInput = z.infer<typeof AiQuotationInput>;
export const AiQuotationResult = z.object({ draft: QuotationDraft, summary: z.string() });
export type AiQuotationResult = z.infer<typeof AiQuotationResult>;
