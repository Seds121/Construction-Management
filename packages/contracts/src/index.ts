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
  quotationTerms: z.string().nullable(),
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
  quotationTerms: z.string().trim().max(5000).nullable().optional(),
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

export const QuotationInput = z.object({
  customerId: Id,
  location: Text(300),
  ...ValueFields,
  validUntil: IsoDate.nullable().optional(),
  terms: OptText(5000),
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
});
export const Quotation = z.object({
  id: Id,
  number: z.string(),
  version: z.number(),
  supersedesId: Id.nullable(),
  customer: CustomerMinimal,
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
