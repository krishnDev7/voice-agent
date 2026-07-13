import { ApiPropertyOptional } from '@nestjs/swagger';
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
