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
