-- CreateEnum
CREATE TYPE "AgentStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "LLMProvider" AS ENUM ('GOOGLE_GEMINI', 'OPENAI', 'AZURE_OPENAI', 'GROQ', 'MISTRAL');

-- CreateEnum
CREATE TYPE "STTProvider" AS ENUM ('SARVAM', 'DEEPGRAM', 'AZURE_SPEECH');

-- CreateEnum
CREATE TYPE "TTSProvider" AS ENUM ('SARVAM', 'ELEVENLABS', 'AZURE_TTS');

-- CreateEnum
CREATE TYPE "TelephonyProvider" AS ENUM ('PLIVO', 'TWILIO');

-- CreateEnum
CREATE TYPE "Status" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "CallOutcome" AS ENUM ('COMPLETED', 'USER_ABANDONED', 'AGENT_ERROR', 'UNKNOWN');

-- CreateTable
CREATE TABLE "Organization" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentConfig" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "status" "AgentStatus" NOT NULL DEFAULT 'ACTIVE',
    "personaName" TEXT NOT NULL DEFAULT 'Assistant',
    "basePrompt" TEXT NOT NULL,
    "defaultLanguage" TEXT NOT NULL DEFAULT 'en-IN',
    "supportedLanguages" JSONB NOT NULL DEFAULT '["en-IN"]',
    "llmProvider" "LLMProvider" NOT NULL DEFAULT 'GOOGLE_GEMINI',
    "llmModel" TEXT NOT NULL DEFAULT 'gemini-2.5-flash',
    "sttProvider" "STTProvider" NOT NULL DEFAULT 'SARVAM',
    "sttModel" TEXT,
    "ttsProvider" "TTSProvider" NOT NULL DEFAULT 'SARVAM',
    "ttsVoice" TEXT NOT NULL DEFAULT 'anushka',
    "tools" JSONB NOT NULL DEFAULT '[]',
    "contextKeys" JSONB NOT NULL DEFAULT '[]',
    "flowiseUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallSession" (
    "id" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "phoneNumber" TEXT,
    "channel" TEXT NOT NULL DEFAULT 'telephony',
    "language" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "durationSeconds" INTEGER,
    "outcome" "CallOutcome" NOT NULL DEFAULT 'UNKNOWN',
    "transcript" JSONB NOT NULL DEFAULT '[]',
    "toolCalls" JSONB NOT NULL DEFAULT '[]',
    "latencyMetrics" JSONB NOT NULL DEFAULT '[]',
    "estimatedTokens" INTEGER,
    "estimatedCostUsd" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CallSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelephonyIntegration" (
    "id" TEXT NOT NULL,
    "provider" "TelephonyProvider" NOT NULL,
    "accountSid" TEXT NOT NULL,
    "authToken" TEXT NOT NULL,
    "authId" TEXT,
    "organizationId" TEXT NOT NULL,
    "status" "Status" NOT NULL DEFAULT 'ACTIVE',
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TelephonyIntegration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelephonyPhoneNumber" (
    "id" TEXT NOT NULL,
    "phoneNumber" TEXT NOT NULL,
    "friendlyName" TEXT,
    "capabilities" JSONB,
    "metadata" JSONB,
    "integrationId" TEXT NOT NULL,
    "organizationId" TEXT,
    "agentId" TEXT,
    "status" "Status" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TelephonyPhoneNumber_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TelephonyPhoneNumber_phoneNumber_key" ON "TelephonyPhoneNumber"("phoneNumber");

-- AddForeignKey
ALTER TABLE "AgentConfig" ADD CONSTRAINT "AgentConfig_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallSession" ADD CONSTRAINT "CallSession_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "AgentConfig"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallSession" ADD CONSTRAINT "CallSession_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelephonyIntegration" ADD CONSTRAINT "TelephonyIntegration_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelephonyPhoneNumber" ADD CONSTRAINT "TelephonyPhoneNumber_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "TelephonyIntegration"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelephonyPhoneNumber" ADD CONSTRAINT "TelephonyPhoneNumber_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelephonyPhoneNumber" ADD CONSTRAINT "TelephonyPhoneNumber_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "AgentConfig"("id") ON DELETE SET NULL ON UPDATE CASCADE;
