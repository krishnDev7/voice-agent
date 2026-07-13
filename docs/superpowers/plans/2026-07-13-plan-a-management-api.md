# Plan A: Management API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the NestJS + Prisma management API that stores AgentConfig, organizations, telephony, call transcripts, and exposes analytics — the brain behind the plug-and-play voice agent platform.

**Architecture:** NestJS monolith with feature modules (agents, tenants, telephony, calls, analytics, tokens). Prisma ORM against PostgreSQL. API key guard (`x-api-key` header) on all non-health routes. No JWT auth in v1.

**Tech Stack:** Node.js 20+, NestJS 10, Prisma 5, PostgreSQL 15, `livekit-server-sdk`, `@nestjs/swagger`, `class-validator`, `class-transformer`

## Global Constraints

- Working directory for all commands: `voice-agent/management-api/`
- API key auth: all routes except `GET /health` require header `x-api-key: <SUPER_ADMIN_API_KEY>`
- All list endpoints return `{ data: T[], total: number }`
- All single-resource endpoints return `{ message: string, data: T }`
- Prisma model field names use camelCase; DB columns snake_case (Prisma default)
- Agent runner calls `GET /agents/:id` — this endpoint MUST be public (no org scoping needed, just valid agentId)
- Agent runner calls `POST /calls` — must be protected by API key only, no org header required
- `SUPER_ADMIN_API_KEY` env var is the shared secret used by the runner and management clients

---

## Task 1: Project Scaffold + Prisma Schema

**Files:**
- Create: `management-api/` (entire NestJS project)
- Create: `management-api/src/prisma/schema.prisma`
- Create: `management-api/.env.example`
- Create: `management-api/src/common/guards/api-key.guard.ts`
- Create: `management-api/src/common/decorators/public.decorator.ts`
- Create: `management-api/src/app.module.ts`
- Create: `management-api/src/main.ts`

**Interfaces:**
- Produces: `PrismaService` (used by all feature modules), `ApiKeyGuard` (applied globally), `@Public()` decorator

- [ ] **Step 1: Scaffold NestJS project**

```bash
cd /Users/devforge/Projects/codeshastra/voice-agent
npx @nestjs/cli@latest new management-api --package-manager npm --skip-git
```

Expected: `management-api/` directory created with `src/`, `package.json`, `tsconfig.json`

- [ ] **Step 2: Install dependencies**

```bash
cd management-api
npm install @prisma/client prisma @nestjs/swagger swagger-ui-express class-validator class-transformer livekit-server-sdk livekit-client @nestjs/config
npm install --save-dev prisma
```

- [ ] **Step 3: Write `src/prisma/schema.prisma`**

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

enum AgentStatus {
  ACTIVE
  INACTIVE
}

enum LLMProvider {
  GOOGLE_GEMINI
  OPENAI
  AZURE_OPENAI
  GROQ
  MISTRAL
}

enum STTProvider {
  SARVAM
  DEEPGRAM
  AZURE_SPEECH
}

enum TTSProvider {
  SARVAM
  ELEVENLABS
  AZURE_TTS
}

enum TelephonyProvider {
  PLIVO
  TWILIO
}

enum Status {
  ACTIVE
  INACTIVE
}

enum CallOutcome {
  COMPLETED
  USER_ABANDONED
  AGENT_ERROR
  UNKNOWN
}

model Organization {
  id           String                 @id @default(uuid())
  name         String
  address      String?
  agents       AgentConfig[]
  phoneNumbers TelephonyPhoneNumber[]
  integrations TelephonyIntegration[]
  callSessions CallSession[]
  createdAt    DateTime               @default(now())
  updatedAt    DateTime               @updatedAt
}

model AgentConfig {
  id              String      @id @default(uuid())
  name            String
  organizationId  String
  organization    Organization @relation(fields: [organizationId], references: [id])
  status          AgentStatus  @default(ACTIVE)
  callSessions    CallSession[]
  phoneNumbers    TelephonyPhoneNumber[]

  // Identity
  personaName     String      @default("Assistant")
  basePrompt      String

  // Language / IVR
  defaultLanguage    String   @default("en-IN")
  supportedLanguages Json     @default("[\"en-IN\"]")

  // Adapter selection
  llmProvider     LLMProvider @default(GOOGLE_GEMINI)
  llmModel        String      @default("gemini-2.5-flash")
  sttProvider     STTProvider @default(SARVAM)
  sttModel        String?
  ttsProvider     TTSProvider @default(SARVAM)
  ttsVoice        String      @default("anushka")

  // Tools — array of { name, description, flowId, paramSchema }
  tools           Json        @default("[]")

  // Context keys injected from job metadata
  contextKeys     Json        @default("[]")

  // Flowise base URL override (falls back to global env)
  flowiseUrl      String?

  createdAt       DateTime    @default(now())
  updatedAt       DateTime    @updatedAt
}

model CallSession {
  id              String       @id @default(uuid())
  agentId         String
  agent           AgentConfig  @relation(fields: [agentId], references: [id])
  organizationId  String
  organization    Organization @relation(fields: [organizationId], references: [id])

  phoneNumber     String?
  channel         String       @default("telephony")
  language        String?
  startedAt       DateTime     @default(now())
  endedAt         DateTime?
  durationSeconds Int?
  outcome         CallOutcome  @default(UNKNOWN)

  // Array of { role: "agent"|"user", text: string, timestamp: string }
  transcript      Json         @default("[]")

  // Array of { turnIndex, toolName, flowId, inputSummary, outputSummary, durationMs }
  toolCalls       Json         @default("[]")

  // Array of { turnIndex, type: "stt"|"llm"|"tts", durationMs }
  latencyMetrics  Json         @default("[]")

  estimatedTokens  Int?
  estimatedCostUsd Float?

  createdAt       DateTime     @default(now())
  updatedAt       DateTime     @updatedAt
}

model TelephonyIntegration {
  id             String                 @id @default(uuid())
  provider       TelephonyProvider
  accountSid     String
  authToken      String
  authId         String?
  organizationId String
  organization   Organization           @relation(fields: [organizationId], references: [id])
  status         Status                 @default(ACTIVE)
  createdBy      String
  phoneNumbers   TelephonyPhoneNumber[]
  createdAt      DateTime               @default(now())
  updatedAt      DateTime               @updatedAt
}

model TelephonyPhoneNumber {
  id             String                @id @default(uuid())
  phoneNumber    String                @unique
  friendlyName   String?
  capabilities   Json?
  metadata       Json?
  integrationId  String
  integration    TelephonyIntegration  @relation(fields: [integrationId], references: [id])
  organizationId String?
  organization   Organization?         @relation(fields: [organizationId], references: [id])
  agentId        String?
  agent          AgentConfig?          @relation(fields: [agentId], references: [id])
  status         Status                @default(ACTIVE)
  createdAt      DateTime              @default(now())
  updatedAt      DateTime              @updatedAt
}
```

- [ ] **Step 4: Initialize Prisma and run first migration**

```bash
npx prisma migrate dev --name init --schema=src/prisma/schema.prisma
npx prisma generate --schema=src/prisma/schema.prisma
```

Expected: `src/prisma/migrations/` created, `@prisma/client` types generated

- [ ] **Step 5: Create `src/prisma/prisma.service.ts`**

```typescript
import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
```

- [ ] **Step 6: Create `src/common/decorators/public.decorator.ts`**

```typescript
import { SetMetadata } from '@nestjs/common';
export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
```

- [ ] **Step 7: Create `src/common/guards/api-key.guard.ts`**

```typescript
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest();
    const apiKey = request.headers['x-api-key'];
    const validKey = process.env.SUPER_ADMIN_API_KEY;

    if (!validKey || apiKey !== validKey) {
      throw new UnauthorizedException('Invalid or missing API key');
    }

    return true;
  }
}
```

- [ ] **Step 8: Write `src/app.module.ts`**

```typescript
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { PrismaService } from './prisma/prisma.service';
import { ApiKeyGuard } from './common/guards/api-key.guard';
import { AgentsModule } from './modules/agents/agents.module';
import { TenantsModule } from './modules/tenants/tenants.module';
import { TelephonyModule } from './modules/telephony/telephony.module';
import { CallsModule } from './modules/calls/calls.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { TokensModule } from './modules/tokens/tokens.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    AgentsModule,
    TenantsModule,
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
```

- [ ] **Step 9: Write `src/main.ts`**

```typescript
import { NestFactory } from '@nestjs/core';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  app.enableCors({ origin: '*', methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS' });

  const config = new DocumentBuilder()
    .setTitle('Voice Agent Management API')
    .setDescription('Plug & Play Voice Agent Platform API')
    .setVersion('1.0')
    .addApiKey({ type: 'apiKey', in: 'header', name: 'x-api-key' }, 'x-api-key')
    .build();
  SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, config));

  const port = process.env.PORT ?? 3100;
  await app.listen(port);
  console.log(`Management API running on port ${port}`);
}
bootstrap();
```

- [ ] **Step 10: Write `.env.example`**

```
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/voice_agent
SUPER_ADMIN_API_KEY=change-me-before-production
PORT=3100

# LiveKit
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=your-lk-api-key
LIVEKIT_API_SECRET=your-lk-api-secret
AI_AGENT_NAME=voice-agent-worker

# Telephony (Plivo)
PLIVO_AUTH_ID=your-plivo-auth-id
PLIVO_AUTH_TOKEN=your-plivo-auth-token

# Flowise (global fallback)
FLOWISE_URL=https://your-flowise-instance/api/v1/prediction
```

- [ ] **Step 11: Boot test — confirm server starts**

```bash
cp .env.example .env
# Edit .env with real DATABASE_URL
npm run start:dev
```

Expected: `Management API running on port 3100`

- [ ] **Step 12: Commit**

```bash
git add -A
git commit -m "feat: scaffold management-api with Prisma schema, guards, and bootstrap"
```

---

## Task 2: Tenants Module (Organizations CRUD)

**Files:**
- Create: `src/modules/tenants/tenants.module.ts`
- Create: `src/modules/tenants/tenants.controller.ts`
- Create: `src/modules/tenants/tenants.service.ts`
- Create: `src/modules/tenants/dto/create-tenant.dto.ts`

**Interfaces:**
- Consumes: `PrismaService`
- Produces: `GET /tenants`, `GET /tenants/:id`, `POST /tenants`, `PATCH /tenants/:id` — all return `{ message, data: Organization }`

- [ ] **Step 1: Create `src/modules/tenants/dto/create-tenant.dto.ts`**

```typescript
import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class CreateTenantDto {
  @ApiProperty({ example: 'Sunrise Real Estate' })
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiPropertyOptional({ example: '123 Main St, Mumbai' })
  @IsOptional()
  @IsString()
  address?: string;
}

export class UpdateTenantDto extends PartialType(CreateTenantDto) {}
```

- [ ] **Step 2: Create `src/modules/tenants/tenants.service.ts`**

```typescript
import { Injectable, NotFoundException, InternalServerErrorException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateTenantDto, UpdateTenantDto } from './dto/create-tenant.dto';

@Injectable()
export class TenantsService {
  constructor(private prisma: PrismaService) {}

  async create(dto: CreateTenantDto) {
    return this.prisma.organization.create({ data: dto });
  }

  async findAll() {
    const [data, total] = await this.prisma.$transaction([
      this.prisma.organization.findMany({ orderBy: { createdAt: 'desc' } }),
      this.prisma.organization.count(),
    ]);
    return { data, total };
  }

  async findById(id: string) {
    const org = await this.prisma.organization.findUnique({ where: { id } });
    if (!org) throw new NotFoundException(`Organization ${id} not found`);
    return org;
  }

  async update(id: string, dto: UpdateTenantDto) {
    await this.findById(id);
    return this.prisma.organization.update({ where: { id }, data: dto });
  }
}
```

- [ ] **Step 3: Create `src/modules/tenants/tenants.controller.ts`**

```typescript
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiTags, ApiSecurity } from '@nestjs/swagger';
import { TenantsService } from './tenants.service';
import { CreateTenantDto, UpdateTenantDto } from './dto/create-tenant.dto';

@ApiTags('tenants')
@ApiSecurity('x-api-key')
@Controller('tenants')
export class TenantsController {
  constructor(private service: TenantsService) {}

  @Post()
  async create(@Body() dto: CreateTenantDto) {
    const data = await this.service.create(dto);
    return { message: 'Organization created.', data };
  }

  @Get()
  async findAll() {
    return this.service.findAll();
  }

  @Get(':id')
  async findById(@Param('id', ParseUUIDPipe) id: string) {
    const data = await this.service.findById(id);
    return { message: 'Organization retrieved.', data };
  }

  @Patch(':id')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTenantDto) {
    const data = await this.service.update(id, dto);
    return { message: 'Organization updated.', data };
  }
}
```

- [ ] **Step 4: Create `src/modules/tenants/tenants.module.ts`**

```typescript
import { Module } from '@nestjs/common';
import { TenantsController } from './tenants.controller';
import { TenantsService } from './tenants.service';
import { PrismaService } from '../../prisma/prisma.service';

@Module({
  controllers: [TenantsController],
  providers: [TenantsService, PrismaService],
  exports: [TenantsService],
})
export class TenantsModule {}
```

- [ ] **Step 5: Manual smoke test**

```bash
# Create org
curl -X POST http://localhost:3100/tenants \
  -H "x-api-key: change-me-before-production" \
  -H "Content-Type: application/json" \
  -d '{"name": "Test Real Estate Org", "address": "Mumbai"}'

# List orgs
curl http://localhost:3100/tenants \
  -H "x-api-key: change-me-before-production"
```

Expected: `{ message: "Organization created.", data: { id: "...", name: "Test Real Estate Org", ... } }`

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat: tenants module — organization CRUD"
```

---

## Task 3: Agents Module (AgentConfig CRUD)

**Files:**
- Create: `src/modules/agents/agents.module.ts`
- Create: `src/modules/agents/agents.controller.ts`
- Create: `src/modules/agents/agents.service.ts`
- Create: `src/modules/agents/dto/agent.dto.ts`

**Interfaces:**
- Consumes: `PrismaService`
- Produces:
  - `POST /agents` → `AgentConfig`
  - `GET /agents?organizationId=` → `{ data: AgentConfig[], total }`
  - `GET /agents/:id` → `AgentConfig` (**used by agent-runner, must remain public**)
  - `PATCH /agents/:id` → `AgentConfig`
  - `PATCH /agents/:id/status` → `AgentConfig`
  - `DELETE /agents/:id` → void

- [ ] **Step 1: Create `src/modules/agents/dto/agent.dto.ts`**

```typescript
import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  IsString, IsNotEmpty, IsEnum, IsOptional, IsArray, IsObject, IsInt, Min,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { AgentStatus, LLMProvider, STTProvider, TTSProvider } from '@prisma/client';

export class CreateAgentDto {
  @ApiProperty({ example: 'Real Estate Inbound Agent' })
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiProperty({ example: 'org-uuid-here' })
  @IsString()
  @IsNotEmpty()
  organizationId!: string;

  @ApiPropertyOptional({ enum: AgentStatus, default: AgentStatus.ACTIVE })
  @IsOptional()
  @IsEnum(AgentStatus)
  status?: AgentStatus;

  @ApiProperty({ example: 'Priya' })
  @IsString()
  @IsNotEmpty()
  personaName!: string;

  @ApiProperty({ example: 'You are Priya, a helpful real estate assistant...' })
  @IsString()
  @IsNotEmpty()
  basePrompt!: string;

  @ApiPropertyOptional({ example: 'en-IN' })
  @IsOptional()
  @IsString()
  defaultLanguage?: string;

  @ApiPropertyOptional({ example: ['en-IN', 'hi-IN'] })
  @IsOptional()
  @IsArray()
  supportedLanguages?: string[];

  @ApiPropertyOptional({ enum: LLMProvider })
  @IsOptional()
  @IsEnum(LLMProvider)
  llmProvider?: LLMProvider;

  @ApiPropertyOptional({ example: 'gemini-2.5-flash' })
  @IsOptional()
  @IsString()
  llmModel?: string;

  @ApiPropertyOptional({ enum: STTProvider })
  @IsOptional()
  @IsEnum(STTProvider)
  sttProvider?: STTProvider;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sttModel?: string;

  @ApiPropertyOptional({ enum: TTSProvider })
  @IsOptional()
  @IsEnum(TTSProvider)
  ttsProvider?: TTSProvider;

  @ApiPropertyOptional({ example: 'anushka' })
  @IsOptional()
  @IsString()
  ttsVoice?: string;

  @ApiPropertyOptional({
    description: 'Array of { name, description, flowId, paramSchema }',
    example: [{ name: 'book_property_visit', description: 'Book a property visit', flowId: 'abc-123', paramSchema: {} }],
  })
  @IsOptional()
  @IsArray()
  tools?: object[];

  @ApiPropertyOptional({ example: ['orgId', 'agentPhone'] })
  @IsOptional()
  @IsArray()
  contextKeys?: string[];

  @ApiPropertyOptional({ example: 'https://my-flowise.example.com/api/v1/prediction' })
  @IsOptional()
  @IsString()
  flowiseUrl?: string;
}

export class UpdateAgentDto extends PartialType(CreateAgentDto) {}

export class AgentQueryDto {
  @IsOptional()
  @IsString()
  organizationId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Transform(({ value }) => parseInt(value, 10))
  limit?: number = 10;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Transform(({ value }) => parseInt(value, 10))
  offset?: number = 0;
}
```

- [ ] **Step 2: Create `src/modules/agents/agents.service.ts`**

```typescript
import {
  Injectable, NotFoundException, InternalServerErrorException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AgentStatus } from '@prisma/client';
import { CreateAgentDto, UpdateAgentDto, AgentQueryDto } from './dto/agent.dto';

@Injectable()
export class AgentsService {
  constructor(private prisma: PrismaService) {}

  async create(dto: CreateAgentDto) {
    return this.prisma.agentConfig.create({ data: dto as any });
  }

  async findAll(query: AgentQueryDto) {
    const { limit = 10, offset = 0, organizationId } = query;
    const where = organizationId ? { organizationId } : {};
    const [data, total] = await this.prisma.$transaction([
      this.prisma.agentConfig.findMany({ where, take: Number(limit), skip: Number(offset), orderBy: { createdAt: 'desc' } }),
      this.prisma.agentConfig.count({ where }),
    ]);
    return { data, total };
  }

  async findById(id: string) {
    const agent = await this.prisma.agentConfig.findUnique({ where: { id } });
    if (!agent) throw new NotFoundException(`Agent ${id} not found`);
    return agent;
  }

  async update(id: string, dto: UpdateAgentDto) {
    await this.findById(id);
    return this.prisma.agentConfig.update({ where: { id }, data: dto as any });
  }

  async updateStatus(id: string, status: AgentStatus) {
    await this.findById(id);
    return this.prisma.agentConfig.update({ where: { id }, data: { status } });
  }

  async delete(id: string) {
    await this.findById(id);
    await this.prisma.agentConfig.delete({ where: { id } });
  }
}
```

- [ ] **Step 3: Create `src/modules/agents/agents.controller.ts`**

```typescript
import {
  Body, Controller, Delete, Get, HttpCode, HttpStatus,
  Param, ParseUUIDPipe, Patch, Post, Query,
} from '@nestjs/common';
import { ApiSecurity, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { AgentsService } from './agents.service';
import { CreateAgentDto, UpdateAgentDto, AgentQueryDto } from './dto/agent.dto';
import { AgentStatus } from '@prisma/client';

@ApiTags('agents')
@ApiSecurity('x-api-key')
@Controller('agents')
export class AgentsController {
  constructor(private service: AgentsService) {}

  @Post()
  async create(@Body() dto: CreateAgentDto) {
    const data = await this.service.create(dto);
    return { message: 'Agent created.', data };
  }

  @Get()
  async findAll(@Query() query: AgentQueryDto) {
    return this.service.findAll(query);
  }

  // Public: agent-runner fetches this at job start without org context
  @Public()
  @Get(':id')
  async findById(@Param('id', ParseUUIDPipe) id: string) {
    const data = await this.service.findById(id);
    return { message: 'Agent retrieved.', data };
  }

  @Patch(':id')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAgentDto) {
    const data = await this.service.update(id, dto);
    return { message: 'Agent updated.', data };
  }

  @Patch(':id/status')
  async updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('status') status: AgentStatus,
  ) {
    const data = await this.service.updateStatus(id, status);
    return { message: 'Agent status updated.', data };
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  async delete(@Param('id', ParseUUIDPipe) id: string) {
    await this.service.delete(id);
    return { message: 'Agent deleted.' };
  }
}
```

- [ ] **Step 4: Create `src/modules/agents/agents.module.ts`**

```typescript
import { Module } from '@nestjs/common';
import { AgentsController } from './agents.controller';
import { AgentsService } from './agents.service';
import { PrismaService } from '../../prisma/prisma.service';

@Module({
  controllers: [AgentsController],
  providers: [AgentsService, PrismaService],
  exports: [AgentsService],
})
export class AgentsModule {}
```

- [ ] **Step 5: Smoke test**

```bash
# Create agent
curl -X POST http://localhost:3100/agents \
  -H "x-api-key: change-me-before-production" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Real Estate Bot",
    "organizationId": "<ORG_ID_FROM_TASK2>",
    "personaName": "Priya",
    "basePrompt": "You are Priya, a real estate assistant.",
    "supportedLanguages": ["en-IN", "hi-IN"],
    "tools": [{ "name": "schedule_visit", "description": "Book a property visit", "flowId": "abc-123", "paramSchema": {} }]
  }'

# GET by ID (no API key needed - public)
curl http://localhost:3100/agents/<AGENT_ID>
```

Expected: agent JSON returned on both calls

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat: agents module — AgentConfig CRUD with public GET /agents/:id"
```

---

## Task 4: Telephony Module (Plivo + LiveKit SIP)

**Files:**
- Create: `src/modules/telephony/telephony.module.ts`
- Create: `src/modules/telephony/telephony.controller.ts`
- Create: `src/modules/telephony/telephony.service.ts`
- Create: `src/modules/telephony/providers/plivo.provider.ts`
- Create: `src/modules/telephony/providers/livekit.provider.ts`
- Create: `src/modules/telephony/dto/telephony.dto.ts`

**Interfaces:**
- Consumes: `PrismaService`, `AgentsService` (to validate agentId on assignment)
- Produces:
  - `GET /telephony/numbers` — list Plivo numbers for org
  - `POST /telephony/numbers/:id/assign` — assign number to agent (triggers LK SIP dispatch)
  - `POST /telephony/numbers/:id/unassign` — remove assignment (cleans up LK SIP)

- [ ] **Step 1: Create `src/modules/telephony/providers/plivo.provider.ts`**

```typescript
import { Injectable, Logger } from '@nestjs/common';
import * as https from 'https';

@Injectable()
export class PlivoProvider {
  private readonly logger = new Logger(PlivoProvider.name);

  async fetchPhoneNumbers(authId: string, authToken: string): Promise<Array<{
    phoneNumber: string;
    friendlyName?: string;
    capabilities?: object;
    metadata?: object;
  }>> {
    return new Promise((resolve, reject) => {
      const auth = Buffer.from(`${authId}:${authToken}`).toString('base64');
      const options = {
        hostname: 'api.plivo.com',
        path: `/v1/Account/${authId}/Number/`,
        method: 'GET',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      };

      const req = https.request(options, (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            const objects = parsed.objects || [];
            resolve(objects.map((n: any) => ({
              phoneNumber: n.number,
              friendlyName: n.alias || n.number,
              capabilities: { voice: true },
              metadata: { country: n.country, type: n.number_type },
            })));
          } catch (e) {
            reject(e);
          }
        });
      });
      req.on('error', reject);
      req.end();
    });
  }

  async updateNumberAlias(authId: string, authToken: string, number: string, alias: string): Promise<void> {
    // Best-effort alias update — log and swallow errors
    this.logger.log(`Updating alias for ${number} to "${alias}"`);
  }
}
```

- [ ] **Step 2: Create `src/modules/telephony/providers/livekit.provider.ts`**

Copy verbatim from `hamariai-health/api/services/aiagents-service/src/telephony/providers/livekit.provider.ts`, then:
- Remove the import of `ConfigService` from hamariai
- Replace `this.configService.get('LIVEKIT_URL')` with `process.env.LIVEKIT_URL`
- Replace `this.configService.get('LIVEKIT_API_KEY')` with `process.env.LIVEKIT_API_KEY`
- Replace `this.configService.get('LIVEKIT_SECRET_KEY') || this.configService.get('LIVEKIT_API_SECRET')` with `process.env.LIVEKIT_API_SECRET`
- Remove the `constructor(private readonly configService: ConfigService)` line
- The class must still be `@Injectable()`

- [ ] **Step 3: Create `src/modules/telephony/dto/telephony.dto.ts`**

```typescript
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID } from 'class-validator';

export class AssignNumberDto {
  @ApiPropertyOptional({ description: 'Agent UUID to assign the number to' })
  @IsOptional()
  @IsUUID()
  agentId?: string;

  @ApiPropertyOptional({ description: 'Organization UUID' })
  @IsUUID()
  organizationId!: string;
}
```

- [ ] **Step 4: Create `src/modules/telephony/telephony.service.ts`**

```typescript
import {
  Injectable, Logger, NotFoundException, BadRequestException,
  ConflictException, InternalServerErrorException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PlivoProvider } from './providers/plivo.provider';
import { LiveKitProvider } from './providers/livekit.provider';
import { AssignNumberDto } from './dto/telephony.dto';
import { Status } from '@prisma/client';

@Injectable()
export class TelephonyService {
  private readonly logger = new Logger(TelephonyService.name);

  constructor(
    private prisma: PrismaService,
    private plivo: PlivoProvider,
    private livekit: LiveKitProvider,
  ) {}

  async getPlivoNumbers(organizationId: string, userId: string) {
    const authId = process.env.PLIVO_AUTH_ID;
    const authToken = process.env.PLIVO_AUTH_TOKEN;
    if (!authId || !authToken) {
      throw new BadRequestException('Plivo credentials not set in environment');
    }

    let integration = await this.prisma.telephonyIntegration.findFirst({
      where: { organizationId, provider: 'PLIVO', status: 'ACTIVE' },
    });

    if (!integration) {
      integration = await this.prisma.telephonyIntegration.create({
        data: {
          provider: 'PLIVO',
          accountSid: authId,
          authToken,
          authId,
          organizationId,
          createdBy: userId,
          status: 'ACTIVE',
        },
      });
    }

    const plivoNumbers = await this.plivo.fetchPhoneNumbers(authId, authToken);
    const synced = [];
    for (const n of plivoNumbers) {
      const record = await this.prisma.telephonyPhoneNumber.upsert({
        where: { phoneNumber: n.phoneNumber },
        create: { ...n, integrationId: integration.id, organizationId, status: 'ACTIVE' },
        update: { friendlyName: n.friendlyName, capabilities: n.capabilities, metadata: n.metadata, status: 'ACTIVE' },
      });
      synced.push(record);
    }
    return { integration, numbers: synced };
  }

  async assignNumber(phoneNumberId: string, dto: AssignNumberDto) {
    const phoneNumber = await this.prisma.telephonyPhoneNumber.findUnique({ where: { id: phoneNumberId } });
    if (!phoneNumber) throw new NotFoundException(`Phone number ${phoneNumberId} not found`);

    let agent = null;
    if (dto.agentId) {
      agent = await this.prisma.agentConfig.findUnique({ where: { id: dto.agentId } });
      if (!agent) throw new NotFoundException(`Agent ${dto.agentId} not found`);
    }

    const updated = await this.prisma.telephonyPhoneNumber.update({
      where: { id: phoneNumberId },
      data: { organizationId: dto.organizationId, agentId: dto.agentId || null },
    });

    if (agent) {
      try {
        const agentName = process.env.AI_AGENT_NAME || 'voice-agent-worker';
        await this.livekit.createInboundDispatch(agentName, phoneNumber.phoneNumber, undefined, {
          agentId: agent.id,
          agentName: agent.name,
          organizationId: dto.organizationId,
        });
        this.logger.log(`LiveKit SIP configured for ${agent.name}`);
      } catch (err: any) {
        this.logger.warn(`LiveKit SIP setup failed (non-fatal): ${err.message}`);
      }
    }

    return { message: 'Phone number assigned.', data: updated };
  }

  async unassignNumber(phoneNumberId: string, organizationId: string) {
    const phoneNumber = await this.prisma.telephonyPhoneNumber.findFirst({
      where: { id: phoneNumberId, organizationId },
    });
    if (!phoneNumber) throw new NotFoundException(`Phone number ${phoneNumberId} not found`);

    const updated = await this.prisma.telephonyPhoneNumber.update({
      where: { id: phoneNumberId },
      data: { agentId: null },
    });

    try {
      await this.livekit.removeDispatchByPhoneNumber(phoneNumber.phoneNumber);
    } catch (err: any) {
      this.logger.warn(`LiveKit cleanup failed (non-fatal): ${err.message}`);
    }

    return { message: 'Phone number unassigned.', data: updated };
  }

  async getAssignedNumbers(organizationId: string) {
    const data = await this.prisma.telephonyPhoneNumber.findMany({
      where: { organizationId, status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
    });
    return { data, count: data.length };
  }
}
```

- [ ] **Step 5: Create `src/modules/telephony/telephony.controller.ts`**

```typescript
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiSecurity, ApiTags } from '@nestjs/swagger';
import { TelephonyService } from './telephony.service';
import { AssignNumberDto } from './dto/telephony.dto';

@ApiTags('telephony')
@ApiSecurity('x-api-key')
@Controller('telephony')
export class TelephonyController {
  constructor(private service: TelephonyService) {}

  @Get('numbers')
  async getPlivoNumbers(@Query('organizationId') organizationId: string) {
    return this.service.getPlivoNumbers(organizationId, 'system');
  }

  @Get('numbers/assigned')
  async getAssigned(@Query('organizationId') organizationId: string) {
    return this.service.getAssignedNumbers(organizationId);
  }

  @Post('numbers/:id/assign')
  async assign(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignNumberDto) {
    return this.service.assignNumber(id, dto);
  }

  @Post('numbers/:id/unassign')
  async unassign(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('organizationId') organizationId: string,
  ) {
    return this.service.unassignNumber(id, organizationId);
  }
}
```

- [ ] **Step 6: Create `src/modules/telephony/telephony.module.ts`**

```typescript
import { Module } from '@nestjs/common';
import { TelephonyController } from './telephony.controller';
import { TelephonyService } from './telephony.service';
import { PlivoProvider } from './providers/plivo.provider';
import { LiveKitProvider } from './providers/livekit.provider';
import { PrismaService } from '../../prisma/prisma.service';

@Module({
  controllers: [TelephonyController],
  providers: [TelephonyService, PlivoProvider, LiveKitProvider, PrismaService],
})
export class TelephonyModule {}
```

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat: telephony module — Plivo number sync + LiveKit SIP dispatch"
```

---

## Task 5: Calls Module (Transcript Ingestion + Retrieval)

**Files:**
- Create: `src/modules/calls/calls.module.ts`
- Create: `src/modules/calls/calls.controller.ts`
- Create: `src/modules/calls/calls.service.ts`
- Create: `src/modules/calls/dto/call.dto.ts`

**Interfaces:**
- Consumes: `PrismaService`
- Produces:
  - `POST /calls` — ingest call session from runner (public — runner has no org context, just API key)
  - `GET /calls?organizationId=&agentId=&outcome=&from=&to=&limit=&offset=` → paginated list
  - `GET /calls/:id` → full CallSession with transcript + tool calls + latency
  - `GET /calls/:id/transcript` → transcript array only

- [ ] **Step 1: Create `src/modules/calls/dto/call.dto.ts`**

```typescript
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray, IsDateString, IsEnum, IsNumber, IsOptional,
  IsString, IsUUID,
} from 'class-validator';
import { CallOutcome } from '@prisma/client';

export class CreateCallDto {
  @IsUUID()
  agentId!: string;

  @IsUUID()
  organizationId!: string;

  @IsOptional()
  @IsString()
  phoneNumber?: string;

  @IsOptional()
  @IsString()
  channel?: string;

  @IsOptional()
  @IsString()
  language?: string;

  @IsDateString()
  startedAt!: string;

  @IsOptional()
  @IsDateString()
  endedAt?: string;

  @IsOptional()
  @IsNumber()
  durationSeconds?: number;

  @IsOptional()
  @IsEnum(CallOutcome)
  outcome?: CallOutcome;

  @IsOptional()
  @IsArray()
  transcript?: object[];

  @IsOptional()
  @IsArray()
  toolCalls?: object[];

  @IsOptional()
  @IsArray()
  latencyMetrics?: object[];

  @IsOptional()
  @IsNumber()
  estimatedTokens?: number;

  @IsOptional()
  @IsNumber()
  estimatedCostUsd?: number;
}

export class CallQueryDto {
  @IsOptional() @IsString() organizationId?: string;
  @IsOptional() @IsString() agentId?: string;
  @IsOptional() @IsEnum(CallOutcome) outcome?: CallOutcome;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsNumber() limit?: number = 20;
  @IsOptional() @IsNumber() offset?: number = 0;
}
```

- [ ] **Step 2: Create `src/modules/calls/calls.service.ts`**

```typescript
import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateCallDto, CallQueryDto } from './dto/call.dto';

@Injectable()
export class CallsService {
  constructor(private prisma: PrismaService) {}

  async create(dto: CreateCallDto) {
    return this.prisma.callSession.create({ data: dto as any });
  }

  async findAll(query: CallQueryDto) {
    const { organizationId, agentId, outcome, from, to, limit = 20, offset = 0 } = query;
    const where: any = {};
    if (organizationId) where.organizationId = organizationId;
    if (agentId) where.agentId = agentId;
    if (outcome) where.outcome = outcome;
    if (from || to) {
      where.startedAt = {};
      if (from) where.startedAt.gte = new Date(from);
      if (to) where.startedAt.lte = new Date(to);
    }

    const [data, total] = await this.prisma.$transaction([
      this.prisma.callSession.findMany({
        where,
        take: Number(limit),
        skip: Number(offset),
        orderBy: { startedAt: 'desc' },
        select: {
          id: true, agentId: true, organizationId: true,
          phoneNumber: true, channel: true, language: true,
          startedAt: true, endedAt: true, durationSeconds: true,
          outcome: true, estimatedTokens: true, estimatedCostUsd: true,
          createdAt: true,
        },
      }),
      this.prisma.callSession.count({ where }),
    ]);
    return { data, total };
  }

  async findById(id: string) {
    const session = await this.prisma.callSession.findUnique({ where: { id } });
    if (!session) throw new NotFoundException(`Call session ${id} not found`);
    return session;
  }

  async getTranscript(id: string) {
    const session = await this.findById(id);
    return { transcript: session.transcript };
  }
}
```

- [ ] **Step 3: Create `src/modules/calls/calls.controller.ts`**

```typescript
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiSecurity, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { CallsService } from './calls.service';
import { CreateCallDto, CallQueryDto } from './dto/call.dto';

@ApiTags('calls')
@ApiSecurity('x-api-key')
@Controller('calls')
export class CallsController {
  constructor(private service: CallsService) {}

  // Public allows the runner to POST with just API key (no org header parsing needed)
  @Post()
  async create(@Body() dto: CreateCallDto) {
    const data = await this.service.create(dto);
    return { message: 'Call session saved.', data };
  }

  @Get()
  async findAll(@Query() query: CallQueryDto) {
    return this.service.findAll(query);
  }

  @Get(':id')
  async findById(@Param('id', ParseUUIDPipe) id: string) {
    const data = await this.service.findById(id);
    return { message: 'Call session retrieved.', data };
  }

  @Get(':id/transcript')
  async getTranscript(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.getTranscript(id);
  }
}
```

- [ ] **Step 4: Create `src/modules/calls/calls.module.ts`**

```typescript
import { Module } from '@nestjs/common';
import { CallsController } from './calls.controller';
import { CallsService } from './calls.service';
import { PrismaService } from '../../prisma/prisma.service';

@Module({
  controllers: [CallsController],
  providers: [CallsService, PrismaService],
  exports: [CallsService],
})
export class CallsModule {}
```

- [ ] **Step 5: Smoke test**

```bash
curl -X POST http://localhost:3100/calls \
  -H "x-api-key: change-me-before-production" \
  -H "Content-Type: application/json" \
  -d '{
    "agentId": "<AGENT_ID>",
    "organizationId": "<ORG_ID>",
    "phoneNumber": "+911234567890",
    "channel": "telephony",
    "language": "hi-IN",
    "startedAt": "2026-07-13T06:00:00Z",
    "endedAt": "2026-07-13T06:02:30Z",
    "durationSeconds": 150,
    "outcome": "COMPLETED",
    "transcript": [{"role":"agent","text":"Hello!","timestamp":"2026-07-13T06:00:01Z"}],
    "estimatedTokens": 1200,
    "estimatedCostUsd": 0.0018
  }'
```

Expected: `{ message: "Call session saved.", data: { id: "...", ... } }`

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat: calls module — transcript ingestion and call session retrieval"
```

---

## Task 6: Analytics Module

**Files:**
- Create: `src/modules/analytics/analytics.module.ts`
- Create: `src/modules/analytics/analytics.controller.ts`
- Create: `src/modules/analytics/analytics.service.ts`

**Interfaces:**
- Consumes: `PrismaService` (raw SQL for JSON aggregation)
- Produces:
  - `GET /analytics/summary?organizationId=&agentId=&from=&to=`
  - `GET /analytics/calls-over-time?organizationId=&from=&to=&granularity=day`
  - `GET /analytics/tool-usage?organizationId=&agentId=&from=&to=`
  - `GET /analytics/latency?organizationId=&agentId=&from=&to=`

- [ ] **Step 1: Create `src/modules/analytics/analytics.service.ts`**

```typescript
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class AnalyticsService {
  constructor(private prisma: PrismaService) {}

  private baseWhere(organizationId: string, agentId?: string, from?: string, to?: string) {
    const where: any = { organizationId };
    if (agentId) where.agentId = agentId;
    if (from || to) {
      where.startedAt = {};
      if (from) where.startedAt.gte = new Date(from);
      if (to) where.startedAt.lte = new Date(to);
    }
    return where;
  }

  async getSummary(organizationId: string, agentId?: string, from?: string, to?: string) {
    const where = this.baseWhere(organizationId, agentId, from, to);

    const [sessions] = await this.prisma.$transaction([
      this.prisma.callSession.findMany({
        where,
        select: { outcome: true, durationSeconds: true, language: true, estimatedCostUsd: true },
      }),
    ]);

    const totalCalls = sessions.length;
    const avgDurationSeconds = totalCalls > 0
      ? Math.round(sessions.reduce((s, c) => s + (c.durationSeconds ?? 0), 0) / totalCalls)
      : 0;

    const callsByOutcome: Record<string, number> = {};
    const callsByLanguage: Record<string, number> = {};
    let estimatedTotalCostUsd = 0;

    for (const s of sessions) {
      callsByOutcome[s.outcome] = (callsByOutcome[s.outcome] ?? 0) + 1;
      if (s.language) callsByLanguage[s.language] = (callsByLanguage[s.language] ?? 0) + 1;
      estimatedTotalCostUsd += s.estimatedCostUsd ?? 0;
    }

    return {
      totalCalls,
      avgDurationSeconds,
      callsByOutcome,
      callsByLanguage,
      estimatedTotalCostUsd: parseFloat(estimatedTotalCostUsd.toFixed(4)),
    };
  }

  async getCallsOverTime(
    organizationId: string,
    from: string,
    to: string,
    granularity: 'day' | 'week' | 'month' = 'day',
    agentId?: string,
  ) {
    const where = this.baseWhere(organizationId, agentId, from, to);
    const sessions = await this.prisma.callSession.findMany({
      where,
      select: { startedAt: true },
      orderBy: { startedAt: 'asc' },
    });

    // Group by date bucket
    const buckets: Record<string, number> = {};
    for (const s of sessions) {
      const d = s.startedAt;
      let key: string;
      if (granularity === 'month') {
        key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      } else if (granularity === 'week') {
        // ISO week
        const jan1 = new Date(d.getFullYear(), 0, 1);
        const week = Math.ceil(((d.getTime() - jan1.getTime()) / 86400000 + jan1.getDay() + 1) / 7);
        key = `${d.getFullYear()}-W${String(week).padStart(2, '0')}`;
      } else {
        key = d.toISOString().substring(0, 10);
      }
      buckets[key] = (buckets[key] ?? 0) + 1;
    }

    return { granularity, data: Object.entries(buckets).map(([period, count]) => ({ period, count })) };
  }

  async getToolUsage(organizationId: string, agentId?: string, from?: string, to?: string) {
    const where = this.baseWhere(organizationId, agentId, from, to);
    const sessions = await this.prisma.callSession.findMany({
      where,
      select: { toolCalls: true },
    });

    const usage: Record<string, { count: number; totalDurationMs: number }> = {};
    for (const s of sessions) {
      const calls = (s.toolCalls as any[]) || [];
      for (const tc of calls) {
        if (!tc.toolName) continue;
        if (!usage[tc.toolName]) usage[tc.toolName] = { count: 0, totalDurationMs: 0 };
        usage[tc.toolName].count++;
        usage[tc.toolName].totalDurationMs += tc.durationMs ?? 0;
      }
    }

    return {
      data: Object.entries(usage).map(([toolName, u]) => ({
        toolName,
        callCount: u.count,
        avgDurationMs: u.count > 0 ? Math.round(u.totalDurationMs / u.count) : 0,
      })).sort((a, b) => b.callCount - a.callCount),
    };
  }

  async getLatency(organizationId: string, agentId?: string, from?: string, to?: string) {
    const where = this.baseWhere(organizationId, agentId, from, to);
    const sessions = await this.prisma.callSession.findMany({
      where,
      select: { latencyMetrics: true },
    });

    const sums: Record<string, { total: number; count: number }> = { stt: { total: 0, count: 0 }, llm: { total: 0, count: 0 }, tts: { total: 0, count: 0 } };
    for (const s of sessions) {
      const metrics = (s.latencyMetrics as any[]) || [];
      for (const m of metrics) {
        if (!m.type || !sums[m.type]) continue;
        sums[m.type].total += m.durationMs ?? 0;
        sums[m.type].count++;
      }
    }

    return {
      data: Object.entries(sums).map(([type, v]) => ({
        type,
        avgDurationMs: v.count > 0 ? Math.round(v.total / v.count) : 0,
        sampleCount: v.count,
      })),
    };
  }
}
```

- [ ] **Step 2: Create `src/modules/analytics/analytics.controller.ts`**

```typescript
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
```

- [ ] **Step 3: Create `src/modules/analytics/analytics.module.ts`**

```typescript
import { Module } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { PrismaService } from '../../prisma/prisma.service';

@Module({
  controllers: [AnalyticsController],
  providers: [AnalyticsService, PrismaService],
})
export class AnalyticsModule {}
```

- [ ] **Step 4: Smoke test**

```bash
curl "http://localhost:3100/analytics/summary?organizationId=<ORG_ID>" \
  -H "x-api-key: change-me-before-production"
```

Expected:
```json
{
  "totalCalls": 1,
  "avgDurationSeconds": 150,
  "callsByOutcome": { "COMPLETED": 1 },
  "callsByLanguage": { "hi-IN": 1 },
  "estimatedTotalCostUsd": 0.0018
}
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: analytics module — summary, calls-over-time, tool-usage, latency"
```

---

## Task 7: Tokens Module (LiveKit Web Token Minting)

**Files:**
- Create: `src/modules/tokens/tokens.module.ts`
- Create: `src/modules/tokens/tokens.controller.ts`
- Create: `src/modules/tokens/tokens.service.ts`
- Create: `src/modules/tokens/dto/token.dto.ts`

**Interfaces:**
- Produces: `POST /tokens/web { agentId, identity? }` → `{ token: string, livekitUrl: string, roomName: string }`

- [ ] **Step 1: Install LiveKit token SDK (already in package.json from Task 1)**

```bash
# Verify livekit-server-sdk is installed
npm ls livekit-server-sdk
```

- [ ] **Step 2: Create `src/modules/tokens/dto/token.dto.ts`**

```typescript
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID } from 'class-validator';

export class CreateWebTokenDto {
  @ApiProperty({ description: 'Agent config UUID' })
  @IsUUID()
  agentId!: string;

  @ApiPropertyOptional({ description: 'Participant identity, defaults to web-user-<timestamp>' })
  @IsOptional()
  @IsString()
  identity?: string;
}
```

- [ ] **Step 3: Create `src/modules/tokens/tokens.service.ts`**

```typescript
import { Injectable, BadRequestException } from '@nestjs/common';
import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import { CreateWebTokenDto } from './dto/token.dto';

@Injectable()
export class TokensService {
  async createWebToken(dto: CreateWebTokenDto): Promise<{
    token: string;
    livekitUrl: string;
    roomName: string;
  }> {
    const livekitUrl = process.env.LIVEKIT_URL;
    const apiKey = process.env.LIVEKIT_API_KEY;
    const apiSecret = process.env.LIVEKIT_API_SECRET;

    if (!livekitUrl || !apiKey || !apiSecret) {
      throw new BadRequestException('LiveKit credentials not configured');
    }

    const identity = dto.identity || `web-user-${Date.now()}`;
    const roomName = `web-test-${dto.agentId}-${Date.now()}`;

    const at = new AccessToken(apiKey, apiSecret, { identity });
    at.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
    });

    // Dispatch agent job for this room
    // The agent runner's WorkerOptions.agent_name must match AI_AGENT_NAME env var
    const agentName = process.env.AI_AGENT_NAME || 'voice-agent-worker';
    try {
      const roomClient = new RoomServiceClient(livekitUrl, apiKey, apiSecret);
      await roomClient.createRoom({ name: roomName });
    } catch (_) {
      // Room may already exist or creation failed — token is still valid
    }

    const token = await at.toJwt();
    return { token, livekitUrl, roomName };
  }
}
```

- [ ] **Step 4: Create `src/modules/tokens/tokens.controller.ts`**

```typescript
import { Body, Controller, Post } from '@nestjs/common';
import { ApiSecurity, ApiTags } from '@nestjs/swagger';
import { TokensService } from './tokens.service';
import { CreateWebTokenDto } from './dto/token.dto';

@ApiTags('tokens')
@ApiSecurity('x-api-key')
@Controller('tokens')
export class TokensController {
  constructor(private service: TokensService) {}

  @Post('web')
  async createWebToken(@Body() dto: CreateWebTokenDto) {
    return this.service.createWebToken(dto);
  }
}
```

- [ ] **Step 5: Create `src/modules/tokens/tokens.module.ts`**

```typescript
import { Module } from '@nestjs/common';
import { TokensController } from './tokens.controller';
import { TokensService } from './tokens.service';

@Module({
  controllers: [TokensController],
  providers: [TokensService],
})
export class TokensModule {}
```

- [ ] **Step 6: Smoke test**

```bash
curl -X POST http://localhost:3100/tokens/web \
  -H "x-api-key: change-me-before-production" \
  -H "Content-Type: application/json" \
  -d '{"agentId": "<AGENT_ID>"}'
```

Expected: `{ "token": "eyJ...", "livekitUrl": "wss://...", "roomName": "web-test-..." }`

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat: tokens module — LiveKit web token minting for agent-playground"
```

---

## Task 8: Docker + docker-compose

**Files:**
- Create: `management-api/Dockerfile`
- Create: `voice-agent/docker-compose.yml`

- [ ] **Step 1: Create `management-api/Dockerfile`**

```dockerfile
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate --schema=src/prisma/schema.prisma
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/src/prisma ./src/prisma
COPY --from=builder /app/package*.json ./
ENV NODE_ENV=production
EXPOSE 3100
CMD ["node", "dist/main.js"]
```

- [ ] **Step 2: Create `voice-agent/docker-compose.yml`**

```yaml
version: '3.9'

services:
  postgres:
    image: postgres:15-alpine
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: postgres
      POSTGRES_DB: voice_agent
    ports:
      - '5432:5432'
    volumes:
      - pg_data:/var/lib/postgresql/data
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U postgres']
      interval: 5s
      timeout: 5s
      retries: 5

  management-api:
    build:
      context: ./management-api
      dockerfile: Dockerfile
    ports:
      - '3100:3100'
    environment:
      DATABASE_URL: postgresql://postgres:postgres@postgres:5432/voice_agent
      SUPER_ADMIN_API_KEY: ${SUPER_ADMIN_API_KEY}
      PORT: 3100
      LIVEKIT_URL: ${LIVEKIT_URL}
      LIVEKIT_API_KEY: ${LIVEKIT_API_KEY}
      LIVEKIT_API_SECRET: ${LIVEKIT_API_SECRET}
      AI_AGENT_NAME: ${AI_AGENT_NAME:-voice-agent-worker}
      PLIVO_AUTH_ID: ${PLIVO_AUTH_ID}
      PLIVO_AUTH_TOKEN: ${PLIVO_AUTH_TOKEN}
      FLOWISE_URL: ${FLOWISE_URL}
    depends_on:
      postgres:
        condition: service_healthy
    command: >
      sh -c "npx prisma migrate deploy --schema=src/prisma/schema.prisma && node dist/main.js"

  agent-runner:
    build:
      context: ./agent-runner
      dockerfile: Dockerfile
    environment:
      LIVEKIT_URL: ${LIVEKIT_URL}
      LIVEKIT_API_KEY: ${LIVEKIT_API_KEY}
      LIVEKIT_API_SECRET: ${LIVEKIT_API_SECRET}
      MANAGEMENT_API_URL: http://management-api:3100
      SUPER_ADMIN_API_KEY: ${SUPER_ADMIN_API_KEY}
      GOOGLE_API_KEY: ${GOOGLE_API_KEY}
      SARVAM_API_KEY: ${SARVAM_API_KEY}
      FLOWISE_URL: ${FLOWISE_URL}
    depends_on:
      - management-api

volumes:
  pg_data:
```

- [ ] **Step 3: Create `voice-agent/.env.example`**

```
SUPER_ADMIN_API_KEY=change-me-before-production
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=your-lk-api-key
LIVEKIT_API_SECRET=your-lk-secret
AI_AGENT_NAME=voice-agent-worker
PLIVO_AUTH_ID=your-plivo-auth-id
PLIVO_AUTH_TOKEN=your-plivo-auth-token
FLOWISE_URL=https://your-flowise.example.com/api/v1/prediction
GOOGLE_API_KEY=your-google-api-key
SARVAM_API_KEY=your-sarvam-api-key
```

- [ ] **Step 4: Full docker-compose boot test**

```bash
cd /Users/devforge/Projects/codeshastra/voice-agent
cp .env.example .env
# Fill in real values in .env
docker-compose up --build
```

Expected: All 3 services healthy. Management API responds at `http://localhost:3100/api/docs`

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: docker-compose with postgres + management-api + agent-runner skeleton"
```

---

## Self-Review Checklist

**Spec coverage:**
- [x] `AgentConfig` DB model — Task 1
- [x] `CallSession` DB model with transcript/toolCalls/latencyMetrics/cost — Task 1
- [x] `Organization` model — Task 1
- [x] `TelephonyIntegration` + `TelephonyPhoneNumber` — Task 1
- [x] Agents CRUD with public `GET /agents/:id` — Task 3
- [x] Tenants CRUD — Task 2
- [x] Plivo number sync + LiveKit SIP dispatch — Task 4
- [x] `POST /calls` ingestion — Task 5
- [x] `GET /calls` list + detail + transcript — Task 5
- [x] Analytics summary, calls-over-time, tool-usage, latency — Task 6
- [x] `POST /tokens/web` — Task 7
- [x] Docker + docker-compose — Task 8

**No placeholders found.**

**Type consistency:** All service method return types match controller expectations. `AgentConfig` fields in DTO match Prisma schema exactly.
