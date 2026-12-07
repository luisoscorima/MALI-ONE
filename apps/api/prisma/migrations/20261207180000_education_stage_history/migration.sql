ALTER TABLE "EducacionOpportunity" ADD COLUMN "stageChangeActor" TEXT, ADD COLUMN "stageChangeNote" TEXT;

CREATE FUNCTION record_education_stage_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."stageSlug" IS DISTINCT FROM OLD."stageSlug" THEN
    INSERT INTO "EducacionCrmActivity"
      ("id", "updatedAt", "opportunityId", "channel", "occurredAt", "actorEmail", "result", "notes", "externalSystem", "payload")
    VALUES (gen_random_uuid()::text, CURRENT_TIMESTAMP, NEW.id, 'stage', clock_timestamp(),
      COALESCE(NULLIF(NEW."stageChangeActor", ''), 'MALI ONE'), 'stage_changed',
      NULLIF(btrim(NEW."stageChangeNote"), ''), 'mali_one',
      jsonb_build_object('from', OLD."stageSlug", 'to', NEW."stageSlug"));
  END IF;
  NEW."stageChangeActor" := NULL;
  NEW."stageChangeNote" := NULL;
  RETURN NEW;
END;
$$;
CREATE TRIGGER education_stage_history BEFORE UPDATE OF "stageSlug", "stageChangeActor", "stageChangeNote"
  ON "EducacionOpportunity" FOR EACH ROW EXECUTE FUNCTION record_education_stage_change();
