ALTER TABLE "EducacionOpportunity" ADD COLUMN "prospectiaConversationId" INTEGER;

UPDATE "EducacionOpportunity"
SET "prospectiaConversationId" = (payload #>> '{conversation,id}')::integer
WHERE channel = 'prospectia'
  AND CASE
    WHEN payload #>> '{conversation,id}' ~ '^[1-9][0-9]{0,9}$'
    THEN (payload #>> '{conversation,id}')::bigint <= 2147483647
    ELSE false
  END;

CREATE INDEX "EducacionOpportunity_prospectiaConversationId_idx"
  ON "EducacionOpportunity"("prospectiaConversationId");

CREATE TABLE "EducacionProspectiaStageSync" (
  "opportunityId" TEXT PRIMARY KEY REFERENCES "EducacionOpportunity"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  revision INTEGER NOT NULL DEFAULT 1,
  attempts INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastError" TEXT
);

CREATE INDEX "EducacionProspectiaStageSync_nextAttemptAt_idx"
  ON "EducacionProspectiaStageSync"("nextAttemptAt");

CREATE FUNCTION enqueue_educacion_prospectia_stage() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "EducacionProspectiaStageSync" ("opportunityId")
  VALUES (NEW.id)
  ON CONFLICT ("opportunityId") DO UPDATE SET
    revision = "EducacionProspectiaStageSync".revision + 1,
    attempts = 0,
    "nextAttemptAt" = CURRENT_TIMESTAMP,
    "lastError" = NULL;
  RETURN NEW;
END;
$$;

CREATE TRIGGER enqueue_educacion_prospectia_stage
AFTER UPDATE OF "stageSlug", "closeReason", "closedAt" ON "EducacionOpportunity"
FOR EACH ROW
WHEN (
  NEW.channel = 'prospectia' AND NEW."commercialAuthority" = 'one'
  AND (OLD."stageSlug" IS DISTINCT FROM NEW."stageSlug"
    OR OLD."closeReason" IS DISTINCT FROM NEW."closeReason"
    OR (OLD."closedAt" IS NULL) <> (NEW."closedAt" IS NULL))
)
EXECUTE FUNCTION enqueue_educacion_prospectia_stage();
