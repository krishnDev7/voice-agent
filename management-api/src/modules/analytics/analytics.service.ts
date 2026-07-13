import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class AnalyticsService {
  constructor(private prisma: PrismaService) {}

  private baseWhere(organizationId: string, agentId?: string, from?: string, to?: string) {
    const where: any = { organizationId };
    if (agentId) where.agentId = agentId;
    if (from || to) {
      where.startedAt = {};
      if (from) where.startedAt.gte = new Date(from);
      if (to) where.startedAt.lte = new Date(to);
    }
    return where;
  }

  async getSummary(organizationId: string, agentId?: string, from?: string, to?: string) {
    const where = this.baseWhere(organizationId, agentId, from, to);

    const [sessions] = await this.prisma.$transaction([
      this.prisma.callSession.findMany({
        where,
        select: { outcome: true, durationSeconds: true, language: true, estimatedCostUsd: true },
      }),
    ]);

    const totalCalls = sessions.length;
    const avgDurationSeconds = totalCalls > 0
      ? Math.round(sessions.reduce((s, c) => s + (c.durationSeconds ?? 0), 0) / totalCalls)
      : 0;

    const callsByOutcome: Record<string, number> = {};
    const callsByLanguage: Record<string, number> = {};
    let estimatedTotalCostUsd = 0;

    for (const s of sessions) {
      callsByOutcome[s.outcome] = (callsByOutcome[s.outcome] ?? 0) + 1;
      if (s.language) callsByLanguage[s.language] = (callsByLanguage[s.language] ?? 0) + 1;
      estimatedTotalCostUsd += s.estimatedCostUsd ?? 0;
    }

    return {
      totalCalls,
      avgDurationSeconds,
      callsByOutcome,
      callsByLanguage,
      estimatedTotalCostUsd: parseFloat(estimatedTotalCostUsd.toFixed(4)),
    };
  }

  async getCallsOverTime(
    organizationId: string,
    from: string,
    to: string,
    granularity: 'day' | 'week' | 'month' = 'day',
    agentId?: string,
  ) {
    const where = this.baseWhere(organizationId, agentId, from, to);
    const sessions = await this.prisma.callSession.findMany({
      where,
      select: { startedAt: true },
      orderBy: { startedAt: 'asc' },
    });

    // Group by date bucket
    const buckets: Record<string, number> = {};
    for (const s of sessions) {
      const d = s.startedAt;
      let key: string;
      if (granularity === 'month') {
        key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      } else if (granularity === 'week') {
        // ISO week
        const jan1 = new Date(d.getFullYear(), 0, 1);
        const week = Math.ceil(((d.getTime() - jan1.getTime()) / 86400000 + jan1.getDay() + 1) / 7);
        key = `${d.getFullYear()}-W${String(week).padStart(2, '0')}`;
      } else {
        key = d.toISOString().substring(0, 10);
      }
      buckets[key] = (buckets[key] ?? 0) + 1;
    }

    return { granularity, data: Object.entries(buckets).map(([period, count]) => ({ period, count })) };
  }

  async getToolUsage(organizationId: string, agentId?: string, from?: string, to?: string) {
    const where = this.baseWhere(organizationId, agentId, from, to);
    const sessions = await this.prisma.callSession.findMany({
      where,
      select: { toolCalls: true },
    });

    const usage: Record<string, { count: number; totalDurationMs: number }> = {};
    for (const s of sessions) {
      const calls = (s.toolCalls as any[]) || [];
      for (const tc of calls) {
        if (!tc.toolName) continue;
        if (!usage[tc.toolName]) usage[tc.toolName] = { count: 0, totalDurationMs: 0 };
        usage[tc.toolName].count++;
        usage[tc.toolName].totalDurationMs += tc.durationMs ?? 0;
      }
    }

    return {
      data: Object.entries(usage).map(([toolName, u]) => ({
        toolName,
        callCount: u.count,
        avgDurationMs: u.count > 0 ? Math.round(u.totalDurationMs / u.count) : 0,
      })).sort((a, b) => b.callCount - a.callCount),
    };
  }

  async getLatency(organizationId: string, agentId?: string, from?: string, to?: string) {
    const where = this.baseWhere(organizationId, agentId, from, to);
    const sessions = await this.prisma.callSession.findMany({
      where,
      select: { latencyMetrics: true },
    });

    const sums: Record<string, { total: number; count: number }> = { stt: { total: 0, count: 0 }, llm: { total: 0, count: 0 }, tts: { total: 0, count: 0 } };
    for (const s of sessions) {
      const metrics = (s.latencyMetrics as any[]) || [];
      for (const m of metrics) {
        if (!m.type || !sums[m.type]) continue;
        sums[m.type].total += m.durationMs ?? 0;
        sums[m.type].count++;
      }
    }

    return {
      data: Object.entries(sums).map(([type, v]) => ({
        type,
        avgDurationMs: v.count > 0 ? Math.round(v.total / v.count) : 0,
        sampleCount: v.count,
      })),
    };
  }
}
