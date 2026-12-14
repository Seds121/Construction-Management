/** Month helpers. A month is its first day, YYYY-MM-01. */
export const thisMonth = () => `${new Date().toISOString().slice(0, 7)}-01`;

export function monthEnd(month: string) {
  const d = new Date(`${month}T00:00:00Z`);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
}

export const monthLabel = (month: string) => new Date(`${month}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
