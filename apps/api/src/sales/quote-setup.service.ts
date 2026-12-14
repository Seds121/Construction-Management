import { Injectable } from '@nestjs/common';
import { ComposeQuotationInput, type QuotationDraft, type QuoteClause, type QuoteItem, type QuoteSetup, type QuoteTemplate, type ServiceLineInput } from '@seds/contracts';
import { companyProfile, quoteClause, quoteItem, quoteItemClause, quoteTemplate, quoteTemplateClause, quoteTemplateItem, type Tx } from '@seds/db';
import { and, asc, count, eq, inArray, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import { notFound } from '../common/errors';
import { STARTER_CLAUSES, STARTER_ITEMS, STARTER_TEMPLATES, STARTER_VERSION, V1_TEMPLATE_NAMES } from './quote-starter';

type ComposeInput = z.output<typeof ComposeQuotationInput>;

const addDays = (days: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** True when a composed draft still holds "[Edit: …]" lines the user must fill in. */
const placeholders = (sections: { parts: string[] }[], schedule: { milestone: string }[]) =>
  sections.some((s) => s.parts.some((p) => p.includes('[Edit:'))) || schedule.some((m) => m.milestone.includes('[Edit:'));

/**
 * Quotation catalog, clause library and templates. Composing a draft only
 * copies company data into the quotation form; it never invents figures and
 * never computes totals (the domain code does that when the draft is saved).
 */
@Injectable()
export class QuoteSetupService {
  /**
   * Gives a company the starter pack the first time it opens quotation setup,
   * and moves companies on an older pack to the current one. Existing clauses,
   * items and templates are never changed; superseded starter templates are archived.
   */
  async ensureStarter(tx: Tx, companyId: string) {
    const [p] = await tx.select({ v: companyProfile.quoteStarterVersion }).from(companyProfile).where(eq(companyProfile.companyId, companyId));
    const version = p?.v ?? 0;
    if (version >= STARTER_VERSION) return;
    if (version >= 2) {
      // Version 3 only adds the "included in the rate" and extra-item lists to the agreement templates.
      for (const tpl of STARTER_TEMPLATES) {
        await tx
          .update(quoteTemplate)
          .set({ includedInRate: tpl.includedInRate, extraItems: tpl.extraItems, updatedAt: new Date() })
          .where(
            and(eq(quoteTemplate.companyId, companyId), eq(quoteTemplate.name, tpl.name), isNull(quoteTemplate.includedInRate), isNull(quoteTemplate.extraItems)),
          );
      }
      await tx.update(companyProfile).set({ quoteStarterVersion: STARTER_VERSION }).where(eq(companyProfile.companyId, companyId));
      return;
    }
    const [i] = await tx.select({ n: count() }).from(quoteItem).where(eq(quoteItem.companyId, companyId));
    const [tp] = await tx.select({ n: count() }).from(quoteTemplate).where(eq(quoteTemplate.companyId, companyId));
    const fresh = (i?.n ?? 0) === 0 && (tp?.n ?? 0) === 0;

    const clauseIds = new Map<string, string>();
    for (const [n, cl] of STARTER_CLAUSES.entries()) {
      const [row] = await tx
        .insert(quoteClause)
        .values({ companyId, section: cl.section, title: cl.title, body: cl.body, level: cl.level ?? 1, style: cl.style ?? 'paragraph', sort: (n + 1) * 10 })
        .onConflictDoNothing()
        .returning({ id: quoteClause.id });
      const id =
        row?.id ??
        (await tx
          .select({ id: quoteClause.id })
          .from(quoteClause)
          .where(and(eq(quoteClause.companyId, companyId), eq(quoteClause.section, cl.section), eq(quoteClause.title, cl.title))))[0]?.id;
      if (id) clauseIds.set(cl.key, id);
    }
    const itemIds = new Map<string, string>();
    if ((i?.n ?? 0) === 0) {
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
          floors: tpl.floors,
          documentKind: tpl.documentKind,
          documentTitle: tpl.documentTitle,
          includedInRate: tpl.includedInRate,
          extraItems: tpl.extraItems,
        })
        .onConflictDoNothing()
        .returning({ id: quoteTemplate.id });
      if (!row) continue;
      const items = tpl.items.map((x, n) => ({ itemId: itemIds.get(x.key), qty: x.qty ?? null, sort: n })).filter((x): x is { itemId: string; qty: string | null; sort: number } => !!x.itemId);
      if (items.length) await tx.insert(quoteTemplateItem).values(items.map((x) => ({ ...x, companyId, templateId: row.id }))).onConflictDoNothing();
      const clauses = tpl.clauses.map((k, n) => ({ clauseId: clauseIds.get(k), sort: n })).filter((x): x is { clauseId: string; sort: number } => !!x.clauseId);
      if (clauses.length) await tx.insert(quoteTemplateClause).values(clauses.map((x) => ({ ...x, companyId, templateId: row.id }))).onConflictDoNothing();
    }
    if (!fresh) {
      await tx
        .update(quoteTemplate)
        .set({ status: 'archived', updatedAt: new Date() })
        .where(and(eq(quoteTemplate.companyId, companyId), inArray(quoteTemplate.name, V1_TEMPLATE_NAMES)));
    }
    await tx
      .insert(companyProfile)
      .values({ companyId, quoteStarterVersion: STARTER_VERSION })
      .onConflictDoUpdate({ target: companyProfile.companyId, set: { quoteStarterVersion: STARTER_VERSION } });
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
    return rows.map((r) => ({ id: r.id, section: r.section, title: r.title, body: r.body, level: r.level === 2 ? 2 : 1, style: r.style, sort: r.sort, status: r.status }));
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
      floors: r.floors,
      documentKind: r.documentKind,
      documentTitle: r.documentTitle,
      includedInRate: r.includedInRate,
      extraItems: r.extraItems,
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
    const sections: { heading: string; level: 1 | 2; style: QuoteClause['style']; parts: string[] }[] = [];
    const used = new Set<string>();
    for (const id of clauseOrder) {
      if (used.has(id)) continue;
      used.add(id);
      const c = clauses.get(id);
      if (!c || c.status !== 'active') continue;
      let s = sections.find((x) => x.heading === c.section);
      if (!s) sections.push((s = { heading: c.section, level: c.level, style: c.style, parts: [] }));
      s.parts.push(c.body);
    }

    const contractType = template?.contractType ?? (services.length ? 'custom' : 'without_material');
    const isArea = contractType === 'without_material' || contractType === 'with_material';
    const rate = isArea ? (input.rate ?? template?.defaultRate ?? null) : null;
    const coveredArea = isArea ? (input.coveredArea ?? null) : null;
    const floors = isArea ? (template?.floors ?? []).map((description) => ({ description, area: '' })) : [];
    if (floors.length) warnings.push('Enter the area of each floor, or clear the floors to quote one covered area');
    else if (isArea && !coveredArea) warnings.push('Enter the covered area');
    if (isArea && !rate) warnings.push('Enter the rate per sq. ft.');
    if (contractType === 'fixed') warnings.push('Enter the contract price');

    return {
      contractType,
      coveredArea,
      rate,
      baseValue: null,
      baseDescription: template?.baseDescription ?? null,
      services,
      sections: sections.map((s) => ({ heading: s.heading, level: s.level, style: s.style, body: s.parts.join('\n') })),
      paymentSchedule: template?.paymentSchedule ?? [],
      floors,
      documentKind: template?.documentKind ?? 'quotation',
      documentTitle: template?.documentTitle ?? null,
      includedInRate: template?.includedInRate ?? null,
      extraItems: template?.extraItems ?? null,
      validUntil: template?.validityDays ? addDays(template.validityDays) : null,
      templateId: template?.id ?? null,
      warnings: [...new Set([...warnings, ...(placeholders(sections, template?.paymentSchedule ?? []) || !!template?.includedInRate?.includes('[Edit:') ? ['Fill in the lines marked [Edit: …] before sending'] : [])])],
    };
  }
}

