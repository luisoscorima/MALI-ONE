-- Catálogo de 10 etapas compartido con mali-whatsapp y Prospectia («Estados CRM» / mali_one_stage).
-- Conversión masiva: no es un cambio comercial, así que no se escribe en el historial de etapas.
ALTER TABLE "EducacionOpportunity" DISABLE TRIGGER education_stage_history;

UPDATE "EducacionOpportunity" SET "stageSlug" = CASE "stageSlug"
    WHEN 'nuevo' THEN 'por_contactar'
    WHEN 'esperando_respuesta' THEN 'contactado'
    WHEN 'en_conversacion' THEN 'evaluando'
    WHEN 'calificado' THEN 'evaluando'
    WHEN 'promesa_de_pago' THEN 'promesa_de_compra'
    WHEN 'promesa' THEN 'promesa_de_compra'
    WHEN 'convertido' THEN 'venta_exitosa'
    WHEN 'no_contesta' THEN 'sin_respuesta'
    WHEN 'perdido' THEN 'inactividad'
  END
WHERE "stageSlug" IN ('nuevo', 'esperando_respuesta', 'en_conversacion', 'calificado',
  'promesa_de_pago', 'promesa', 'convertido', 'no_contesta', 'perdido');

-- Pago reportado pasa de indicador a etapa. Una «venta exitosa» abierta (importada) espera a Caja.
UPDATE "EducacionOpportunity" SET "stageSlug" = 'pago_reportado'
WHERE "closedAt" IS NULL AND "stageSlug" <> 'pago_reportado'
  AND ("paymentReviewPending" = true OR "stageSlug" = 'venta_exitosa');

-- Etapas históricas importadas: negociación = Interesado; seguimiento = Evaluando.
UPDATE "EducacionOpportunity" SET "stageSlug" = 'interesado' WHERE "stageSlug" = 'negociacion';
UPDATE "EducacionOpportunity" SET "stageSlug" = 'evaluando' WHERE "stageSlug" = 'seguimiento';

UPDATE "EducacionOpportunity" SET "closeReason" = CASE "closeReason"
    WHEN 'no_contesta' THEN 'sin_respuesta'
    WHEN 'perdido' THEN 'inactividad'
    WHEN 'convertido' THEN 'venta_exitosa'
  END
WHERE "closeReason" IN ('no_contesta', 'perdido', 'convertido');

ALTER TABLE "EducacionOpportunity" ENABLE TRIGGER education_stage_history;

-- Nivela el atributo nuevo de Prospectia en todas las conversaciones vinculadas, no solo en las que cambiaron.
INSERT INTO "EducacionProspectiaStageSync" ("opportunityId")
SELECT id FROM "EducacionOpportunity"
WHERE channel = 'prospectia' AND "commercialAuthority" = 'one' AND "prospectiaConversationId" IS NOT NULL
ON CONFLICT ("opportunityId") DO UPDATE SET
  revision = "EducacionProspectiaStageSync".revision + 1,
  attempts = 0,
  "nextAttemptAt" = CURRENT_TIMESTAMP,
  "lastError" = NULL;
