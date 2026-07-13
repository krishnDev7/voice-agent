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
