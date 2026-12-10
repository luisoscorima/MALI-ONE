-- Llamada de Anura contestada = primer contacto: los ciclos aún en Por contactar pasan a Contactado.
-- stageChangeActor deja el cambio en el historial de etapas (trigger education_stage_history).
UPDATE "EducacionOpportunity" o
SET "stageSlug" = 'contactado', "stageChangeActor" = 'Anura', "stageChangeNote" = 'Llamada contestada'
WHERE o."stageSlug" = 'por_contactar' AND o."closedAt" IS NULL AND NOT o."paymentReviewPending"
  AND EXISTS (
    SELECT 1 FROM "EducacionCrmActivity" a
    WHERE (a."opportunityId" = o.id OR (o."waCycleId" IS NOT NULL AND a."waCycleId" = o."waCycleId"))
      AND a."externalSystem" = 'anura' AND a.result = 'reached'
  );
