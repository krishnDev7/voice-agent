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
