# SEDS Construction ERP

Cloud, multi-company construction management software. SEDS owns the product; Home Solution is the first company, MZS the second. Each company sees only its own records, with its own logo, users, roles and licensed modules.

This repository is built in five phases (see [Roadmap](#roadmap)). **Phases 1 to 3 are in place:** the multi-company foundation, branding, roles and module access, the ledger core; customers, quotations, contracts, projects and client receipts; and teams, work, team payments, suppliers, purchases, supplier payments, returns and material transfers, on web and mobile.

## Layout

| Path | What it is |
| --- | --- |
| `apps/api` | NestJS API. The only thing that touches the database. Runs every access check. |
| `apps/web` | Next.js web app: SEDS platform console and the company app. Works in phone browsers too. |
| `apps/mobile` | Expo (React Native) app for staff on site: sign-in, recent projects, stage updates, client payments with a receipt photo, PDF sharing. |
| `packages/db` | Drizzle schema, SQL migrations (row-level security, ledger rules), bootstrap and seed scripts. |
| `packages/contracts` | Zod request/response schemas shared by API, web and mobile. |
| `packages/permissions` | Module keys, permission keys, default roles and the `can()` helper. |
| `packages/domain` | Money (decimal.js, never floats) and ledger helpers. |
| `packages/api-client` | Typed API client used by web and mobile. |
| `packages/documents` | Branded HTML templates (quotation, receipt, client statement) rendered to PDF by headless Chrome in the API. |

## How access works

Every request passes, in order: **company active → member active → module enabled → permission held → project scope**. Project scope applies to roles granted a permission "for assigned projects" (Site manager by default): records of other projects answer 404. All checks run on the server; the apps only hide what the server would refuse.

Tenant isolation is enforced twice:

1. The API reads the company from the signed-in session, never from the URL.
2. PostgreSQL row-level security: the API connects as `seds_app`, which only sees rows whose `company_id` matches the transaction's `app.company_id`. A bug in the API cannot leak one company's data to another.

The SEDS console uses a separate `seds_platform` role that can manage companies, licences, logos and users but has **no grants** on business tables, so SEDS manages licences without access to company finances.

## Ledger

Double-entry underneath, simple screens on top. Every posting is balanced (checked in code and again by a deferred database trigger at commit), carries an idempotency key so a double click or mobile retry posts once, and is immutable: corrections are reversals that keep the original visible.

## Sales and projects (phase 2)

- **Value of a quotation or contract** = covered area x rate (or floor-wise areas, or a fixed price) + separate services − discount. The same function in `packages/domain` runs on the server, the web form and the phone.
- **Quotations** are drafts until sent; a revision is a new version that keeps the earlier one. An accepted quotation creates exactly one project.
- **Detailed quotations**: each line has a unit and a full work description; a quotation carries numbered scope/terms sections and a payment schedule (percent of the main work value, amounts computed by the server). The PDF shows a bill of quantities, the total in words (lakh/crore), the payment schedule, the sections and signature blocks. Section text may use `{{rate}}`, `{{area}}`, `{{base_value}}`, `{{total}}`, `{{valid_until}}`, filled from the quotation's own figures.
- **Quotation templates** (Settings > Quotation templates, permission `quotation.setup`): a work-item/material catalog with unit, default rate, description and linked clauses; a terms and conditions library; and templates (contract type, default rate, items, clauses, payment schedule). Each company gets a starter pack the first time it opens them (grey structure labour only / with material, finishing, renovation), worded after the Home Solutions grey structure agreement. Rates not stated there are left empty.
- **AI quotation assistant** (optional): set `ANTHROPIC_API_KEY` on the API and switch it on per company in Company profile. Staff describe the job; Claude only picks templates, items and clauses from that company's own lists, figures are kept only if they appear in the typed description, and the result is an editable draft. Totals are always computed by the domain code. Customer records are not sent.
- **Contracts** keep their original value; dated variations give the revised value. Payment stages are percentages or amounts; a stage becomes due only when staff mark it due, never because the construction stage moved.
- **Client receipts** post Dr company account / Cr customer deposits (not revenue), with customer and project on both lines. Part of a receipt can stay an advance and be applied to stages later. Corrections are reversals.
- **Documents**: quotation, receipt and client statement PDFs carry only the issuing company's branding; the statement is built from a customer-safe query with no costs, team or supplier figures. Set `PDF_CHROMIUM_PATH` to a Chrome or Chromium binary on the server.
- **Teams**: each project assignment keeps its own agreed rate and unit (a new rate is a new assignment). Work posts Dr project team cost / Cr team payable and applies any advance held for that team on that project. A payment settles unpaid work first; any excess stays a team advance, never a second cost or a negative liability.
- **Purchases**: one supplier invoice per delivery to one site, several materials, delivery charges, and anything paid now. Posts Dr project material cost / Cr supplier payable for the total, plus Dr supplier payable / Cr company account for the part paid. Returns credit the original invoice line.
- **Supplier payments** can settle several invoices across sites; the unapplied part is a supplier advance that can be applied to invoices later. Paying never records a new material cost.
- **Transfers** move the original recorded unit cost from one project to another in one linked entry. Quantities shown are recorded quantities (purchased, less returns and transfers), never stock.
- Payables and advances are read from the ledger. After a correction, a reclassification entry keeps an overpayment as an advance rather than a negative payable.

## Expenses, salaries and reports (phase 4)

- **Expenses** are recorded once: company overhead (Dr overhead expense) or a direct cost of one project (Dr project other cost), paid from the company account. Voucher numbers EXP-0001…; categories are seeded per company and editable.
- **Salaries**: employees have a fixed monthly salary with effective-month changes. Generating a month creates one obligation per active employee (Dr salary expense / Cr salaries payable), never two. Payments settle an obligation partly or fully (Dr salaries payable / Cr company account) and can never exceed what is due, so paid salary is never a second expense.
- **Owner funding and withdrawals** move the company account against owner equity; they are not sales income.
- **Reports** (cash ledger, monthly income and expenditure, project costs, completed-project contribution, customer balances, supplier payables, team balances, overheads, salary records) share one table shape and export to PDF, Excel and CSV for roles with `report.export`. Project-scoped users see only their assigned projects. Active projects never show a profit figure.
- **Company dashboard**: period figures follow the date filter (default this month); liabilities and balances are as of today; every card opens the report behind it. The project page shows payments made separately from costs incurred.

## First run

Requirements: Node 22+, pnpm 10, PostgreSQL 16+ (or `docker compose up -d`).

```bash
pnpm install
cp .env.example .env            # then edit the passwords and JWT_SECRET
set -a; source .env; set +a
pnpm db:bootstrap               # creates the 3 database roles and the database (admin connection)
pnpm db:migrate                 # applies migrations as seds_owner
pnpm db:seed                    # creates the first SEDS platform administrator
pnpm build
pnpm --filter @seds/api start   # API on :4000
pnpm --filter @seds/web dev     # web on :3000 (proxies /api/v1 to the API)
```

Sign in at http://localhost:3000 with the platform administrator, create a company with its first administrator and modules, upload its logo, then sign in as that administrator.

Mobile: set `EXPO_PUBLIC_API_URL` to an address your phone can reach (see `apps/mobile/.env.example`), then `pnpm --filter @seds/mobile dev` and open it in Expo Go.

## Run the full stack with Docker

`deploy/` runs everything in containers: PostgreSQL 16, a one-shot setup (roles, database, migrations, first platform administrator), the API (with Chromium for PDFs), the web app, a nightly backup job, and optionally Caddy for HTTPS.

```bash
cp deploy/.env.example deploy/.env     # change every password and JWT_SECRET
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build
```

- Open `http://<this machine>:3000` (or `WEB_PORT`). Over plain http on a LAN keep `COOKIE_SECURE=false`; with a domain set `SITE_ADDRESS`, `COOKIE_SECURE=true` and add `--profile https` so Caddy serves it with a certificate.
- The mobile app talks to the API port (`API_PORT`, default 4000): set `EXPO_PUBLIC_API_URL=http://<this machine>:4000`.
- Re-running `up` is safe: setup re-applies roles and migrations without touching data.
- `node scripts/smoke.mjs <web url> <admin email> <admin password>` checks a running stack end to end with a throwaway company.

## Backups and restore

- The `backup` service runs `scripts/backup.sh` every `BACKUP_INTERVAL_SECONDS` (default daily) into the `backups` volume, checks each archive is readable, and deletes archives older than `BACKUP_RETENTION_DAYS` (default 30). Copy that volume off the server too.
- Restore into a new database, never over the live one: `RESTORE_ADMIN_URL=postgres://postgres:…@host:5432/postgres scripts/restore.sh <file.dump> seds_restore`. It prints the number of unbalanced journal entries, which must be 0, then point `DATABASE_URL`/`DB_NAME` at the restored database.
- Practise a restore once a month (see [docs/pilot.md](docs/pilot.md)).

## Tests

```bash
pnpm test
```

The API tests create a fresh `seds_test` database (override the admin connection with `TEST_DATABASE_URL_ADMIN`) and run the phase 1 gate from the requirements' developer tests, including:

- MZS cannot read Home Solution records by direct URL, and the database hides them from the API role.
- A disabled module answers 404; a suspended company is blocked while its records are kept.
- A data-entry user cannot see profit, manage users or reverse entries.
- SEDS's database role is refused on business tables.
- Opening balance posts once under duplicate and concurrent submissions; reversals keep history and cannot be repeated.
- Every route declares an access rule; every table with `company_id` has row-level security.
- Phase 2: the Rs. 1,400,000 quotation for Home Solution and MZS with separate numbering and branding; revisions keep history; 2,000 sq. ft. x Rs. 600 + Rs. 200,000 = Rs. 1,400,000; one project per accepted quotation; Rs. 1,250,000 received leaves Rs. 3,750,000 and a duplicate receipt posts once; the statement shows Rs. 750,000 received + Rs. 650,000 remaining with no cost data; a stage update changes no balance; site managers are limited to assigned projects; a record cannot point at another company's rows.
- Phase 3: one steel fixer on two plots at different rates with a consolidated ledger (Rs. 324,000 work, Rs. 200,000 paid, Rs. 124,000 balance); advance Rs. 20,000 + 8 t x Rs. 12,000 + Rs. 30,000 keeps cost at Rs. 96,000 with Rs. 46,000 owed; 200 bags x Rs. 1,400 + Rs. 5,000 delivery with Rs. 100,000 paid gives cost Rs. 285,000, cash out Rs. 100,000 and payable Rs. 185,000; Rs. 1,150,000 purchases less Rs. 850,000 paid leaves Rs. 300,000 and a Rs. 100,000 payment leaves Rs. 200,000 with costs unchanged; 50 bags x Rs. 1,400 moves Rs. 70,000 from Plot # 44 to Plot # 50 with the company total unchanged, refuses same-project and cross-company transfers, and reverses as one linked correction.

- Phase 4: Rs. 5,000 fuel reduces the account once, appears in company expenses and in no project; five salaries of Rs. 240,000 with Rs. 180,000 paid leave Rs. 60,000 due, a later Rs. 15,000 settles the partial salary without duplication, and the month's overheads are Rs. 425,000 incurred and Rs. 365,000 cash out; opening Rs. 1,000,000 + receipts Rs. 1,250,000 − supplier Rs. 550,000 − team Rs. 300,000 − expenses Rs. 100,000 = Rs. 1,300,000 with each form replayed and posted once; the completed project gives Rs. 500,000 contribution and 35.71% margin; Plot # 50 shows Rs. 950,000 paid out and Rs. 300,000 net cash flow; dashboard date filters match the ledger; the customer statement carries no internal costs while the project cost report does, both with the company brand.
- Phase 5: simultaneous entries (12 expenses at once, racing salary payments, parallel salary generation, receipts and team payments) never double-post or overpay; duplicate clicks on every money form post once; a failed entry leaves no record and no number gap; invalid amounts are refused; another company's records answer 404 by direct URL; disabled modules and suspended companies are blocked; responses carry security headers and tampered tokens are refused; one company runs through every form with balanced books; a backup restored through the scripts gives identical books with row-level security intact.

CI (GitHub Actions) runs build, typecheck, all tests against Postgres 16, an Android bundle of the mobile app, and builds the Docker images, starts the stack and smoke-tests it (including a PDF and a backup).

## Roadmap

| Phase | Deliverable | Status |
| --- | --- | --- |
| 1 | Multi-company foundation, branding, roles and module access; ledger core; mobile shell | Done |
| 2 | Customers, quotations, contracts, projects, client receipts; first mobile forms | Done |
| 3 | Teams, work measurements, purchases, supplier payments, transfers | Done |
| 4 | Company expenses, salaries, central account, dashboards and exports | Done |
| 5 | End-to-end testing, security checks, Docker deployment and backups; Home Solution pilot, then MZS onboarding | Built; pilot next |

Each phase is done when its requirements' developer-test numbers come out exactly, as automated tests.
