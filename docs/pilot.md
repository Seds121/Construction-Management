# Pilot runbook: Home Solution, then MZS

## 1. Server
1. A VPS with Docker (2 vCPU, 4 GB RAM is enough for the pilot) and a domain pointing at it.
2. `cp deploy/.env.example deploy/.env`; set strong passwords, a long random `JWT_SECRET`, `SITE_ADDRESS=erp.example.com`, `PUBLIC_ORIGIN=https://erp.example.com`, `COOKIE_SECURE=true`.
3. `docker compose -f deploy/docker-compose.yml --env-file deploy/.env --profile https up -d --build`
4. Run `node scripts/smoke.mjs https://erp.example.com <admin email> <admin password>`; it must print `smoke ok`.

## 2. Home Solution
1. Sign in as the SEDS platform administrator and change its password.
2. Create the company: name, short code, logo, address and phone for documents, modules (all), and the first company administrator.
3. Sign in as that administrator. Check the seeded catalogs (stages, trades, expense categories) and edit them to match how they work.
4. Record the opening bank balance once (Finance → Opening balance).
5. Add users with roles: owner, accountant, site managers (assign their projects), data entry.
6. Enter one real week in parallel with their current records, then compare cash, payables and customer balances with the reports. Fix differences by reversal, never by editing.

## 3. Daily operation
- Backups run nightly into the `backups` volume. Copy them off the server (for example to R2 or another machine) daily.
- Once a month restore the latest backup into a scratch database with `scripts/restore.sh` and confirm it prints `unbalanced entries: 0`.
- Updates: `git pull`, then the same `up -d --build`; setup applies new migrations.

## 4. MZS onboarding
Once Home Solution has run a full month cleanly, repeat section 2 for MZS. Its numbering, branding and data are separate; Home Solution users cannot see it.
