import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { AiQuotationInput, ComposeQuotationInput, QuoteClauseInput, QuoteItemInput, QuoteTemplateInput } from '@seds/contracts';
import { quoteClause, quoteItem, quoteTemplate } from '@seds/db';
import { and, eq } from 'drizzle-orm';
import { Tenant, TenantCtx, type TenantContext } from '../common/access';
import { audit } from '../common/audit';
import { conflict, notFound, parse, pgCode } from '../common/errors';
import { TenantDb } from '../db/db.module';
import { QuoteAiService } from './quote-ai.service';
import { QuoteSetupService } from './quote-setup.service';

const unique = (what: string) => (e: unknown) => {
  if (pgCode(e).code === '23505') throw conflict(`A ${what} with this name already exists`);
  throw e;
};

/** Keeps only the fields the client sent, so defaults do not wipe data on a partial update. */
function sent<T extends object>(body: unknown, parsed: T): Partial<T> {
  const keys = body && typeof body === 'object' ? Object.keys(body) : [];
  return Object.fromEntries(Object.entries(parsed).filter(([k]) => keys.includes(k))) as Partial<T>;
}

/**
 * Quotation setup: the company's work-item catalog, terms and conditions
 * library and templates, plus drafting a quotation from them (by hand or AI).
 */
@Controller('quotation-setup')
export class QuoteSetupController {
  constructor(
    private readonly db: TenantDb,
    private readonly setup: QuoteSetupService,
    private readonly ai: QuoteAiService,
  ) {}

  @Tenant('sales', 'quotation.create')
  @Get()
  get(@TenantCtx() t: TenantContext) {
    return this.db.run(t, async (tx) => this.setup.setup(tx, t.companyId, await this.ai.available(tx, t.companyId)));
  }

  /** A draft for the quotation form; nothing is saved. */
  @Tenant('sales', 'quotation.create')
  @Post('compose')
  @HttpCode(200)
  compose(@TenantCtx() t: TenantContext, @Body() body: unknown) {
    const input = parse(ComposeQuotationInput, body);
    return this.db.run(t, (tx) => this.setup.compose(tx, t.companyId, input));
  }

  /** AI draft from a short description; nothing is saved and nothing is sent to the customer. */
  @Tenant('sales', 'quotation.create')
  @Post('ai-draft')
  @HttpCode(200)
  aiDraft(@TenantCtx() t: TenantContext, @Body() body: unknown) {
    const input = parse(AiQuotationInput, body);
    return this.db.run(t, async (tx) => {
      const result = await this.ai.draft(tx, t.companyId, input.prompt);
      // Record that AI was used, not what was typed (it may hold customer details).
      await audit(tx, t, 'quotation.ai_draft', 'quotation', null, null, { templateId: result.draft.templateId, lines: result.draft.services.length });
      return result;
    });
  }

  // ------------------------------------------------------------------ items

  @Tenant('sales', 'quotation.setup')
  @Post('items')
  createItem(@TenantCtx() t: TenantContext, @Body() body: unknown) {
    const input = parse(QuoteItemInput, body);
    return this.db.run(t, async (tx) => {
      const { clauseIds, status: _s, ...fields } = input;
      const [row] = await tx.insert(quoteItem).values({ companyId: t.companyId, ...fields, defaultRate: fields.defaultRate ?? null }).returning({ id: quoteItem.id }).catch(unique('work item'));
      await this.setup.setItemClauses(tx, t.companyId, row!.id, clauseIds);
      await audit(tx, t, 'quote_item.create', 'quote_item', row!.id, null, input);
      return (await this.setup.items(tx, t.companyId)).find((i) => i.id === row!.id);
    });
  }

  @Tenant('sales', 'quotation.setup')
  @Patch('items/:id')
  updateItem(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = sent(body, parse(QuoteItemInput.partial(), body));
    return this.db.run(t, async (tx) => {
      const { clauseIds, ...fields } = input;
      const [row] = await tx
        .update(quoteItem)
        .set({ ...fields, updatedAt: new Date() })
        .where(and(eq(quoteItem.id, id), eq(quoteItem.companyId, t.companyId)))
        .returning({ id: quoteItem.id })
        .catch(unique('work item'));
      if (!row) throw notFound('Work item');
      if (clauseIds) await this.setup.setItemClauses(tx, t.companyId, id, clauseIds);
      await audit(tx, t, 'quote_item.update', 'quote_item', id, null, input);
      return (await this.setup.items(tx, t.companyId)).find((i) => i.id === id);
    });
  }

  // ---------------------------------------------------------------- clauses

  @Tenant('sales', 'quotation.setup')
  @Post('clauses')
  createClause(@TenantCtx() t: TenantContext, @Body() body: unknown) {
    const input = parse(QuoteClauseInput, body);
    return this.db.run(t, async (tx) => {
      const { status: _s, ...fields } = input;
      const [row] = await tx.insert(quoteClause).values({ companyId: t.companyId, ...fields }).returning().catch(unique('clause'));
      await audit(tx, t, 'quote_clause.create', 'quote_clause', row!.id, null, { section: input.section, title: input.title });
      return row;
    });
  }

  @Tenant('sales', 'quotation.setup')
  @Patch('clauses/:id')
  updateClause(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = sent(body, parse(QuoteClauseInput.partial(), body));
    return this.db.run(t, async (tx) => {
      const [row] = await tx
        .update(quoteClause)
        .set({ ...input, updatedAt: new Date() })
        .where(and(eq(quoteClause.id, id), eq(quoteClause.companyId, t.companyId)))
        .returning()
        .catch(unique('clause'));
      if (!row) throw notFound('Clause');
      await audit(tx, t, 'quote_clause.update', 'quote_clause', id, null, { section: row.section, title: row.title, status: row.status });
      return row;
    });
  }

  // -------------------------------------------------------------- templates

  @Tenant('sales', 'quotation.setup')
  @Post('templates')
  createTemplate(@TenantCtx() t: TenantContext, @Body() body: unknown) {
    const input = parse(QuoteTemplateInput, body);
    return this.db.run(t, async (tx) => {
      const { items, clauseIds, status: _s, ...fields } = input;
      const [row] = await tx
        .insert(quoteTemplate)
        .values({ companyId: t.companyId, ...fields, defaultRate: fields.defaultRate ?? null, baseDescription: fields.baseDescription ?? null, validityDays: fields.validityDays ?? null })
        .returning({ id: quoteTemplate.id })
        .catch(unique('template'));
      await this.setup.setTemplateParts(tx, t.companyId, row!.id, items, clauseIds);
      await audit(tx, t, 'quote_template.create', 'quote_template', row!.id, null, { name: input.name });
      return this.setup.template(tx, t.companyId, row!.id);
    });
  }

  @Tenant('sales', 'quotation.setup')
  @Patch('templates/:id')
  updateTemplate(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = sent(body, parse(QuoteTemplateInput.partial(), body));
    return this.db.run(t, async (tx) => {
      const { items, clauseIds, ...fields } = input;
      const [row] = await tx
        .update(quoteTemplate)
        .set({ ...fields, updatedAt: new Date() })
        .where(and(eq(quoteTemplate.id, id), eq(quoteTemplate.companyId, t.companyId)))
        .returning({ id: quoteTemplate.id })
        .catch(unique('template'));
      if (!row) throw notFound('Template');
      if (items || clauseIds) {
        const current = await this.setup.template(tx, t.companyId, id);
        await this.setup.setTemplateParts(tx, t.companyId, id, items ?? current.items, clauseIds ?? current.clauseIds);
      }
      await audit(tx, t, 'quote_template.update', 'quote_template', id, null, { name: input.name, status: input.status });
      return this.setup.template(tx, t.companyId, id);
    });
  }
}
