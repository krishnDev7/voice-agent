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
