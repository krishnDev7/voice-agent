import { Module } from '@nestjs/common';
import { TelephonyController } from './telephony.controller';
import { TelephonyService } from './telephony.service';
import { PlivoProvider } from './providers/plivo.provider';
import { LiveKitProvider } from './providers/livekit.provider';
import { PrismaService } from '../../prisma/prisma.service';

@Module({
  controllers: [TelephonyController],
  providers: [TelephonyService, PlivoProvider, LiveKitProvider, PrismaService],
})
export class TelephonyModule {}
