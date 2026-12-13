-- La fase 2 guardaba el id del ciclo como si fuera el del chat. Conservamos esas
-- referencias históricas por separado, incluso si coinciden con el id de un chat real.
UPDATE "EducacionConversation"
SET "system" = 'mali_whatsapp_cycle'
WHERE "system" = 'mali_whatsapp';

-- El chat de mali-whatsapp lo informa la llegada. Prospectia y Anura siguen igual.
CREATE OR REPLACE FUNCTION educacion_remember_conversation() RETURNS trigger AS $$
BEGIN
  IF TG_TABLE_NAME = 'EducacionOpportunity' THEN
    IF NEW."prospectiaConversationId" IS NOT NULL THEN
      INSERT INTO "EducacionConversation" ("id", "opportunityId", "channel", "system", "externalId")
      VALUES (gen_random_uuid()::text, NEW."id", 'whatsapp', 'prospectia', NEW."prospectiaConversationId"::text)
      ON CONFLICT DO NOTHING;
    END IF;
  ELSIF NEW."opportunityId" IS NOT NULL AND NEW."externalSystem" = 'anura' AND NEW."externalRef" IS NOT NULL THEN
    INSERT INTO "EducacionConversation" ("id", "opportunityId", "channel", "system", "externalId")
    VALUES (gen_random_uuid()::text, NEW."opportunityId", 'llamada', 'anura', NEW."externalRef")
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
