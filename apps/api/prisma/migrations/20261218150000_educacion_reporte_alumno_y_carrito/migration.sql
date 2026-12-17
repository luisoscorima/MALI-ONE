-- Alumno del pago (el beneficiario del ciclo al reportar) y carrito: todos los cursos pagados con una operación.
ALTER TABLE "EducacionPaymentReport" ADD COLUMN "participantId" TEXT;
ALTER TABLE "EducacionPaymentReport" ADD COLUMN "soldItems" JSONB;
-- Los reportes anteriores fueron del beneficiario de su ciclo (o del contacto si no había otro).
UPDATE "EducacionPaymentReport" r SET "participantId" = COALESCE(o."beneficiaryPersonId", o."personId")
FROM "EducacionOpportunity" o WHERE o.id = r."opportunityId" AND r."participantId" IS NULL;
