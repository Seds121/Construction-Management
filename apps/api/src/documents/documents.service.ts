import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import type { CustomerStatement, Expense, Quotation, Receipt, Report, SalaryPayment, SupplierPayment, SupplierStatement, TeamPayment } from '@seds/contracts';
import { company, companyProfile, type Tx } from '@seds/db';
import { type Brand, expenseHtml, quotationHtml, reportHtml, salaryPaymentHtml, receiptHtml, statementHtml, supplierPaymentHtml, supplierStatementHtml, teamPaymentHtml } from '@seds/documents';
import { resolveCompanyTheme } from '@seds/domain';
import { eq } from 'drizzle-orm';
import type { Response } from 'express';
import { type Browser, chromium } from 'playwright-core';
import { CONFIG, type Config } from '../config';
import { AppError } from '../common/errors';
import { StorageService } from '../storage/storage.service';

/**
 * Branded documents. Templates live in @seds/documents; this service fills them
 * with the calling company's own profile and renders PDF with headless Chromium.
 * `?format=html` returns the same document as HTML (preview and printing).
 */
@Injectable()
export class DocumentsService implements OnApplicationShutdown {
  private readonly logger = new Logger('Documents');
  private browser: Promise<Browser> | null = null;

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly storage: StorageService,
  ) {}

  async brand(tx: Tx, companyId: string): Promise<Brand> {
    const [p] = await tx
      .select({
        name: company.name,
        logoKey: companyProfile.logoKey,
        address: companyProfile.address,
        phones: companyProfile.phones,
        email: companyProfile.email,
        bankDetails: companyProfile.bankDetails,
        documentFooter: companyProfile.documentFooter,
        agreementParty: companyProfile.agreementParty,
        signatoryName: companyProfile.signatoryName,
        signatoryCnic: companyProfile.signatoryCnic,
        signatoryPhone: companyProfile.signatoryPhone,
        brandColor: companyProfile.brandColor,
        logoPalette: companyProfile.logoPalette,
        themeSidebarColor: companyProfile.themeSidebarColor,
        themeAccentColor: companyProfile.themeAccentColor,
        themePdf: companyProfile.themePdf,
      })
      .from(company)
      .leftJoin(companyProfile, eq(companyProfile.companyId, company.id))
      .where(eq(company.id, companyId));
    if (!p) throw new Error('Company not visible');
    let logoDataUrl: string | null = null;
    if (p.logoKey) {
      const file = await this.storage.get(p.logoKey);
      if (file) logoDataUrl = `data:${file.contentType};base64,${file.body.toString('base64')}`;
    }
    const { logoKey: _k, brandColor, logoPalette, themeSidebarColor, themeAccentColor, themePdf, ...rest } = p;
    // Company documents use the company theme's main colour when the admin has it on for PDFs.
    const theme =
      (themePdf ?? true)
        ? resolveCompanyTheme({ logoPalette: logoPalette ?? [], brandColor, sidebarColor: themeSidebarColor, accentColor: themeAccentColor })
        : null;
    return { ...rest, phones: rest.phones ?? [], logoDataUrl, themeColor: theme?.primary ?? null };
  }

  quotation = (brand: Brand, q: Quotation) => quotationHtml(brand, q);
  receipt = (brand: Brand, r: Receipt) => receiptHtml(brand, r);
  statement = (brand: Brand, s: CustomerStatement) => statementHtml(brand, s);
  teamPayment = (brand: Brand, p: TeamPayment) => teamPaymentHtml(brand, p);
  supplierPayment = (brand: Brand, p: SupplierPayment) => supplierPaymentHtml(brand, p);
  supplierStatement = (brand: Brand, s: SupplierStatement) => supplierStatementHtml(brand, s);
  expense = (brand: Brand, e: Expense) => expenseHtml(brand, e);
  salaryPayment = (brand: Brand, p: SalaryPayment) => salaryPaymentHtml(brand, p);
  report = (brand: Brand, r: Report) => reportHtml(brand, r);

  private launch(): Promise<Browser> {
    this.browser ??= chromium
      .launch({ executablePath: this.config.PDF_CHROMIUM_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
      .catch((err: unknown) => {
        this.browser = null;
        throw err;
      });
    return this.browser;
  }

  async pdf(html: string, opts: { pageNumbers?: boolean } = {}): Promise<Buffer> {
    let browser: Browser;
    try {
      browser = await this.launch();
    } catch (err) {
      this.logger.error(`PDF renderer unavailable: ${String(err)}`);
      throw new AppError(503, 'internal', 'PDF rendering is not available right now. Use the HTML version and print it.');
    }
    const ctx = await browser.newContext({ javaScriptEnabled: false, offline: true });
    try {
      const page = await ctx.newPage();
      await page.setContent(html, { waitUntil: 'load' });
      if (opts.pageNumbers) {
        return await page.pdf({
          format: 'A4',
          printBackground: true,
          displayHeaderFooter: true,
          headerTemplate: '<span></span>',
          footerTemplate:
            '<div style="width:100%;font-size:8px;font-family:Arial,sans-serif;text-align:center;color:#333">Page <span class="pageNumber"></span> of <span class="totalPages"></span> &nbsp;·&nbsp; Powered by seds.pk · 051-8449970</div>',
          margin: { top: '12mm', bottom: '16mm', left: '14mm', right: '14mm' },
        });
      }
      return await page.pdf({ format: 'A4', printBackground: true, margin: { top: '10mm', bottom: '12mm', left: '8mm', right: '8mm' } });
    } finally {
      await ctx.close();
    }
  }

  /** Sends a document as PDF (default) or HTML. */
  async send(res: Response, format: string | undefined, filename: string, html: string, opts: { pageNumbers?: boolean } = {}) {
    const safe = filename.replace(/[^\w.-]+/g, '-');
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    if (format === 'html') {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.setHeader('content-security-policy', "default-src 'none'; img-src data:; style-src 'unsafe-inline'");
      res.send(html);
      return;
    }
    const pdf = await this.pdf(html, opts);
    res.setHeader('content-type', 'application/pdf');
    res.setHeader('content-disposition', `inline; filename="${safe}.pdf"`);
    res.send(pdf);
  }

  async onApplicationShutdown() {
    const b = await this.browser?.catch(() => null);
    await b?.close();
  }
}
