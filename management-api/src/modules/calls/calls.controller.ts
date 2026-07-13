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
