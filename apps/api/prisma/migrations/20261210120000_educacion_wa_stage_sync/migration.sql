-- Cola ONE → mali-whatsapp: la etapa que decide ONE se envía al ciclo vinculado de WA.
CREATE TABLE "EducacionWaStageSync" (
  "opportunityId" TEXT PRIMARY KEY REFERENCES "EducacionOpportunity"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  revision INTEGER NOT NULL DEFAULT 1,
  attempts INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastError" TEXT
);

CREATE INDEX "EducacionWaStageSync_nextAttemptAt_idx" ON "EducacionWaStageSync"("nextAttemptAt");

CREATE FUNCTION enqueue_educacion_wa_stage() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "EducacionWaStageSync" ("opportunityId")
  VALUES (NEW.id)
  ON CONFLICT ("opportunityId") DO UPDATE SET
    revision = "EducacionWaStageSync".revision + 1,
    attempts = 0,
    "nextAttemptAt" = CURRENT_TIMESTAMP,
    "lastError" = NULL;
  RETURN NEW;
END;
$$;

-- Los cambios que llegan de WA también se encolan: WA responde «sin cambio» (igual valor).
CREATE TRIGGER enqueue_educacion_wa_stage
AFTER UPDATE OF "stageSlug", "closeReason", "closedAt" ON "EducacionOpportunity"
FOR EACH ROW
WHEN (
  NEW."waCycleId" IS NOT NULL
  AND (OLD."stageSlug" IS DISTINCT FROM NEW."stageSlug"
    OR OLD."closeReason" IS DISTINCT FROM NEW."closeReason"
    OR (OLD."closedAt" IS NULL) <> (NEW."closedAt" IS NULL))
)
EXECUTE FUNCTION enqueue_educacion_wa_stage();
