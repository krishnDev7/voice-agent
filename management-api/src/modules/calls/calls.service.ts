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
