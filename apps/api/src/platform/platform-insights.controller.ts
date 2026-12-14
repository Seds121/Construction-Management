import { Controller, Get, Query } from '@nestjs/common';
import { PlatformActivityQuery } from '@seds/contracts';
import { PlatformOnly } from '../common/access';
import { parse } from '../common/errors';
import { PlatformInsightsService } from './platform-insights.service';

/** SEDS console home figures and activity log. */
@PlatformOnly()
@Controller('platform')
export class PlatformInsightsController {
  constructor(private readonly insights: PlatformInsightsService) {}

  @Get('overview')
  overview() {
    return this.insights.overview();
  }

  @Get('activity')
  activity(@Query() query: unknown) {
    return this.insights.activity(parse(PlatformActivityQuery, query));
  }

  @Get('sign-ins')
  signIns() {
    return this.insights.signInsList(50);
  }
}
