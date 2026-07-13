import {
  Injectable, Logger, NotFoundException, BadRequestException,
  ConflictException, InternalServerErrorException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PlivoProvider } from './providers/plivo.provider';
import { LiveKitProvider } from './providers/livekit.provider';
import { AssignNumberDto } from './dto/telephony.dto';
import { Status } from '@prisma/client';

@Injectable()
export class TelephonyService {
  private readonly logger = new Logger(TelephonyService.name);

  constructor(
    private prisma: PrismaService,
    private plivo: PlivoProvider,
    private livekit: LiveKitProvider,
  ) {}

  async getPlivoNumbers(organizationId: string, userId: string) {
    const authId = process.env.PLIVO_AUTH_ID;
    const authToken = process.env.PLIVO_AUTH_TOKEN;
    if (!authId || !authToken) {
      throw new BadRequestException('Plivo credentials not set in environment');
    }

    let integration = await this.prisma.telephonyIntegration.findFirst({
      where: { organizationId, provider: 'PLIVO', status: 'ACTIVE' },
    });

    if (!integration) {
      integration = await this.prisma.telephonyIntegration.create({
        data: {
          provider: 'PLIVO',
          accountSid: authId,
          authToken,
          authId,
          organizationId,
          createdBy: userId,
          status: 'ACTIVE',
        },
      });
    }

    const plivoNumbers = await this.plivo.fetchPhoneNumbers(authId, authToken);
    const synced: any[] = [];
    for (const n of plivoNumbers) {
      const record = await this.prisma.telephonyPhoneNumber.upsert({
        where: { phoneNumber: n.phoneNumber },
        create: { ...n, integrationId: integration.id, organizationId, status: 'ACTIVE' },
        update: { friendlyName: n.friendlyName, capabilities: n.capabilities, metadata: n.metadata, status: 'ACTIVE' },
      });
      synced.push(record);
    }
    return { integration, numbers: synced };
  }

  async assignNumber(phoneNumberId: string, dto: AssignNumberDto) {
    const phoneNumber = await this.prisma.telephonyPhoneNumber.findUnique({ where: { id: phoneNumberId } });
    if (!phoneNumber) throw new NotFoundException(`Phone number ${phoneNumberId} not found`);

    let agent: any = null;
    if (dto.agentId) {
      agent = await this.prisma.agentConfig.findUnique({ where: { id: dto.agentId } });
      if (!agent) throw new NotFoundException(`Agent ${dto.agentId} not found`);
    }

    const updated = await this.prisma.telephonyPhoneNumber.update({
      where: { id: phoneNumberId },
      data: { organizationId: dto.organizationId, agentId: dto.agentId || null },
    });

    if (agent) {
      try {
        const agentName = process.env.AI_AGENT_NAME || 'voice-agent-worker';
        await this.livekit.createInboundDispatch(agentName, phoneNumber.phoneNumber, undefined, {
          agentId: agent.id,
          agentName: agent.name,
          organizationId: dto.organizationId,
        });
        this.logger.log(`LiveKit SIP configured for ${agent.name}`);
      } catch (err: any) {
        this.logger.warn(`LiveKit SIP setup failed (non-fatal): ${err.message}`);
      }
    }

    return { message: 'Phone number assigned.', data: updated };
  }

  async unassignNumber(phoneNumberId: string, organizationId: string) {
    const phoneNumber = await this.prisma.telephonyPhoneNumber.findFirst({
      where: { id: phoneNumberId, organizationId },
    });
    if (!phoneNumber) throw new NotFoundException(`Phone number ${phoneNumberId} not found`);

    const updated = await this.prisma.telephonyPhoneNumber.update({
      where: { id: phoneNumberId },
      data: { agentId: null },
    });

    try {
      await this.livekit.removeDispatchByPhoneNumber(phoneNumber.phoneNumber);
    } catch (err: any) {
      this.logger.warn(`LiveKit cleanup failed (non-fatal): ${err.message}`);
    }

    return { message: 'Phone number unassigned.', data: updated };
  }

  async getAssignedNumbers(organizationId: string) {
    const data = await this.prisma.telephonyPhoneNumber.findMany({
      where: { organizationId, status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
    });
    return { data, count: data.length };
  }
}
