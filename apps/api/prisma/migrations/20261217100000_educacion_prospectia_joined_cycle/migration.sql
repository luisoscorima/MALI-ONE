-- Un ciclo que nació por otro canal (web, mali-whatsapp) puede tener su conversación de Prospectia: también le devuelve la etapa.
DROP TRIGGER enqueue_educacion_prospectia_stage ON "EducacionOpportunity";
CREATE TRIGGER enqueue_educacion_prospectia_stage
AFTER UPDATE OF "stageSlug", "closeReason", "closedAt", "advisorEmail" ON "EducacionOpportunity"
FOR EACH ROW
WHEN (
  (NEW.channel = 'prospectia' OR NEW."prospectiaConversationId" IS NOT NULL) AND NEW."commercialAuthority" = 'one'
  AND (OLD."stageSlug" IS DISTINCT FROM NEW."stageSlug"
    OR OLD."closeReason" IS DISTINCT FROM NEW."closeReason"
    OR (OLD."closedAt" IS NULL) <> (NEW."closedAt" IS NULL)
    OR lower(OLD."advisorEmail") IS DISTINCT FROM lower(NEW."advisorEmail"))
)
EXECUTE FUNCTION enqueue_educacion_prospectia_stage();
