-- El historial de etapas guarda quién (correo) y desde qué sistema (ONE, mali-whatsapp, Prospectia, Anura).
ALTER TABLE "EducacionOpportunity" ADD COLUMN "stageChangeSource" TEXT;

CREATE OR REPLACE FUNCTION record_education_stage_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."stageSlug" IS DISTINCT FROM OLD."stageSlug" THEN
    INSERT INTO "EducacionCrmActivity"
      ("id", "updatedAt", "opportunityId", "channel", "occurredAt", "actorEmail", "result", "notes", "externalSystem", "payload")
    VALUES (gen_random_uuid()::text, CURRENT_TIMESTAMP, NEW.id, 'stage', clock_timestamp(),
      COALESCE(NULLIF(NEW."stageChangeActor", ''), 'MALI ONE'), 'stage_changed',
      NULLIF(btrim(NEW."stageChangeNote"), ''), COALESCE(NULLIF(NEW."stageChangeSource", ''), 'mali_one'),
      jsonb_build_object('from', OLD."stageSlug", 'to', NEW."stageSlug"));
  END IF;
  NEW."stageChangeActor" := NULL;
  NEW."stageChangeNote" := NULL;
  NEW."stageChangeSource" := NULL;
  RETURN NEW;
END;
$$;
DROP TRIGGER education_stage_history ON "EducacionOpportunity";
CREATE TRIGGER education_stage_history BEFORE UPDATE OF "stageSlug", "stageChangeActor", "stageChangeNote", "stageChangeSource"
  ON "EducacionOpportunity" FOR EACH ROW EXECUTE FUNCTION record_education_stage_change();

-- Registros anteriores: el sistema iba dentro del texto del autor.
UPDATE "EducacionCrmActivity" SET "externalSystem" = 'mali_whatsapp'
  WHERE channel = 'stage' AND "actorEmail" = 'mali-whatsapp';
UPDATE "EducacionCrmActivity" SET "externalSystem" = 'anura'
  WHERE channel = 'stage' AND "actorEmail" = 'Anura';
UPDATE "EducacionCrmActivity" SET "externalSystem" = 'prospectia',
  "actorEmail" = COALESCE(substring("actorEmail" FROM '^Prospectia \(asesor asignado: (.+)\)$'), "actorEmail")
  WHERE channel = 'stage' AND "actorEmail" LIKE 'Prospectia%';

-- Las colas hacia WA y Prospectia también envían el asesor.
DROP TRIGGER enqueue_educacion_wa_stage ON "EducacionOpportunity";
CREATE TRIGGER enqueue_educacion_wa_stage
AFTER UPDATE OF "stageSlug", "closeReason", "closedAt", "advisorEmail" ON "EducacionOpportunity"
FOR EACH ROW
WHEN (
  NEW."waCycleId" IS NOT NULL
  AND (OLD."stageSlug" IS DISTINCT FROM NEW."stageSlug"
    OR OLD."closeReason" IS DISTINCT FROM NEW."closeReason"
    OR (OLD."closedAt" IS NULL) <> (NEW."closedAt" IS NULL)
    OR lower(OLD."advisorEmail") IS DISTINCT FROM lower(NEW."advisorEmail"))
)
EXECUTE FUNCTION enqueue_educacion_wa_stage();

DROP TRIGGER enqueue_educacion_prospectia_stage ON "EducacionOpportunity";
CREATE TRIGGER enqueue_educacion_prospectia_stage
AFTER UPDATE OF "stageSlug", "closeReason", "closedAt", "advisorEmail" ON "EducacionOpportunity"
FOR EACH ROW
WHEN (
  NEW.channel = 'prospectia' AND NEW."commercialAuthority" = 'one'
  AND (OLD."stageSlug" IS DISTINCT FROM NEW."stageSlug"
    OR OLD."closeReason" IS DISTINCT FROM NEW."closeReason"
    OR (OLD."closedAt" IS NULL) <> (NEW."closedAt" IS NULL)
    OR lower(OLD."advisorEmail") IS DISTINCT FROM lower(NEW."advisorEmail"))
)
EXECUTE FUNCTION enqueue_educacion_prospectia_stage();
