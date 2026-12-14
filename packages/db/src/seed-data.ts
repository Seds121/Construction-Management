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

/** Seed rows for seed_company_catalog(company, kind, rows); later phases add kinds. */
export const COMPANY_CATALOGS = { stages: DEFAULT_STAGES } as const;
