import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import {
  SipClient,
  SipDispatchRuleDirect,
  SipDispatchRuleIndividual,
  RoomAgentDispatch,
  SIPDispatchRuleInfo,
} from 'livekit-server-sdk';

// Infer types from SipClient methods
type SIPInboundTrunkInfo = Awaited<ReturnType<SipClient['createSipInboundTrunk']>>;

export interface InboundDispatchResult {
  message: string;
  trunk: {
    id: string;
    name: string;
    numbers: string[];
    krispEnabled?: boolean;
  };
  dispatch: {
    id: string;
    name: string;
    trunkIds: string[];
    agents: Array<{
      agentName: string;
      metadata?: string;
    }>;
  };
}

@Injectable()
export class LiveKitProvider {
  private readonly logger = new Logger(LiveKitProvider.name);

  private createClient(): SipClient {
    const livekitUrl = process.env.LIVEKIT_URL;
    const apiKey = process.env.LIVEKIT_API_KEY;
    const apiSecret = process.env.LIVEKIT_API_SECRET;

    if (!livekitUrl || !apiKey || !apiSecret) {
      throw new BadRequestException(
        'LiveKit credentials not configured. Please set LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET in environment variables.',
      );
    }

    return new SipClient(livekitUrl, apiKey, apiSecret);
  }

  async createInboundDispatch(
    agentName: string,
    phoneNumber: string,
    roomName?: string,
    metadata?: Record<string, any>,
  ): Promise<InboundDispatchResult> {
    const sipClient = this.createClient();

    try {
      this.logger.log(`Creating inbound dispatch for agent ${agentName} with phone ${phoneNumber}`);
      const normalizedPhoneNumber = phoneNumber.startsWith('+') ? phoneNumber : `+${phoneNumber}`;

      const existingTrunks = await sipClient.listSipInboundTrunk();
      let trunk: SIPInboundTrunkInfo | undefined = existingTrunks.find(
        (t) => t.numbers && (
          t.numbers.includes(normalizedPhoneNumber) || 
          t.numbers.includes(phoneNumber) ||
          t.numbers.includes(phoneNumber.replace(/^\+/, ''))
        ),
      );

      if (trunk) {
        this.logger.log(`Using existing trunk: ${trunk.sipTrunkId}`);
      } else {
        trunk = await sipClient.createSipInboundTrunk(
          `${agentName}`,
          [normalizedPhoneNumber],
          { krispEnabled: true },
        );
        this.logger.log(`Created new trunk: ${trunk.sipTrunkId}`);
      }

      const existingDispatchRules = await sipClient.listSipDispatchRule();
      const dispatchName = `${agentName}_${normalizedPhoneNumber}`;
      const dispatchNameAlt = `${agentName}_${phoneNumber.replace(/^\+/, '')}`;
      const phoneNumberWithoutPlus = phoneNumber.replace(/^\+/, '');
      
      const dispatchRulesForTrunk = existingDispatchRules.filter(
        (dr) => dr.trunkIds?.includes(trunk!.sipTrunkId!),
      );

      this.logger.log(`Found ${dispatchRulesForTrunk.length} dispatch rules for trunk ${trunk!.sipTrunkId}`);
      
      let dispatch: SIPDispatchRuleInfo | undefined = dispatchRulesForTrunk.find(
        (dr) => dr.name === dispatchName || dr.name === dispatchNameAlt,
      );

      if (!dispatch) {
        dispatch = dispatchRulesForTrunk.find(
          (dr) => dr.name?.includes(normalizedPhoneNumber) || dr.name?.includes(phoneNumberWithoutPlus),
        );
      }

      if (!dispatch && dispatchRulesForTrunk.length > 0) {
        dispatch = dispatchRulesForTrunk[0];
        this.logger.log(`Using existing dispatch for trunk (name mismatch): ${dispatch.sipDispatchRuleId}, name: ${dispatch.name}`);
      }

      const deletedDispatchIds = new Set<string>();
      
      if (dispatch) {
        this.logger.log(`Using existing dispatch: ${dispatch.sipDispatchRuleId}`);
        const dispatchAgentName = dispatch.roomConfig?.agents?.[0]?.agentName;
        const existingMetadata = dispatch.roomConfig?.agents?.[0]?.metadata;
        
        let needsUpdate = false;
        if (dispatchAgentName && dispatchAgentName !== agentName) {
          this.logger.log(`Existing dispatch is for different agent (${dispatchAgentName}). Will recreate for ${agentName}...`);
          needsUpdate = true;
        } else if (metadata) {
          try {
            const existingParsed = existingMetadata ? JSON.parse(existingMetadata) : {};
            const newMetadataObj = {
              type: 'inbound',
              phone_number: normalizedPhoneNumber,
              ...metadata,
            };
            if (JSON.stringify(existingParsed) !== JSON.stringify(newMetadataObj)) {
              this.logger.log(`Metadata has changed. Will recreate dispatch with updated metadata.`);
              needsUpdate = true;
            }
          } catch (e) {
            this.logger.log(`Could not parse existing metadata. Will recreate dispatch.`);
            needsUpdate = true;
          }
        }
        
        if (needsUpdate) {
          try {
            await sipClient.deleteSipDispatchRule(dispatch.sipDispatchRuleId!);
            this.logger.log(`Successfully deleted dispatch: ${dispatch.sipDispatchRuleId}`);
            deletedDispatchIds.add(dispatch.sipDispatchRuleId!);
            dispatch = undefined;
          } catch (e: any) {
            this.logger.warn(`Warning: Failed to delete dispatch rule: ${e.message}`);
            dispatch = undefined;
          }
        }
      }
      
      if (!dispatch) {
        for (const existingDispatch of dispatchRulesForTrunk) {
          if (deletedDispatchIds.has(existingDispatch.sipDispatchRuleId!)) {
            continue;
          }
          this.logger.log(`Deleting existing dispatch (${existingDispatch.sipDispatchRuleId}) to avoid conflict...`);
          try {
            await sipClient.deleteSipDispatchRule(existingDispatch.sipDispatchRuleId!);
            this.logger.log(`Successfully deleted existing dispatch: ${existingDispatch.sipDispatchRuleId}`);
            deletedDispatchIds.add(existingDispatch.sipDispatchRuleId!);
          } catch (e: any) {
            this.logger.warn(`Warning: Failed to delete existing dispatch rule ${existingDispatch.sipDispatchRuleId}: ${e.message}`);
          }
        }

        const agentMetadata = JSON.stringify({
          type: 'inbound',
          phone_number: normalizedPhoneNumber,
          ...metadata,
        });

        const agentDispatch = new RoomAgentDispatch({
          agentName: agentName,
          metadata: agentMetadata,
        });

        if (roomName) {
          const rule: SipDispatchRuleDirect = { type: 'direct', roomName: roomName };
          dispatch = await sipClient.createSipDispatchRule(rule, {
            name: dispatchName,
            trunkIds: [trunk!.sipTrunkId!],
            roomConfig: { agents: [agentDispatch] } as any,
          });
        } else {
          const rule: SipDispatchRuleIndividual = { type: 'individual', roomPrefix: 'call-' };
          dispatch = await sipClient.createSipDispatchRule(rule, {
            name: dispatchName,
            trunkIds: [trunk!.sipTrunkId!],
            roomConfig: { agents: [agentDispatch] } as any,
          });
        }
        this.logger.log(`Created new dispatch: ${dispatch.sipDispatchRuleId}`);
      }

      const result: InboundDispatchResult = {
        message: `Inbound dispatch ready for agent ${agentName} with phone ${phoneNumber}`,
        trunk: {
          id: trunk!.sipTrunkId!,
          name: trunk!.name!,
          numbers: trunk!.numbers ? [...trunk!.numbers] : [],
          krispEnabled: trunk!.krispEnabled,
        },
        dispatch: {
          id: dispatch.sipDispatchRuleId!,
          name: dispatch.name!,
          trunkIds: dispatch.trunkIds ? [...dispatch.trunkIds] : [],
          agents: dispatch.roomConfig?.agents?.map((ag) => ({
            agentName: ag.agentName!,
            metadata: ag.metadata,
          })) || [],
        },
      };

      this.logger.log(`Inbound dispatch configured successfully for agent ${agentName}`);
      return result;
    } catch (error: any) {
      this.logger.error(`Failed to create inbound dispatch for agent ${agentName}: ${error.message}`, error);
      if (error.code) throw new BadRequestException(`LiveKit error: ${error.message}`);
      throw new BadRequestException(`Failed to configure LiveKit SIP: ${error.message || 'Unknown error'}`);
    }
  }

  async removeInboundDispatch(
    agentName: string,
    phoneNumber: string,
    deleteTrunk: boolean = false,
  ): Promise<{ success: boolean; message: string }> {
    const sipClient = this.createClient();
    try {
      this.logger.log(`Removing inbound dispatch for agent ${agentName} with phone ${phoneNumber}`);
      const dispatchRules = await sipClient.listSipDispatchRule();
      const dispatchName = `${agentName}_${phoneNumber}`;
      
      const dispatch = dispatchRules.find(
        (dr) => dr.name === dispatchName || dr.name?.includes(phoneNumber),
      );

      if (dispatch) {
        await sipClient.deleteSipDispatchRule(dispatch.sipDispatchRuleId!);
        this.logger.log(`Deleted dispatch rule: ${dispatch.sipDispatchRuleId}`);
      } else {
        this.logger.log(`No dispatch rule found for ${dispatchName}`);
      }

      if (deleteTrunk) {
        const trunks = await sipClient.listSipInboundTrunk();
        const trunk = trunks.find((t) => t.numbers && t.numbers.includes(phoneNumber));
        if (trunk) {
          await sipClient.deleteSipTrunk(trunk.sipTrunkId!);
          this.logger.log(`Deleted trunk: ${trunk.sipTrunkId}`);
        } else {
          this.logger.log(`No trunk found for phone number ${phoneNumber}`);
        }
      }

      return { success: true, message: `Successfully removed inbound dispatch for ${phoneNumber}` };
    } catch (error: any) {
      this.logger.error(`Failed to remove inbound dispatch: ${error.message}`, error);
      return { success: false, message: `Failed to remove inbound dispatch: ${error.message}` };
    }
  }

  async removeDispatchByPhoneNumber(
    phoneNumber: string,
    deleteTrunk: boolean = false,
  ): Promise<{ success: boolean; message: string; deletedDispatches: number }> {
    const sipClient = this.createClient();
    try {
      const normalizedPhoneNumber = phoneNumber.startsWith('+') ? phoneNumber : `+${phoneNumber}`;
      const phoneNumberWithoutPlus = phoneNumber.replace(/^\+/, '');

      this.logger.log(`Removing dispatch for phone number ${normalizedPhoneNumber}`);
      const trunks = await sipClient.listSipInboundTrunk();
      const trunk = trunks.find(
        (t) => t.numbers && (
          t.numbers.includes(normalizedPhoneNumber) ||
          t.numbers.includes(phoneNumber) ||
          t.numbers.includes(phoneNumberWithoutPlus)
        ),
      );

      if (!trunk) {
        this.logger.log(`No trunk found for phone number ${phoneNumber}`);
        return { success: true, message: `No trunk found for phone number ${phoneNumber}`, deletedDispatches: 0 };
      }

      const dispatchRules = await sipClient.listSipDispatchRule();
      const dispatchRulesForTrunk = dispatchRules.filter((dr) => dr.trunkIds?.includes(trunk.sipTrunkId!));

      let deletedCount = 0;
      for (const dispatch of dispatchRulesForTrunk) {
        try {
          await sipClient.deleteSipDispatchRule(dispatch.sipDispatchRuleId!);
          this.logger.log(`Deleted dispatch rule: ${dispatch.sipDispatchRuleId} (name: ${dispatch.name})`);
          deletedCount++;
        } catch (e: any) {
          this.logger.warn(`Failed to delete dispatch rule ${dispatch.sipDispatchRuleId}: ${e.message}`);
        }
      }

      if (deleteTrunk) {
        try {
          await sipClient.deleteSipTrunk(trunk.sipTrunkId!);
          this.logger.log(`Deleted trunk: ${trunk.sipTrunkId}`);
        } catch (e: any) {
          this.logger.warn(`Failed to delete trunk ${trunk.sipTrunkId}: ${e.message}`);
        }
      }

      return { success: true, message: `Successfully removed ${deletedCount} dispatch rule(s) for ${phoneNumber}`, deletedDispatches: deletedCount };
    } catch (error: any) {
      this.logger.error(`Failed to remove dispatch for phone number ${phoneNumber}: ${error.message}`, error);
      return { success: false, message: `Failed to remove dispatch: ${error.message}`, deletedDispatches: 0 };
    }
  }

  async listTrunks(): Promise<SIPInboundTrunkInfo[]> {
    const sipClient = this.createClient();
    try {
      return await sipClient.listSipInboundTrunk();
    } catch (error: any) {
      this.logger.error(`Failed to list SIP trunks: ${error.message}`, error);
      throw new BadRequestException(`Failed to list SIP trunks: ${error.message}`);
    }
  }

  async listDispatchRules(): Promise<SIPDispatchRuleInfo[]> {
    const sipClient = this.createClient();
    try {
      return await sipClient.listSipDispatchRule();
    } catch (error: any) {
      this.logger.error(`Failed to list dispatch rules: ${error.message}`, error);
      throw new BadRequestException(`Failed to list dispatch rules: ${error.message}`);
    }
  }

  async validateCredentials(): Promise<boolean> {
    try {
      const sipClient = this.createClient();
      await sipClient.listSipInboundTrunk();
      this.logger.log('LiveKit credentials validated successfully');
      return true;
    } catch (error: any) {
      this.logger.error(`LiveKit credentials validation failed: ${error.message}`);
      return false;
    }
  }

  async getDispatchForPhoneNumber(phoneNumber: string): Promise<{
    trunk: SIPInboundTrunkInfo | null;
    dispatch: SIPDispatchRuleInfo | null;
  }> {
    const sipClient = this.createClient();
    try {
      const trunks = await sipClient.listSipInboundTrunk();
      const trunk = trunks.find((t) => t.numbers && t.numbers.includes(phoneNumber));
      if (!trunk) return { trunk: null, dispatch: null };
      const dispatchRules = await sipClient.listSipDispatchRule();
      const dispatch = dispatchRules.find((dr) => dr.trunkIds?.includes(trunk.sipTrunkId!) && dr.name?.includes(phoneNumber));
      return { trunk, dispatch: dispatch || null };
    } catch (error: any) {
      this.logger.error(`Failed to get dispatch for phone number ${phoneNumber}: ${error.message}`, error);
      throw new BadRequestException(`Failed to get dispatch configuration: ${error.message}`);
    }
  }
}
