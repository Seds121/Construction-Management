import { Injectable } from '@nestjs/common';
import { ComposeQuotationInput, type QuotationDraft, type QuoteClause, type QuoteItem, type QuoteSetup, type QuoteTemplate, type ServiceLineInput } from '@seds/contracts';
import { quoteClause, quoteItem, quoteItemClause, quoteTemplate, quoteTemplateClause, quoteTemplateItem, type Tx } from '@seds/db';
import { and, asc, count, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { notFound } from '../common/errors';
import { STARTER_CLAUSES, STARTER_ITEMS, STARTER_TEMPLATES } from './quote-starter';

type ComposeInput = z.output<typeof ComposeQuotationInput>;

const addDays = (days: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/**
 * Quotation catalog, clause library and templates. Composing a draft only
 * copies company data into the quotation form; it never invents figures and
 * never computes totals (the domain code does that when the draft is saved).
 */
@Injectable()
export class QuoteSetupService {
  /** Gives a company the starter pack the first time it opens quotation setup. */
  async ensureStarter(tx: Tx, companyId: string) {
    const [i] = await tx.select({ n: count() }).from(quoteItem).where(eq(quoteItem.companyId, companyId));
    const [c] = await tx.select({ n: count() }).from(quoteClause).where(eq(quoteClause.companyId, companyId));
    const [tp] = await tx.select({ n: count() }).from(quoteTemplate).where(eq(quoteTemplate.companyId, companyId));
    if ((i?.n ?? 0) + (c?.n ?? 0) + (tp?.n ?? 0) > 0) return;

    const clauseIds = new Map<string, string>();
    for (const [n, cl] of STARTER_CLAUSES.entries()) {
      const [row] = await tx
        .insert(quoteClause)
        .values({ companyId, section: cl.section, title: cl.title, body: cl.body, sort: (n + 1) * 10 })
        .onConflictDoNothing()
        .returning({ id: quoteClause.id });
      if (row) clauseIds.set(cl.key, row.id);
    }
    const itemIds = new Map<string, string>();
    for (const it of STARTER_ITEMS) {
      const [row] = await tx
        .insert(quoteItem)
        .values({ companyId, name: it.name, kind: it.kind, unit: it.unit, calcType: it.calcType, defaultRate: it.defaultRate, details: it.details })
        .onConflictDoNothing()
        .returning({ id: quoteItem.id });
      if (!row) continue;
      itemIds.set(it.key, row.id);
      const links = (it.clauses ?? []).map((k) => clauseIds.get(k)).filter((x): x is string => !!x);
      if (links.length) await tx.insert(quoteItemClause).values(links.map((clauseId) => ({ companyId, itemId: row.id, clauseId }))).onConflictDoNothing();
    }
    for (const tpl of STARTER_TEMPLATES) {
      const [row] = await tx
        .insert(quoteTemplate)
        .values({
          companyId,
          name: tpl.name,
          contractType: tpl.contractType,
          defaultRate: tpl.defaultRate,
          baseDescription: tpl.baseDescription,
          validityDays: tpl.validityDays,
          paymentSchedule: tpl.paymentSchedule,
        })
        .onConflictDoNothing()
        .returning({ id: quoteTemplate.id });
      if (!row) continue;
      const items = tpl.items.map((x, n) => ({ itemId: itemIds.get(x.key), qty: x.qty ?? null, sort: n })).filter((x): x is { itemId: string; qty: string | null; sort: number } => !!x.itemId);
      if (items.length) await tx.insert(quoteTemplateItem).values(items.map((x) => ({ ...x, companyId, templateId: row.id }))).onConflictDoNothing();
      const clauses = tpl.clauses.map((k, n) => ({ clauseId: clauseIds.get(k), sort: n })).filter((x): x is { clauseId: string; sort: number } => !!x.clauseId);
      if (clauses.length) await tx.insert(quoteTemplateClause).values(clauses.map((x) => ({ ...x, companyId, templateId: row.id }))).onConflictDoNothing();
    }
  }

  async items(tx: Tx, companyId: string): Promise<QuoteItem[]> {
    const rows = await tx.select().from(quoteItem).where(eq(quoteItem.companyId, companyId)).orderBy(asc(quoteItem.kind), asc(quoteItem.name));
    const links = await tx.select().from(quoteItemClause).where(eq(quoteItemClause.companyId, companyId));
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      unit: r.unit,
      calcType: r.calcType,
      defaultRate: r.defaultRate,
      details: r.details,
      clauseIds: links.filter((l) => l.itemId === r.id).map((l) => l.clauseId),
      status: r.status,
    }));
  }

  async clauses(tx: Tx, companyId: string): Promise<QuoteClause[]> {
    const rows = await tx.select().from(quoteClause).where(eq(quoteClause.companyId, companyId)).orderBy(asc(quoteClause.sort), asc(quoteClause.title));
    return rows.map((r) => ({ id: r.id, section: r.section, title: r.title, body: r.body, sort: r.sort, status: r.status }));
  }

  async templates(tx: Tx, companyId: string): Promise<QuoteTemplate[]> {
    const rows = await tx.select().from(quoteTemplate).where(eq(quoteTemplate.companyId, companyId)).orderBy(asc(quoteTemplate.name));
    const items = await tx.select().from(quoteTemplateItem).where(eq(quoteTemplateItem.companyId, companyId)).orderBy(asc(quoteTemplateItem.sort));
    const clauses = await tx.select().from(quoteTemplateClause).where(eq(quoteTemplateClause.companyId, companyId)).orderBy(asc(quoteTemplateClause.sort));
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      contractType: r.contractType,
      defaultRate: r.defaultRate,
      baseDescription: r.baseDescription,
      validityDays: r.validityDays,
      paymentSchedule: r.paymentSchedule,
      items: items.filter((i) => i.templateId === r.id).map((i) => ({ itemId: i.itemId, qty: i.qty })),
      clauseIds: clauses.filter((c) => c.templateId === r.id).map((c) => c.clauseId),
      status: r.status,
    }));
  }

  async setup(tx: Tx, companyId: string, aiAvailable: boolean): Promise<QuoteSetup> {
    await this.ensureStarter(tx, companyId);
    return { items: await this.items(tx, companyId), clauses: await this.clauses(tx, companyId), templates: await this.templates(tx, companyId), aiAvailable };
  }

  async template(tx: Tx, companyId: string, id: string): Promise<QuoteTemplate> {
    const found = (await this.templates(tx, companyId)).find((x) => x.id === id);
    if (!found) throw notFound('Template');
    return found;
  }

  /** Replaces the clauses linked to an item. */
  async setItemClauses(tx: Tx, companyId: string, itemId: string, clauseIds: string[]) {
    await tx.delete(quoteItemClause).where(and(eq(quoteItemClause.companyId, companyId), eq(quoteItemClause.itemId, itemId)));
    const unique = [...new Set(clauseIds)];
    if (unique.length) await tx.insert(quoteItemClause).values(unique.map((clauseId) => ({ companyId, itemId, clauseId })));
  }

  /** Replaces the items and clauses of a template. */
  async setTemplateParts(tx: Tx, companyId: string, templateId: string, items: { itemId: string; qty?: string | null }[], clauseIds: string[]) {
    await tx.delete(quoteTemplateItem).where(and(eq(quoteTemplateItem.companyId, companyId), eq(quoteTemplateItem.templateId, templateId)));
    await tx.delete(quoteTemplateClause).where(and(eq(quoteTemplateClause.companyId, companyId), eq(quoteTemplateClause.templateId, templateId)));
    const seen = new Set<string>();
    const rows = items.filter((i) => (seen.has(i.itemId) ? false : (seen.add(i.itemId), true)));
    if (rows.length) await tx.insert(quoteTemplateItem).values(rows.map((i, n) => ({ companyId, templateId, itemId: i.itemId, qty: i.qty ?? null, sort: n })));
    const unique = [...new Set(clauseIds)];
    if (unique.length) await tx.insert(quoteTemplateClause).values(unique.map((clauseId, n) => ({ companyId, templateId, clauseId, sort: n })));
  }

  /**
   * Builds a quotation draft from a template, catalog items and clauses.
   * Unknown or archived ids are reported as warnings and left out.
   */
  async compose(tx: Tx, companyId: string, input: ComposeInput, extraWarnings: string[] = []): Promise<QuotationDraft> {
    await this.ensureStarter(tx, companyId);
    const warnings = [...extraWarnings];
    const items = new Map((await this.items(tx, companyId)).map((i) => [i.id, i]));
    const clauses = new Map((await this.clauses(tx, companyId)).map((c) => [c.id, c]));
    const template = input.templateId ? await this.template(tx, companyId, input.templateId) : null;
    if (template && template.status !== 'active') warnings.push(`Template "${template.name}" is archived`);

    const picked: { itemId: string; qty: string | null }[] = [];
    for (const it of [...(template?.items ?? []), ...input.items]) {
      const existing = picked.find((p) => p.itemId === it.itemId);
      if (existing) existing.qty = it.qty ?? existing.qty;
      else picked.push({ itemId: it.itemId, qty: it.qty ?? null });
    }
    const services: ServiceLineInput[] = [];
    const clauseOrder: string[] = [...(template?.clauseIds ?? [])];
    for (const p of picked) {
      const item = items.get(p.itemId);
      if (!item || item.status !== 'active') {
        warnings.push('An item that is no longer in the catalog was left out');
        continue;
      }
      const line: ServiceLineInput = { description: item.name, calcType: item.calcType, unit: item.unit, details: item.details };
      if (item.calcType === 'fixed') {
        line.amount = item.defaultRate;
        if (!item.defaultRate) warnings.push(`${item.name}: enter the amount`);
      } else {
        line.qty = p.qty;
        line.rate = item.defaultRate;
        if (!p.qty) warnings.push(`${item.name}: enter the quantity`);
        if (!item.defaultRate) warnings.push(`${item.name}: enter the rate`);
      }
      services.push(line);
      clauseOrder.push(...item.clauseIds);
    }
    clauseOrder.push(...input.clauseIds);

    // Group the chosen clauses into sections, in the order sections first appear.
    const sections: { heading: string; parts: string[] }[] = [];
    const used = new Set<string>();
    for (const id of clauseOrder) {
      if (used.has(id)) continue;
      used.add(id);
      const c = clauses.get(id);
      if (!c || c.status !== 'active') continue;
      let s = sections.find((x) => x.heading === c.section);
      if (!s) sections.push((s = { heading: c.section, parts: [] }));
      s.parts.push(c.body);
    }

    const contractType = template?.contractType ?? (services.length ? 'custom' : 'without_material');
    const isArea = contractType === 'without_material' || contractType === 'with_material';
    const rate = isArea ? (input.rate ?? template?.defaultRate ?? null) : null;
    const coveredArea = isArea ? (input.coveredArea ?? null) : null;
    if (isArea && !coveredArea) warnings.push('Enter the covered area');
    if (isArea && !rate) warnings.push('Enter the rate per sq. ft.');
    if (contractType === 'fixed') warnings.push('Enter the contract price');

    return {
      contractType,
      coveredArea,
      rate,
      baseValue: null,
      baseDescription: template?.baseDescription ?? null,
      services,
      sections: sections.map((s) => ({ heading: s.heading, body: s.parts.join('\n') })),
      paymentSchedule: template?.paymentSchedule ?? [],
      validUntil: template?.validityDays ? addDays(template.validityDays) : null,
      templateId: template?.id ?? null,
      warnings: [...new Set(warnings)],
    };
  }
}

