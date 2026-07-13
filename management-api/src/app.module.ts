import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { PrismaService } from './prisma/prisma.service';
import { ApiKeyGuard } from './common/guards/api-key.guard';
import { TenantsModule } from './modules/tenants/tenants.module';
import { AgentsModule } from './modules/agents/agents.module';
import { TelephonyModule } from './modules/telephony/telephony.module';
import { CallsModule } from './modules/calls/calls.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { TokensModule } from './modules/tokens/tokens.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    TenantsModule,
    AgentsModule,
    TelephonyModule,
    CallsModule,
    AnalyticsModule,
    TokensModule,
  ],
  providers: [
    PrismaService,
    { provide: APP_GUARD, useClass: ApiKeyGuard },
  ],
})
export class AppModule {}
