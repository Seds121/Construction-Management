// Smoke test of a running stack through the web app's address:
//   node scripts/smoke.mjs http://localhost:3000 admin@seds.example 'admin-password'
// Creates a throwaway company, records an expense, reads the dashboard and renders a PDF voucher.
const [base, adminEmail, adminPassword] = process.argv.slice(2);
if (!base || !adminEmail || !adminPassword) throw new Error('usage: smoke.mjs <web url> <admin email> <admin password>');
async function call(method, path, token, body, key) {
  const h = { 'content-type': 'application/json', 'x-client': 'mobile' };
  if (token) h.authorization = `Bearer ${token}`;
  if (key) h['idempotency-key'] = key;
  const r = await fetch(`${base}/api/v1${path}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${await r.text()}`);
  return r.headers.get('content-type')?.includes('json') ? r.json() : r;
}
const tag = Date.now().toString(36);
const admin = (await call('POST', '/auth/login', null, { identifier: adminEmail, password: adminPassword })).accessToken;
const modules = ['projects', 'sales', 'teams', 'purchasing', 'transfers', 'expenses', 'finance', 'documents'];
const email = `smoke-${tag}@example.test`;
const co = await call('POST', '/platform/companies', admin, { name: `Smoke ${tag}`, address: 'Test', phones: ['0300-0000000'], modules, admin: { name: 'Smoke owner', email, password: 'smoke-password-1' } });
const owner = (await call('POST', '/auth/login', null, { identifier: email, password: 'smoke-password-1' })).accessToken;
const cats = await call('GET', '/expense-categories', owner);
const e = await call('POST', '/expenses', owner, { categoryId: cats[0].id, amount: '5000', method: 'cash', date: new Date().toISOString().slice(0, 10), description: 'Smoke test', allocation: 'company' }, crypto.randomUUID());
const d = await call('GET', '/dashboard/company', owner);
if (d.cashBalance !== '-5000.00') throw new Error(`unexpected balance ${d.cashBalance}`);
const pdf = await call('GET', `/expenses/${e.id}/document`, owner);
const bytes = Buffer.from(await pdf.arrayBuffer());
if (!bytes.subarray(0, 4).toString().startsWith('%PDF')) throw new Error('voucher is not a PDF');
// Leave no trace: suspend the throwaway company.
await call('PATCH', `/platform/companies/${co.id}`, admin, { status: 'suspended' });
console.log(`smoke ok: ${co.code} ${e.number}, PDF ${bytes.length} bytes`);
