-- Screen Cast Fase 2: telemetría, modo noche, power state, bridge LAN.

CREATE TYPE "ScreenCastPowerState" AS ENUM (
  'UNKNOWN',
  'ON',
  'SOFT_OFF',
  'POWERING_OFF',
  'OFF',
  'POWERING_ON'
);

CREATE TYPE "ScreenCastControlProtocol" AS ENUM (
  'NONE',
  'MDC',
  'CONSUMER_WS'
);

CREATE TABLE "ScreenCastBridge" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "siteKey" TEXT NOT NULL,
  "bridgeSecretHash" TEXT NOT NULL,
  "lastSeenAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ScreenCastBridge_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ScreenCastBridge_siteKey_idx" ON "ScreenCastBridge"("siteKey");

ALTER TABLE "ScreenCastMonitor"
  ADD COLUMN "deviceModel" TEXT,
  ADD COLUMN "deviceFirmware" TEXT,
  ADD COLUMN "lanIp" TEXT,
  ADD COLUMN "macAddress" TEXT,
  ADD COLUMN "isTizenShell" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "lastTelemetryAt" TIMESTAMP(3),
  ADD COLUMN "blackout" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "blackoutAcked" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "blackoutAckAt" TIMESTAMP(3),
  ADD COLUMN "powerState" "ScreenCastPowerState" NOT NULL DEFAULT 'UNKNOWN',
  ADD COLUMN "controlProtocol" "ScreenCastControlProtocol" NOT NULL DEFAULT 'NONE',
  ADD COLUMN "controlAuthTokenEnc" TEXT,
  ADD COLUMN "hasControlAuthToken" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "bridgeId" TEXT;

CREATE INDEX "ScreenCastMonitor_bridgeId_idx" ON "ScreenCastMonitor"("bridgeId");

ALTER TABLE "ScreenCastMonitor"
  ADD CONSTRAINT "ScreenCastMonitor_bridgeId_fkey"
  FOREIGN KEY ("bridgeId") REFERENCES "ScreenCastBridge"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
