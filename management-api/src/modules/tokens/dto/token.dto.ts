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
