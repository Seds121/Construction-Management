/** Data every new company starts with. Passed to provision_company() as JSON. */

export const CHART_OF_ACCOUNTS = [
  { code: '1000', name: 'Company account', type: 'asset', systemKey: 'cash' },
  { code: '1200', name: 'Supplier advances', type: 'asset', systemKey: 'supplier_advances' },
  { code: '1210', name: 'Team advances', type: 'asset', systemKey: 'team_advances' },
  { code: '2000', name: 'Supplier payable', type: 'liability', systemKey: 'supplier_payable' },
  { code: '2100', name: 'Team payable', type: 'liability', systemKey: 'team_payable' },
  { code: '2200', name: 'Salaries payable', type: 'liability', systemKey: 'salaries_payable' },
  { code: '2300', name: 'Customer deposits', type: 'liability', systemKey: 'customer_deposits' },
  { code: '3000', name: 'Opening balance equity', type: 'equity', systemKey: 'opening_equity' },
  { code: '3100', name: 'Owner equity', type: 'equity', systemKey: 'owner_equity' },
  { code: '4000', name: 'Contract revenue', type: 'income', systemKey: 'contract_revenue' },
  { code: '5000', name: 'Project material cost', type: 'expense', systemKey: 'project_material_cost' },
  { code: '5100', name: 'Project team cost', type: 'expense', systemKey: 'project_team_cost' },
  { code: '5200', name: 'Project other cost', type: 'expense', systemKey: 'project_other_cost' },
  { code: '6000', name: 'Overhead expense', type: 'expense', systemKey: 'overhead_expense' },
  { code: '6100', name: 'Salary expense', type: 'expense', systemKey: 'salary_expense' },
] as const;

export type LedgerSystemKey = (typeof CHART_OF_ACCOUNTS)[number]['systemKey'];

/** Accounts whose balance grows with debits. */
export const DEBIT_NORMAL_TYPES = ['asset', 'expense'] as const;

export const DOCUMENT_SEQUENCES = [
  { docType: 'customer', prefix: 'CUS', padding: 3 },
  { docType: 'quotation', prefix: 'QUO', padding: 4 },
  { docType: 'project', prefix: 'PRJ', padding: 3 },
  { docType: 'receipt', prefix: 'RCP', padding: 4 },
  { docType: 'team', prefix: 'TEAM', padding: 3 },
  { docType: 'team_payment', prefix: 'TPV', padding: 4 },
  { docType: 'supplier', prefix: 'SUP', padding: 3 },
  { docType: 'purchase', prefix: 'PUR', padding: 4 },
  { docType: 'supplier_payment', prefix: 'SPV', padding: 4 },
  { docType: 'transfer', prefix: 'TRF', padding: 4 },
  { docType: 'expense', prefix: 'EXP', padding: 4 },
  { docType: 'employee', prefix: 'EMP', padding: 3 },
  { docType: 'salary_payment', prefix: 'SAL', padding: 4 },
  { docType: 'owner_transaction', prefix: 'OWN', padding: 4 },
  { docType: 'journal', prefix: 'JE', padding: 5 },
] as const;

export type DocType = (typeof DOCUMENT_SEQUENCES)[number]['docType'];

/** Default project stages from the requirements; each company can rename, reorder or add. */
export const DEFAULT_STAGES = [
  'Excavation',
  'Compaction',
  'Foundation',
  'DPC',
  'Ground-floor structure',
  'Ground-floor roof',
  'First-floor structure',
  'First-floor roof',
  'Brickwork',
  'Plaster',
  'Finishing',
  'Completed',
].map((name, i) => ({ name, sequence: (i + 1) * 10 }));

/** Trades from the requirements (07A) with their usual units; customizable per company. */
export const DEFAULT_TRADES = [
  { name: 'Steel fixing', defaultUnit: 'tonne' },
  { name: 'Shuttering', defaultUnit: 'sq_ft' },
  { name: 'Brickwork / Chunai', defaultUnit: 'sq_ft' },
  { name: 'Machinery', defaultUnit: 'fixed' },
  { name: 'Excavation / compaction', defaultUnit: 'fixed' },
  { name: 'Concrete / mixer', defaultUnit: 'cu_ft' },
  { name: 'Plaster', defaultUnit: 'sq_ft' },
  { name: 'Electrical / plumbing', defaultUnit: 'fixed' },
  { name: 'Water boring', defaultUnit: 'running_ft' },
  { name: 'General labour', defaultUnit: 'day' },
];

/** Materials from the requirements (08A) with suggested units. */
export const DEFAULT_MATERIALS = [
  { name: 'Cement', defaultUnit: 'bag' },
  { name: 'Steel / Saria', defaultUnit: 'tonne' },
  { name: 'Sand / Rait', defaultUnit: 'cu_ft' },
  { name: 'Crush / Bajri', defaultUnit: 'cu_ft' },
  { name: 'Bricks / blocks', defaultUnit: 'qty' },
  { name: 'Binding wire', defaultUnit: 'kg' },
  { name: 'Electrical items', defaultUnit: 'qty' },
  { name: 'Plumbing items', defaultUnit: 'qty' },
  { name: 'Tiles / marble', defaultUnit: 'sq_ft' },
];

/** Expense categories from the requirements (10A); salaries have their own records. */
export const DEFAULT_EXPENSE_CATEGORIES = [
  'Office rent',
  'Utilities',
  'Communication',
  'Fuel / transport',
  'Office / marketing',
  'Daily expenses',
  'Miscellaneous',
].map((name) => ({ name }));

/** Seed rows for seed_company_catalog(company, kind, rows); later phases add kinds. */
export const COMPANY_CATALOGS = { stages: DEFAULT_STAGES, trades: DEFAULT_TRADES, materials: DEFAULT_MATERIALS, expense_categories: DEFAULT_EXPENSE_CATEGORIES } as const;
