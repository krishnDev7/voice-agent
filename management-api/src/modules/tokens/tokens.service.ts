import { Injectable, BadRequestException } from '@nestjs/common';
import { AccessToken, RoomServiceClient, AgentDispatchClient } from 'livekit-server-sdk';
import { CreateWebTokenDto } from './dto/token.dto';

@Injectable()
export class TokensService {
  async createWebToken(dto: CreateWebTokenDto): Promise<{
    token: string;
    livekitUrl: string;
    roomName: string;
  }> {
    const livekitUrl = process.env.LIVEKIT_URL;
    const apiKey = process.env.LIVEKIT_API_KEY;
    const apiSecret = process.env.LIVEKIT_API_SECRET;

    if (!livekitUrl || !apiKey || !apiSecret) {
      throw new BadRequestException('LiveKit credentials not configured');
    }

    const identity = dto.identity || `web-user-${Date.now()}`;
    const roomName = `web-test-${dto.agentId}-${Date.now()}`;

    const at = new AccessToken(apiKey, apiSecret, { identity });
    at.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
    });

    // Dispatch agent job for this room
    // The agent runner's WorkerOptions.agent_name must match AI_AGENT_NAME env var
    const agentName = process.env.AI_AGENT_NAME || 'voice-agent-worker';
    try {
      const roomClient = new RoomServiceClient(livekitUrl, apiKey, apiSecret);
      await roomClient.createRoom({ name: roomName });
      
      const dispatchClient = new AgentDispatchClient(livekitUrl, apiKey, apiSecret);
      await dispatchClient.createDispatch(roomName, agentName, {
        metadata: JSON.stringify({ agentId: dto.agentId, channel: 'web' })
      });
    } catch (e) {
      console.error('Failed to create room or dispatch agent', e);
      // Room may already exist or creation failed — token is still valid
    }

    const token = await at.toJwt();
    return { token, livekitUrl, roomName };
  }
}
