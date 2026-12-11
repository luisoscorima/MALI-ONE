-- Fecha de asignación del asesor actual: 3 días en Por contactar desde la asignación → para reasignar.
ALTER TABLE "EducacionOpportunity" ADD COLUMN "assignedAt" TIMESTAMP(3);

-- Último cambio de asesor hacia el titular actual; sin historial, la apertura del ciclo.
UPDATE "EducacionOpportunity" o
SET "assignedAt" = COALESCE((
  SELECT max(c."createdAt") FROM "EducacionOwnershipChange" c
  WHERE c."opportunityId" = o.id AND lower(c."toEmail") = lower(o."advisorEmail")
), o."createdAt")
WHERE o."advisorEmail" IS NOT NULL AND o."advisorEmail" <> '';

CREATE INDEX "EducacionOpportunity_stageSlug_assignedAt_idx" ON "EducacionOpportunity"("stageSlug", "assignedAt");

-- Todo escritor (ONE, WA, Prospectia, conciliación) pasa por aquí: la fecha no depende de cada servicio.
CREATE OR REPLACE FUNCTION set_educacion_assigned_at() RETURNS trigger AS $$
BEGIN
  IF NULLIF(NEW."advisorEmail", '') IS NULL THEN
    NEW."assignedAt" := NULL;
  ELSIF TG_OP = 'INSERT' OR lower(COALESCE(OLD."advisorEmail", '')) IS DISTINCT FROM lower(NEW."advisorEmail") THEN
    -- TIMESTAMP(3) de Prisma guarda UTC, sin zona horaria.
    NEW."assignedAt" := now() AT TIME ZONE 'UTC';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER educacion_assigned_at
BEFORE INSERT OR UPDATE OF "advisorEmail" ON "EducacionOpportunity"
FOR EACH ROW EXECUTE FUNCTION set_educacion_assigned_at();
