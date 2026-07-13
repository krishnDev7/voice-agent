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
