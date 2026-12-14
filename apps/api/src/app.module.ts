import { type DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AccessGuard } from './auth/access.guard';
import { AccessLoader } from './auth/access-loader.service';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { PasswordService, TokensService } from './auth/tokens.service';
import { ErrorFilter } from './common/errors';
import { CompanyController } from './company/company.controller';
import { CONFIG, type Config } from './config';
import { DbModule } from './db/db.module';
import { FinanceController } from './finance/finance.controller';
import { PostingService } from './finance/posting.service';
import { PlatformController } from './platform/platform.controller';
import { PlatformInsightsController } from './platform/platform-insights.controller';
import { PlatformInsightsService } from './platform/platform-insights.service';
import { PlatformService } from './platform/platform.service';
import { RolesController } from './roles/roles.controller';
import { FilesController } from './storage/files.controller';
import { StorageService } from './storage/storage.service';
import { UsersController } from './users/users.controller';
import { AttachmentsController } from './attachments/attachments';
import { DocumentsService } from './documents/documents.service';
import { CustomersController } from './sales/customers.controller';
import { ProjectsController } from './sales/projects.controller';
import { ProjectsService } from './sales/projects.service';
import { QuotationsController } from './sales/quotations.controller';
import { QuoteAiService } from './sales/quote-ai.service';
import { QuoteSetupController } from './sales/quote-setup.controller';
import { QuoteSetupService } from './sales/quote-setup.service';
import { ReceiptsController } from './sales/receipts.controller';
import { TeamsController } from './teams/teams.controller';
import { WorkController } from './teams/work.controller';
import { SuppliersController } from './purchasing/suppliers.controller';
import { PurchasesController } from './purchasing/purchases.controller';
import { SupplierPaymentsController } from './purchasing/supplier-payments.controller';
import { TransfersController } from './purchasing/transfers.controller';
import { ExpensesController } from './expenses/expenses.controller';
import { SalariesController } from './expenses/salaries.controller';
import { OwnerController } from './finance/owner.controller';
import { ReportsController } from './reports/reports.controller';
import { ReportsService } from './reports/reports.service';

@Module({})
export class AppModule {
  static forRoot(config: Config): DynamicModule {
    const configModule: DynamicModule = {
      module: class ConfigModule {},
      global: true,
      providers: [{ provide: CONFIG, useValue: config }],
      exports: [CONFIG],
    };
    return {
      module: AppModule,
      imports: [configModule, DbModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: config.LOGIN_RATE_LIMIT_PER_MINUTE }])],
      controllers: [
        AuthController,
        PlatformController,
        PlatformInsightsController,
        CompanyController,
        UsersController,
        RolesController,
        FinanceController,
        FilesController,
        AttachmentsController,
        CustomersController,
        QuotationsController,
        QuoteSetupController,
        ProjectsController,
        ReceiptsController,
        TeamsController,
        WorkController,
        SuppliersController,
        PurchasesController,
        SupplierPaymentsController,
        TransfersController,
        ExpensesController,
        SalariesController,
        OwnerController,
        ReportsController,
      ],
      providers: [
        TokensService,
        PasswordService,
        AccessLoader,
        AuthService,
        StorageService,
        PlatformService,
        PlatformInsightsService,
        PostingService,
        DocumentsService,
        QuoteSetupService,
        QuoteAiService,
        ProjectsService,
        ReportsService,
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_FILTER, useClass: ErrorFilter },
      ],
    };
  }
}
