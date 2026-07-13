import { Controller, Get, Query } from '@nestjs/common';
import { ApiSecurity, ApiTags } from '@nestjs/swagger';
import { AnalyticsService } from './analytics.service';

@ApiTags('analytics')
@ApiSecurity('x-api-key')
@Controller('analytics')
export class AnalyticsController {
  constructor(private service: AnalyticsService) {}

  @Get('summary')
  async summary(
    @Query('organizationId') organizationId: string,
    @Query('agentId') agentId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.service.getSummary(organizationId, agentId, from, to);
  }

  @Get('calls-over-time')
  async callsOverTime(
    @Query('organizationId') organizationId: string,
    @Query('from') from: string,
    @Query('to') to: string,
    @Query('granularity') granularity: 'day' | 'week' | 'month' = 'day',
    @Query('agentId') agentId?: string,
  ) {
    return this.service.getCallsOverTime(organizationId, from, to, granularity, agentId);
  }

  @Get('tool-usage')
  async toolUsage(
    @Query('organizationId') organizationId: string,
    @Query('agentId') agentId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.service.getToolUsage(organizationId, agentId, from, to);
  }

  @Get('latency')
  async latency(
    @Query('organizationId') organizationId: string,
    @Query('agentId') agentId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.service.getLatency(organizationId, agentId, from, to);
  }
}
