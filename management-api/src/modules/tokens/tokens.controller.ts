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
