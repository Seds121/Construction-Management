/**
 * Typed client for the SEDS ERP API, used by the web and mobile apps.
 *
 * Web: baseUrl "" (same origin through the Next.js proxy), tokens live in
 * httpOnly cookies the API sets, so `getAccessToken` is omitted.
 * Mobile: baseUrl is the API origin, tokens are kept in SecureStore and passed
 * through the token callbacks; a 401 triggers one refresh and a retry.
 */
import type {
  UserPrefsInput,
  CompanyDashboard,
  Employee,
  EmployeeInput,
  Expense,
  ExpenseCategory,
  ExpenseCategoryInput,
  ExpenseInput,
  GenerateSalariesInput,
  OwnerTransaction,
  OwnerTransactionInput,
  Report,
  ReportKey,
  SalaryChangeInput,
  SalaryMonth,
  SalaryPayment,
  SalaryPaymentInput,
  UpdateEmployeeInput,
  ApplyAdvanceInput,
  Assignment,
  AssignmentInput,
  CatalogItem,
  CatalogItemInput,
  MaterialPrice,
  Measurement,
  MeasurementInput,
  PaymentMethod,
  Purchase,
  PurchaseInput,
  PurchaseListItem,
  PurchaseReturnInput,
  Supplier,
  SupplierInput,
  SupplierPayment,
  SupplierPaymentInput,
  SupplierStatement,
  Team,
  TeamInput,
  TeamLedger,
  TeamPayment,
  TeamPaymentInput,
  Transfer,
  TransferInput,
  TransferSource,
  UpdateSupplierInput,
  UpdateTeamInput,
  AllocateReceiptInput,
  ApiError,
  Attachment,
  CreateProjectInput,
  Customer,
  CustomerInput,
  CustomerStatement,
  ProjectDetail,
  ProjectListItem,
  ProjectMinimal,
  Quotation,
  QuotationInput,
  QuotationListItem,
  Receipt,
  ReceiptInput,
  SetBudgetInput,
  SetPaymentStagesInput,
  SetProjectStageInput,
  StageTemplate,
  StageTemplateInput,
  UpdateContractInput,
  UpdateCustomerInput,
  UpdateProjectInput,
  VariationInput,
  CompanyProfile,
  CompanyUser,
  CreateCompanyAdminInput,
  CreateCompanyInput,
  CreateUserInput,
  JournalEntry,
  LoginInput,
  LoginResult,
  Me,
  MoneyAccount,
  PlatformActivityPage,
  PlatformActivityQuery,
  PlatformCompany,
  PlatformOverview,
  PlatformSignIn,
  ResetPasswordInput,
  ReverseEntryInput,
  Role,
  RoleInput,
  SetModulesInput,
  SetOpeningBalanceInput,
  TokenPair,
  UpdateCompanyInput,
  UpdateProfileInput,
  UpdateUserInput,
  AiQuotationInput,
  AiQuotationResult,
  ComposeQuotationInput,
  QuotationDraft,
  QuoteClause,
  QuoteClauseInput,
  QuoteItem,
  QuoteItemInput,
  QuoteSetup,
  QuoteTemplate,
  QuoteTemplateInput,
} from '@seds/contracts';

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: ApiError,
  ) {
    super(body.message);
    this.name = 'ApiRequestError';
  }
}

export interface ClientOptions {
  baseUrl: string;
  /** "web" makes the API set httpOnly cookies instead of relying on the bearer header. */
  client: 'web' | 'mobile';
  getAccessToken?: () => Promise<string | null> | string | null;
  getRefreshToken?: () => Promise<string | null> | string | null;
  onTokens?: (tokens: TokenPair) => Promise<void> | void;
  onSignedOut?: () => void;
  fetch?: typeof fetch;
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

/** A random key per form submission so retries never post twice. */
export function newIdempotencyKey(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export interface ReceiptListItem {
  id: string;
  number: string;
  date: string;
  amount: string;
  method: Receipt['method'];
  reference: string | null;
  status: Receipt['status'];
  customer: Receipt['customer'];
  project: Receipt['project'];
}

type Ref = { id: string; code: string; name: string };
export interface TeamPaymentListItem {
  id: string;
  number: string;
  date: string;
  amount: string;
  method: PaymentMethod;
  status: 'posted' | 'reversed';
  workReference: string | null;
  team: Ref;
  project: Ref;
}
export interface SupplierPaymentListItem {
  id: string;
  number: string;
  date: string;
  amount: string;
  method: PaymentMethod;
  reference: string | null;
  status: 'posted' | 'reversed';
  supplier: Ref;
}
export interface PurchaseList extends Paged<PurchaseListItem> {
  totals: { total: string; outstanding: string };
}

export interface ExpenseListItem {
  id: string;
  number: string;
  date: string;
  amount: string;
  method: PaymentMethod;
  description: string;
  allocation: 'company' | 'project';
  status: 'posted' | 'reversed';
  category: { id: string; name: string };
  project: Ref | null;
}
export interface ExpenseList extends Paged<ExpenseListItem> {
  totalAmount: string;
}
export interface SalaryPaymentListItem {
  id: string;
  number: string;
  date: string;
  amount: string;
  method: PaymentMethod;
  status: 'posted' | 'reversed';
  month: string;
  employee: Ref;
}
export interface OwnerTransactionListItem {
  id: string;
  number: string;
  kind: 'deposit' | 'withdrawal';
  date: string;
  amount: string;
  method: PaymentMethod;
  description: string | null;
  status: 'posted' | 'reversed';
}

export interface CustomerDetail extends Customer {
  projects: { id: string; code: string; name: string; status: string }[];
  quotations: { id: string; number: string; version: number; status: string; total: string }[];
}

type Query = Record<string, string | number | boolean | undefined | null>;

/** "?a=1&b=x" from the defined values only. */
export function qs(query?: Query): string {
  if (!query) return '';
  const parts = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

export function createApiClient(opts: ClientOptions) {
  const doFetch = opts.fetch ?? fetch;
  let refreshing: Promise<boolean> | null = null;

  async function raw(method: Method, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const h: Record<string, string> = { 'x-client': opts.client, 'x-requested-with': 'seds', ...headers };
    const token = await opts.getAccessToken?.();
    if (token) h.authorization = `Bearer ${token}`;
    let payload: BodyInit | undefined;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) {
      h['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    return doFetch(`${opts.baseUrl}/api/v1${path}`, {
      method,
      headers: h,
      body: payload,
      credentials: 'include',
    });
  }

  async function refresh(): Promise<boolean> {
    if (!refreshing) {
      refreshing = (async () => {
        const refreshToken = (await opts.getRefreshToken?.()) ?? undefined;
        const res = await raw('POST', '/auth/refresh', { refreshToken });
        if (!res.ok) return false;
        const tokens = (await res.json()) as TokenPair;
        await opts.onTokens?.(tokens);
        return true;
      })().finally(() => {
        refreshing = null;
      });
    }
    return refreshing;
  }

  async function request<T>(method: Method, path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
    let res = await raw(method, path, body, headers);
    if (res.status === 401 && !path.startsWith('/auth/')) {
      if (await refresh()) res = await raw(method, path, body, headers);
    }
    if (res.status === 401 && !path.startsWith('/auth/login')) opts.onSignedOut?.();
    if (!res.ok) {
      let err: ApiError;
      try {
        err = (await res.json()) as ApiError;
      } catch {
        err = { code: 'internal', message: `Request failed (${res.status})` };
      }
      throw new ApiRequestError(res.status, err);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  const get = <T>(path: string) => request<T>('GET', path);
  const post = <T>(path: string, body?: unknown, headers?: Record<string, string>) => request<T>('POST', path, body, headers);
  const patch = <T>(path: string, body?: unknown) => request<T>('PATCH', path, body);
  const put = <T>(path: string, body?: unknown) => request<T>('PUT', path, body);

  const idem = (key: string) => ({ 'idempotency-key': key });

  return {
    request,
    /** Absolute or same-origin URL of an API path, for links to generated documents. */
    url: (path: string) => `${opts.baseUrl}/api/v1${path}`,
    auth: {
      login: async (input: LoginInput) => {
        const result = await post<LoginResult>('/auth/login', input);
        await opts.onTokens?.(result);
        return result;
      },
      logout: async () => {
        const refreshToken = (await opts.getRefreshToken?.()) ?? undefined;
        await post<void>('/auth/logout', { refreshToken });
      },
      switchCompany: async (companyId: string) => {
        const result = await post<LoginResult>('/auth/switch-company', { companyId });
        await opts.onTokens?.(result);
        return result;
      },
      me: () => get<Me>('/me'),
      /** The user's own welcome-screen and tour choices; returns the refreshed profile. */
      updatePrefs: (input: UserPrefsInput) => post<Me>('/me/prefs', input),
    },
    platform: {
      overview: () => get<PlatformOverview>('/platform/overview'),
      activity: (q: Partial<PlatformActivityQuery> = {}) => get<PlatformActivityPage>(`/platform/activity${qs(q)}`),
      signIns: () => get<PlatformSignIn[]>('/platform/sign-ins'),
      listCompanies: () => get<PlatformCompany[]>('/platform/companies'),
      getCompany: (id: string) => get<PlatformCompany>(`/platform/companies/${id}`),
      createCompany: (input: CreateCompanyInput) => post<PlatformCompany>('/platform/companies', input),
      updateCompany: (id: string, input: UpdateCompanyInput) => patch<PlatformCompany>(`/platform/companies/${id}`, input),
      setModules: (id: string, input: SetModulesInput) => put<PlatformCompany>(`/platform/companies/${id}/modules`, input),
      uploadLogo: (id: string, file: Blob, filename = 'logo') => {
        const fd = new FormData();
        fd.append('file', file, filename);
        return post<PlatformCompany>(`/platform/companies/${id}/logo`, fd);
      },
      createAdmin: (id: string, input: CreateCompanyAdminInput) => post<PlatformCompany>(`/platform/companies/${id}/admin`, input),
      resetAdminPassword: (id: string, userId: string, input: ResetPasswordInput) =>
        post<void>(`/platform/companies/${id}/admin/${userId}/password`, input),
    },
    company: {
      profile: () => get<CompanyProfile>('/company/profile'),
      updateProfile: (input: UpdateProfileInput) => patch<CompanyProfile>('/company/profile', input),
      uploadLogo: (file: Blob, filename = 'logo') => {
        const fd = new FormData();
        fd.append('file', file, filename);
        return post<CompanyProfile>('/company/logo', fd);
      },
      /** Reads the logo's colours again and drops colour overrides. */
      resetTheme: () => post<CompanyProfile>('/company/theme/reset'),
    },
    users: {
      list: () => get<CompanyUser[]>('/users'),
      get: (id: string) => get<CompanyUser>(`/users/${id}`),
      create: (input: CreateUserInput) => post<CompanyUser>('/users', input),
      update: (id: string, input: UpdateUserInput) => patch<CompanyUser>(`/users/${id}`, input),
      projects: (id: string) => get<{ projectIds: string[] }>(`/users/${id}/projects`),
      setProjects: (id: string, projectIds: string[]) => put<{ projectIds: string[] }>(`/users/${id}/projects`, { projectIds }),
    },
    roles: {
      list: () => get<Role[]>('/roles'),
      create: (input: RoleInput) => post<Role>('/roles', input),
      update: (id: string, input: RoleInput) => patch<Role>(`/roles/${id}`, input),
    },
    attachments: {
      upload: (file: Blob, filename: string) => {
        const fd = new FormData();
        fd.append('file', file, filename);
        return post<Attachment>('/attachments', fd);
      },
      get: (id: string) => get<Attachment>(`/attachments/${id}`),
    },
    customers: {
      list: (q?: Query) => get<Paged<Customer>>(`/customers${qs(q)}`),
      get: (id: string) => get<CustomerDetail>(`/customers/${id}`),
      create: (input: CustomerInput) => post<Customer>('/customers', input),
      update: (id: string, input: UpdateCustomerInput) => patch<Customer>(`/customers/${id}`, input),
      statement: (id: string, projectId?: string) => get<CustomerStatement>(`/customers/${id}/statement${qs({ projectId })}`),
      statementPath: (id: string, projectId: string, format?: 'html') => `/customers/${id}/statement/document${qs({ projectId, format })}`,
    },
    quotations: {
      list: (q?: Query) => get<Paged<QuotationListItem>>(`/quotations${qs(q)}`),
      get: (id: string) => get<Quotation>(`/quotations/${id}`),
      create: (input: QuotationInput) => post<Quotation>('/quotations', input),
      update: (id: string, input: QuotationInput) => patch<Quotation>(`/quotations/${id}`, input),
      revise: (id: string) => post<Quotation>(`/quotations/${id}/revise`),
      send: (id: string) => post<Quotation>(`/quotations/${id}/send`),
      accept: (id: string) => post<Quotation>(`/quotations/${id}/accept`),
      decline: (id: string) => post<Quotation>(`/quotations/${id}/decline`),
      documentPath: (id: string, format?: 'html') => `/quotations/${id}/document${qs({ format })}`,
    },
    quotationSetup: {
      get: () => get<QuoteSetup>('/quotation-setup'),
      compose: (input: ComposeQuotationInput) => post<QuotationDraft>('/quotation-setup/compose', input),
      aiDraft: (input: AiQuotationInput) => post<AiQuotationResult>('/quotation-setup/ai-draft', input),
      createItem: (input: QuoteItemInput) => post<QuoteItem>('/quotation-setup/items', input),
      updateItem: (id: string, input: Partial<QuoteItemInput>) => patch<QuoteItem>(`/quotation-setup/items/${id}`, input),
      createClause: (input: QuoteClauseInput) => post<QuoteClause>('/quotation-setup/clauses', input),
      updateClause: (id: string, input: Partial<QuoteClauseInput>) => patch<QuoteClause>(`/quotation-setup/clauses/${id}`, input),
      createTemplate: (input: QuoteTemplateInput) => post<QuoteTemplate>('/quotation-setup/templates', input),
      updateTemplate: (id: string, input: Partial<QuoteTemplateInput>) => patch<QuoteTemplate>(`/quotation-setup/templates/${id}`, input),
    },
    projects: {
      options: (q?: Query) => get<ProjectMinimal[]>(`/projects/options${qs(q)}`),
      list: (q?: Query) => get<Paged<ProjectListItem>>(`/projects${qs(q)}`),
      get: (id: string) => get<ProjectDetail>(`/projects/${id}`),
      create: (input: CreateProjectInput) => post<ProjectDetail>('/projects', input),
      update: (id: string, input: UpdateProjectInput) => patch<ProjectDetail>(`/projects/${id}`, input),
      setStage: (id: string, input: SetProjectStageInput) => post<ProjectDetail>(`/projects/${id}/stage`, input),
      paymentStages: (id: string) => get<{ id: string; name: string; sequence: number }[]>(`/projects/${id}/payment-stages`),
      setBudget: (id: string, input: SetBudgetInput) => put<ProjectDetail>(`/projects/${id}/budget`, input),
      stages: () => get<StageTemplate[]>('/stages'),
      addStage: (input: StageTemplateInput) => post<StageTemplate>('/stages', input),
      updateStage: (id: string, input: Partial<StageTemplateInput>) => patch<StageTemplate>(`/stages/${id}`, input),
    },
    contracts: {
      update: (id: string, input: UpdateContractInput) => patch<ProjectDetail>(`/contracts/${id}`, input),
      addVariation: (id: string, input: VariationInput) => post<ProjectDetail>(`/contracts/${id}/variations`, input),
      setPaymentStages: (id: string, input: SetPaymentStagesInput) => put<ProjectDetail>(`/contracts/${id}/payment-stages`, input),
      markDue: (stageId: string, due = true) => post<ProjectDetail>(`/payment-stages/${stageId}/mark-due`, { due }),
    },
    receipts: {
      list: (q?: Query) => get<Paged<ReceiptListItem>>(`/receipts${qs(q)}`),
      get: (id: string) => get<Receipt>(`/receipts/${id}`),
      create: (input: ReceiptInput, idempotencyKey: string) => post<Receipt>('/receipts', input, idem(idempotencyKey)),
      allocate: (id: string, input: AllocateReceiptInput) => post<Receipt>(`/receipts/${id}/allocate`, input),
      reverse: (id: string, input: ReverseEntryInput, idempotencyKey: string) => post<Receipt>(`/receipts/${id}/reverse`, input, idem(idempotencyKey)),
      documentPath: (id: string, format?: 'html') => `/receipts/${id}/document${qs({ format })}`,
    },
    teams: {
      trades: () => get<CatalogItem[]>('/trade-categories'),
      addTrade: (input: CatalogItemInput) => post<CatalogItem>('/trade-categories', input),
      updateTrade: (id: string, input: Partial<CatalogItemInput>) => patch<CatalogItem>(`/trade-categories/${id}`, input),
      list: (q?: Query) => get<Paged<Team>>(`/teams${qs(q)}`),
      get: (id: string) => get<Team>(`/teams/${id}`),
      create: (input: TeamInput) => post<Team>('/teams', input),
      update: (id: string, input: UpdateTeamInput) => patch<Team>(`/teams/${id}`, input),
      ledger: (id: string) => get<TeamLedger>(`/teams/${id}/ledger`),
      assignments: (q?: Query) => get<Assignment[]>(`/assignments${qs(q)}`),
      assign: (input: AssignmentInput) => post<Assignment>('/assignments', input),
      updateAssignment: (id: string, input: { status?: 'active' | 'closed'; scope?: string | null; estimatedQty?: string | null }) => patch<Assignment>(`/assignments/${id}`, input),
      work: (q?: Query) => get<Measurement[]>(`/work-measurements${qs(q)}`),
      addWork: (input: MeasurementInput, idempotencyKey: string) => post<Measurement>('/work-measurements', input, idem(idempotencyKey)),
      reverseWork: (id: string, input: ReverseEntryInput, idempotencyKey: string) => post<Measurement>(`/work-measurements/${id}/reverse`, input, idem(idempotencyKey)),
      payments: (q?: Query) => get<Paged<TeamPaymentListItem>>(`/team-payments${qs(q)}`),
      payment: (id: string) => get<TeamPayment>(`/team-payments/${id}`),
      pay: (input: TeamPaymentInput, idempotencyKey: string) => post<TeamPayment>('/team-payments', input, idem(idempotencyKey)),
      reversePayment: (id: string, input: ReverseEntryInput, idempotencyKey: string) => post<TeamPayment>(`/team-payments/${id}/reverse`, input, idem(idempotencyKey)),
      paymentDocumentPath: (id: string, format?: 'html') => `/team-payments/${id}/document${qs({ format })}`,
    },
    suppliers: {
      materials: () => get<CatalogItem[]>('/materials'),
      addMaterial: (input: CatalogItemInput) => post<CatalogItem>('/materials', input),
      updateMaterial: (id: string, input: Partial<CatalogItemInput>) => patch<CatalogItem>(`/materials/${id}`, input),
      prices: (materialId: string, q?: Query) => get<MaterialPrice[]>(`/materials/${materialId}/prices${qs(q)}`),
      list: (q?: Query) => get<Paged<Supplier>>(`/suppliers${qs(q)}`),
      get: (id: string) => get<Supplier>(`/suppliers/${id}`),
      create: (input: SupplierInput) => post<Supplier>('/suppliers', input),
      update: (id: string, input: UpdateSupplierInput) => patch<Supplier>(`/suppliers/${id}`, input),
      statement: (id: string, q?: Query) => get<SupplierStatement>(`/suppliers/${id}/statement${qs(q)}`),
      statementPath: (id: string, q?: Query) => `/suppliers/${id}/statement/document${qs(q)}`,
    },
    purchases: {
      list: (q?: Query) => get<PurchaseList>(`/purchases${qs(q)}`),
      get: (id: string) => get<Purchase>(`/purchases/${id}`),
      create: (input: PurchaseInput, idempotencyKey: string) => post<Purchase>('/purchases', input, idem(idempotencyKey)),
      reverse: (id: string, input: ReverseEntryInput, idempotencyKey: string) => post<Purchase>(`/purchases/${id}/reverse`, input, idem(idempotencyKey)),
      addReturn: (input: PurchaseReturnInput, idempotencyKey: string) => post<Purchase>('/purchase-returns', input, idem(idempotencyKey)),
      reverseReturn: (id: string, input: ReverseEntryInput, idempotencyKey: string) => post<Purchase>(`/purchase-returns/${id}/reverse`, input, idem(idempotencyKey)),
    },
    supplierPayments: {
      list: (q?: Query) => get<Paged<SupplierPaymentListItem>>(`/supplier-payments${qs(q)}`),
      get: (id: string) => get<SupplierPayment>(`/supplier-payments/${id}`),
      create: (input: SupplierPaymentInput, idempotencyKey: string) => post<SupplierPayment>('/supplier-payments', input, idem(idempotencyKey)),
      apply: (id: string, input: ApplyAdvanceInput, idempotencyKey: string) => post<SupplierPayment>(`/supplier-payments/${id}/apply`, input, idem(idempotencyKey)),
      reverse: (id: string, input: ReverseEntryInput, idempotencyKey: string) => post<SupplierPayment>(`/supplier-payments/${id}/reverse`, input, idem(idempotencyKey)),
      documentPath: (id: string, format?: 'html') => `/supplier-payments/${id}/document${qs({ format })}`,
    },
    transfers: {
      sources: (projectId: string) => get<TransferSource[]>(`/projects/${projectId}/transfer-sources`),
      list: (q?: Query) => get<Paged<Transfer>>(`/transfers${qs(q)}`),
      get: (id: string) => get<Transfer>(`/transfers/${id}`),
      create: (input: TransferInput, idempotencyKey: string) => post<Transfer>('/transfers', input, idem(idempotencyKey)),
      reverse: (id: string, input: ReverseEntryInput, idempotencyKey: string) => post<Transfer>(`/transfers/${id}/reverse`, input, idem(idempotencyKey)),
    },
    expenses: {
      categories: () => get<ExpenseCategory[]>('/expense-categories'),
      createCategory: (input: ExpenseCategoryInput) => post<ExpenseCategory>('/expense-categories', input),
      updateCategory: (id: string, input: Partial<ExpenseCategoryInput>) => patch<ExpenseCategory>(`/expense-categories/${id}`, input),
      list: (q?: Query) => get<ExpenseList>(`/expenses${qs(q)}`),
      get: (id: string) => get<Expense>(`/expenses/${id}`),
      create: (input: ExpenseInput, idempotencyKey: string) => post<Expense>('/expenses', input, idem(idempotencyKey)),
      reverse: (id: string, input: ReverseEntryInput, idempotencyKey: string) => post<Expense>(`/expenses/${id}/reverse`, input, idem(idempotencyKey)),
      documentPath: (id: string, format?: 'html') => `/expenses/${id}/document${qs({ format })}`,
    },
    salaries: {
      employees: (q?: Query) => get<Employee[]>(`/employees${qs(q)}`),
      employee: (id: string) => get<Employee>(`/employees/${id}`),
      createEmployee: (input: EmployeeInput) => post<Employee>('/employees', input),
      updateEmployee: (id: string, input: UpdateEmployeeInput) => patch<Employee>(`/employees/${id}`, input),
      changeSalary: (id: string, input: SalaryChangeInput) => post<Employee>(`/employees/${id}/salary`, input),
      month: (month?: string) => get<SalaryMonth>(`/salaries${qs({ month })}`),
      generate: (input: GenerateSalariesInput, idempotencyKey: string) => post<SalaryMonth & { created: number }>('/salaries/generate', input, idem(idempotencyKey)),
      reverseRecord: (id: string, input: ReverseEntryInput, idempotencyKey: string) => post<SalaryMonth>(`/salaries/${id}/reverse`, input, idem(idempotencyKey)),
      payments: (q?: Query) => get<Paged<SalaryPaymentListItem>>(`/salary-payments${qs(q)}`),
      payment: (id: string) => get<SalaryPayment>(`/salary-payments/${id}`),
      pay: (input: SalaryPaymentInput, idempotencyKey: string) => post<SalaryPayment>('/salary-payments', input, idem(idempotencyKey)),
      reversePayment: (id: string, input: ReverseEntryInput, idempotencyKey: string) => post<SalaryPayment>(`/salary-payments/${id}/reverse`, input, idem(idempotencyKey)),
      paymentDocumentPath: (id: string, format?: 'html') => `/salary-payments/${id}/document${qs({ format })}`,
    },
    owner: {
      list: (q?: Query) => get<Paged<OwnerTransactionListItem>>(`/owner-transactions${qs(q)}`),
      get: (id: string) => get<OwnerTransaction>(`/owner-transactions/${id}`),
      create: (input: OwnerTransactionInput, idempotencyKey: string) => post<OwnerTransaction>('/owner-transactions', input, idem(idempotencyKey)),
      reverse: (id: string, input: ReverseEntryInput, idempotencyKey: string) => post<OwnerTransaction>(`/owner-transactions/${id}/reverse`, input, idem(idempotencyKey)),
    },
    reports: {
      available: () => get<{ key: ReportKey; export: boolean }[]>('/reports'),
      get: (key: ReportKey, q?: Query) => get<Report>(`/reports/${key}${qs(q)}`),
      exportPath: (key: ReportKey, format: 'pdf' | 'xlsx' | 'csv' | 'html', q?: Query) => `/reports/${key}${qs({ ...q, format })}`,
      companyDashboard: (q?: Query) => get<CompanyDashboard>(`/dashboard/company${qs(q)}`),
    },
    finance: {
      accounts: () => get<MoneyAccount[]>('/accounts'),
      setOpeningBalance: (id: string, input: SetOpeningBalanceInput, idempotencyKey: string) =>
        post<JournalEntry>(`/accounts/${id}/opening-balance`, input, { 'idempotency-key': idempotencyKey }),
      entry: (id: string) => get<JournalEntry>(`/entries/${id}`),
      reverse: (id: string, input: ReverseEntryInput, idempotencyKey: string) =>
        post<JournalEntry>(`/entries/${id}/reverse`, input, { 'idempotency-key': idempotencyKey }),
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
