-- CRM Educación: persona/ciclo extendido, captaciones, turnos, intentos, pools de pago

ALTER TABLE "EducacionPerson" ADD COLUMN IF NOT EXISTS "documentId" TEXT;
CREATE INDEX IF NOT EXISTS "EducacionPerson_documentId_idx" ON "EducacionPerson"("documentId");

CREATE TABLE IF NOT EXISTS "EducacionPersonChannelRef" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "personId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "label" TEXT,
    CONSTRAINT "EducacionPersonChannelRef_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "EducacionPersonChannelRef_channel_externalId_key"
  ON "EducacionPersonChannelRef"("channel", "externalId");
CREATE INDEX IF NOT EXISTS "EducacionPersonChannelRef_personId_idx"
  ON "EducacionPersonChannelRef"("personId");

CREATE TABLE IF NOT EXISTS "EducacionPersonMatchReview" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "candidatePersonId" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "reason" TEXT NOT NULL,
    "payload" JSONB,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "resolvedAt" TIMESTAMP(3),
    "resolvedByEmail" TEXT,
    CONSTRAINT "EducacionPersonMatchReview_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "EducacionPersonMatchReview_status_createdAt_idx"
  ON "EducacionPersonMatchReview"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "EducacionPersonMatchReview_phone_idx"
  ON "EducacionPersonMatchReview"("phone");

ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "beneficiaryPersonId" TEXT;
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "interestSede" TEXT;
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "interestOptions" JSONB;
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "closeReason" TEXT;
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "nextActionType" TEXT;
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "nextActionAt" TIMESTAMP(3);
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "nextActionOwnerEmail" TEXT;
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "deadlineStartedAt" TIMESTAMP(3);
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "callAttemptDay" TEXT;
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "callAttemptsOnDay" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "messageAttemptDay" TEXT;
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "messageAttemptsOnDay" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "totalCallAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "totalMessageAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "eighthAttemptAt" TIMESTAMP(3);
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "inactivitySide" TEXT DEFAULT 'team';
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "paymentReportedAt" TIMESTAMP(3);
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "paymentReviewPending" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "paymentModality" TEXT;
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "firstInstallmentAmount" DECIMAL(12,2);
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "missingContactFields" JSONB;
ALTER TABLE "EducacionOpportunity" ADD COLUMN IF NOT EXISTS "missingBeneficiaryFields" JSONB;

CREATE INDEX IF NOT EXISTS "EducacionOpportunity_beneficiaryPersonId_idx"
  ON "EducacionOpportunity"("beneficiaryPersonId");
CREATE INDEX IF NOT EXISTS "EducacionOpportunity_nextActionAt_idx"
  ON "EducacionOpportunity"("nextActionAt");
CREATE INDEX IF NOT EXISTS "EducacionOpportunity_deadlineStartedAt_idx"
  ON "EducacionOpportunity"("deadlineStartedAt");
CREATE INDEX IF NOT EXISTS "EducacionOpportunity_closeReason_idx"
  ON "EducacionOpportunity"("closeReason");

-- Etapas nuevas: mapear legado hacia el catálogo acordado (conserva evidencia)
UPDATE "EducacionOpportunity" SET "stageSlug" = 'esperando_respuesta' WHERE "stageSlug" = 'contactado';
UPDATE "EducacionOpportunity" SET "stageSlug" = 'en_conversacion' WHERE "stageSlug" IN ('evaluando');
UPDATE "EducacionOpportunity" SET "stageSlug" = 'promesa_de_pago' WHERE "stageSlug" = 'promesa';
UPDATE "EducacionOpportunity" SET "stageSlug" = 'sin_respuesta' WHERE "stageSlug" = 'no_contesta' AND "closedAt" IS NOT NULL;
UPDATE "EducacionOpportunity" SET "closeReason" = 'venta_exitosa' WHERE "stageSlug" = 'venta_exitosa' AND "closedAt" IS NOT NULL AND "closeReason" IS NULL;
UPDATE "EducacionOpportunity" SET "closeReason" = 'no_interesado' WHERE "stageSlug" = 'no_interesado' AND "closeReason" IS NULL;
UPDATE "EducacionOpportunity" SET "closeReason" = 'inactividad' WHERE "stageSlug" = 'perdido' AND "closeReason" IS NULL;
UPDATE "EducacionOpportunity" SET "stageSlug" = 'inactividad', "closedAt" = COALESCE("closedAt", CURRENT_TIMESTAMP)
  WHERE "stageSlug" = 'perdido';

CREATE TABLE IF NOT EXISTS "EducacionCapture" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sourceChannel" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "personId" TEXT,
    "opportunityId" TEXT,
    "payload" JSONB,
    "sourceLabel" TEXT,
    CONSTRAINT "EducacionCapture_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "EducacionCapture_sourceChannel_externalId_key"
  ON "EducacionCapture"("sourceChannel", "externalId");
CREATE INDEX IF NOT EXISTS "EducacionCapture_opportunityId_idx" ON "EducacionCapture"("opportunityId");
CREATE INDEX IF NOT EXISTS "EducacionCapture_createdAt_idx" ON "EducacionCapture"("createdAt");

CREATE TABLE IF NOT EXISTS "EducacionOwnershipChange" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "opportunityId" TEXT NOT NULL,
    "fromEmail" TEXT,
    "toEmail" TEXT,
    "actorEmail" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "reason" TEXT,
    CONSTRAINT "EducacionOwnershipChange_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "EducacionOwnershipChange_opportunityId_createdAt_idx"
  ON "EducacionOwnershipChange"("opportunityId", "createdAt");
CREATE INDEX IF NOT EXISTS "EducacionOwnershipChange_createdAt_idx"
  ON "EducacionOwnershipChange"("createdAt");

CREATE TABLE IF NOT EXISTS "EducacionAttemptLog" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "opportunityId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "countsTowardLimit" BOOLEAN NOT NULL DEFAULT true,
    "actorEmail" TEXT,
    "externalRef" TEXT,
    "notes" TEXT,
    CONSTRAINT "EducacionAttemptLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "EducacionAttemptLog_opportunityId_dayKey_idx"
  ON "EducacionAttemptLog"("opportunityId", "dayKey");
CREATE INDEX IF NOT EXISTS "EducacionAttemptLog_dayKey_kind_idx"
  ON "EducacionAttemptLog"("dayKey", "kind");

CREATE TABLE IF NOT EXISTS "EducacionAdvisorShift" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "advisorEmail" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "EducacionAdvisorShift_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "EducacionAdvisorShift_weekday_active_idx"
  ON "EducacionAdvisorShift"("weekday", "active");
CREATE INDEX IF NOT EXISTS "EducacionAdvisorShift_advisorEmail_idx"
  ON "EducacionAdvisorShift"("advisorEmail");

CREATE TABLE IF NOT EXISTS "EducacionAdvisorPresence" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "advisorEmail" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "connectedAt" TIMESTAMP(3) NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "shiftShareStatus" TEXT NOT NULL DEFAULT 'reserved',
    CONSTRAINT "EducacionAdvisorPresence_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "EducacionAdvisorPresence_advisorEmail_dayKey_key"
  ON "EducacionAdvisorPresence"("advisorEmail", "dayKey");
CREATE INDEX IF NOT EXISTS "EducacionAdvisorPresence_dayKey_lastSeenAt_idx"
  ON "EducacionAdvisorPresence"("dayKey", "lastSeenAt");

CREATE TABLE IF NOT EXISTS "EducacionPaymentPool" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "transactionCode" TEXT NOT NULL,
    "provider" TEXT,
    "providerPaymentId" TEXT,
    "amountTotal" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'PEN',
    "status" TEXT NOT NULL DEFAULT 'pending_distribution',
    "reportedByEmail" TEXT,
    CONSTRAINT "EducacionPaymentPool_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "EducacionPaymentPool_transactionCode_key"
  ON "EducacionPaymentPool"("transactionCode");
CREATE INDEX IF NOT EXISTS "EducacionPaymentPool_status_idx" ON "EducacionPaymentPool"("status");

CREATE TABLE IF NOT EXISTS "EducacionPaymentAllocation" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "poolId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "confirmedByCaja" BOOLEAN NOT NULL DEFAULT false,
    "confirmedAt" TIMESTAMP(3),
    "confirmedByEmail" TEXT,
    CONSTRAINT "EducacionPaymentAllocation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "EducacionPaymentAllocation_poolId_saleId_key"
  ON "EducacionPaymentAllocation"("poolId", "saleId");
CREATE INDEX IF NOT EXISTS "EducacionPaymentAllocation_saleId_idx"
  ON "EducacionPaymentAllocation"("saleId");

ALTER TABLE "EducacionSale" ADD COLUMN IF NOT EXISTS "distributionPending" BOOLEAN NOT NULL DEFAULT false;

-- FKs (IF NOT EXISTS via DO block for idempotent re-runs in ensayo)
DO $$ BEGIN
  ALTER TABLE "EducacionPersonChannelRef"
    ADD CONSTRAINT "EducacionPersonChannelRef_personId_fkey"
    FOREIGN KEY ("personId") REFERENCES "EducacionPerson"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "EducacionPersonMatchReview"
    ADD CONSTRAINT "EducacionPersonMatchReview_candidatePersonId_fkey"
    FOREIGN KEY ("candidatePersonId") REFERENCES "EducacionPerson"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "EducacionOpportunity"
    ADD CONSTRAINT "EducacionOpportunity_beneficiaryPersonId_fkey"
    FOREIGN KEY ("beneficiaryPersonId") REFERENCES "EducacionPerson"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "EducacionCapture"
    ADD CONSTRAINT "EducacionCapture_opportunityId_fkey"
    FOREIGN KEY ("opportunityId") REFERENCES "EducacionOpportunity"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "EducacionOwnershipChange"
    ADD CONSTRAINT "EducacionOwnershipChange_opportunityId_fkey"
    FOREIGN KEY ("opportunityId") REFERENCES "EducacionOpportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "EducacionAttemptLog"
    ADD CONSTRAINT "EducacionAttemptLog_opportunityId_fkey"
    FOREIGN KEY ("opportunityId") REFERENCES "EducacionOpportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "EducacionPaymentAllocation"
    ADD CONSTRAINT "EducacionPaymentAllocation_poolId_fkey"
    FOREIGN KEY ("poolId") REFERENCES "EducacionPaymentPool"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "EducacionPaymentAllocation"
    ADD CONSTRAINT "EducacionPaymentAllocation_saleId_fkey"
    FOREIGN KEY ("saleId") REFERENCES "EducacionSale"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
