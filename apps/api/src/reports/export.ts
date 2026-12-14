import type { Report } from '@seds/contracts';
import ExcelJS from 'exceljs';

const NUMERIC = new Set(['money', 'number', 'percent']);

function csvCell(v: string | null | undefined) {
  const s = v ?? '';
  // Neutralise spreadsheet formulas in text cells (CSV injection).
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** CSV with a header row and, when present, a totals row. UTF-8 with BOM so Excel reads it correctly. */
export function reportCsv(r: Report): Buffer {
  const lines = [r.columns.map((c) => csvCell(c.label)).join(',')];
  for (const row of [...r.rows, ...(r.totals ? [r.totals] : [])]) lines.push(r.columns.map((c) => csvCell(row[c.key])).join(','));
  return Buffer.from(`﻿${lines.join('\r\n')}\r\n`, 'utf8');
}

/** Excel workbook: the report table with numeric cells, plus its headline figures and notes. */
export async function reportXlsx(r: Report, companyName: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = companyName;
  const ws = wb.addWorksheet(r.title.slice(0, 31).replace(/[\\/?*[\]:]/g, '-'));
  ws.addRow([companyName]).font = { bold: true, size: 13 };
  ws.addRow([r.title]).font = { bold: true, size: 12 };
  ws.addRow([r.subtitle]);
  ws.addRow([]);
  const header = ws.addRow(r.columns.map((c) => c.label));
  header.font = { bold: true };
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F4F8' } };
  });
  const value = (kind: string, v: string | null | undefined) => (v === null || v === undefined || v === '' ? null : NUMERIC.has(kind) ? Number(v) : kind === 'date' ? new Date(`${v}T00:00:00Z`) : v);
  for (const row of r.rows) ws.addRow(r.columns.map((c) => value(c.kind, row[c.key])));
  if (r.totals) ws.addRow(r.columns.map((c) => value(c.kind, r.totals![c.key]))).font = { bold: true };
  r.columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = c.kind === 'text' ? (c.key === 'description' ? 48 : 22) : 16;
    if (c.kind === 'money') col.numFmt = '#,##0.00';
    if (c.kind === 'percent') col.numFmt = '0.00"%"';
    if (c.kind === 'date') col.numFmt = 'dd mmm yyyy';
  });
  if (r.summary.length) {
    const s = wb.addWorksheet('Summary');
    s.addRow([r.title]).font = { bold: true };
    s.addRow([r.subtitle]);
    s.addRow([]);
    for (const item of r.summary) s.addRow([item.label, NUMERIC.has(item.kind) ? Number(item.value) : item.value]);
    s.getColumn(1).width = 36;
    s.getColumn(2).width = 18;
    s.getColumn(2).numFmt = '#,##0.00';
    for (const n of r.notes) s.addRow([n]);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
