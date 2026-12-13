-- Captación de leads: Fuente → Medio → Campaña o Detalle, más «Recibido por». Fase 2 (solo ONE).

-- Fuentes (lista editable en ONE).
CREATE TABLE "EducacionLeadSource" (
  "slug" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EducacionLeadSource_pkey" PRIMARY KEY ("slug")
);
INSERT INTO "EducacionLeadSource" ("slug", "label", "sortOrder") VALUES
  ('meta', 'Meta', 1), ('tiktok', 'TikTok', 2), ('web_mali', 'Web MALI', 3), ('redes_sociales', 'Redes sociales', 4),
  ('impresos', 'Impresos', 5), ('correo', 'Correo', 6), ('directo', 'Directo', 7), ('sin_dato', 'Sin dato', 8)
ON CONFLICT ("slug") DO NOTHING;

-- Llegada = captura ampliada.
ALTER TABLE "EducacionCapture"
  ADD COLUMN "system" TEXT,
  ADD COLUMN "sourceSlug" TEXT,
  ADD COLUMN "medium" TEXT,
  ADD COLUMN "campaign" TEXT,
  ADD COLUMN "detail" TEXT,
  ADD COLUMN "arrivedAt" TIMESTAMP(3);

-- Captación del ciclo = copia de la primera llegada. La rellena EducacionCaptacionService (mismo código que los leads nuevos).
ALTER TABLE "EducacionOpportunity"
  ADD COLUMN "captureSourceSlug" TEXT,
  ADD COLUMN "captureMedium" TEXT,
  ADD COLUMN "captureCampaign" TEXT,
  ADD COLUMN "captureDetail" TEXT,
  ADD COLUMN "captureSystem" TEXT,
  ADD COLUMN "captureAt" TIMESTAMP(3);
CREATE INDEX "EducacionOpportunity_captureSourceSlug_idx" ON "EducacionOpportunity"("captureSourceSlug");
CREATE INDEX "EducacionOpportunity_captureMedium_idx" ON "EducacionOpportunity"("captureMedium");

-- Un contacto (p. ej. de Prospectia) puede volver con un ciclo nuevo tras cerrar el anterior: único solo entre abiertos.
DROP INDEX "EducacionOpportunity_channel_externalId_key";
CREATE INDEX "EducacionOpportunity_channel_externalId_idx" ON "EducacionOpportunity"("channel", "externalId");
CREATE UNIQUE INDEX "EducacionOpportunity_channel_externalId_open_key"
  ON "EducacionOpportunity"("channel", "externalId") WHERE "closedAt" IS NULL;

-- Fuente y campaña de cada enlace de WhatsApp creado en ONE.
ALTER TABLE "ShortLink" ADD COLUMN "leadSourceSlug" TEXT, ADD COLUMN "leadCampaign" TEXT;
-- Fuente aprobada el 12 de diciembre de 2026 por etiqueta (redireccionamiento y prospectia se eligen a mano).
UPDATE "ShortLink" SET "leadSourceSlug" = CASE
    WHEN lower(tags[1]) IN ('ca-rrss', 'ep-rrss') OR (cardinality(tags) = 0 AND slug = 'literatura-infantil') THEN 'redes_sociales'
    WHEN lower(tags[1]) ~ '^(mailing|boletin)' THEN 'correo'
    WHEN lower(tags[1]) = 'wsp-web' THEN 'web_mali'
    WHEN lower(tags[1]) ~ '(brochure|banner|volante|afiche|roll-screen|vitrina|ficha|^lima-v27$)' THEN 'impresos'
  END
WHERE type = 'WHATSAPP' AND "leadSourceSlug" IS NULL;

-- Conversaciones y llamadas del ciclo.
CREATE TABLE "EducacionConversation" (
  "id" TEXT NOT NULL,
  "opportunityId" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "system" TEXT NOT NULL,
  "externalId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EducacionConversation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EducacionConversation_opportunityId_fkey" FOREIGN KEY ("opportunityId")
    REFERENCES "EducacionOpportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "EducacionConversation_opportunityId_system_externalId_key"
  ON "EducacionConversation"("opportunityId", "system", "externalId");
CREATE INDEX "EducacionConversation_system_externalId_idx" ON "EducacionConversation"("system", "externalId");

-- Un solo lugar registra las conversaciones, sea cual sea el código que enlaza el chat o la llamada.
CREATE OR REPLACE FUNCTION educacion_remember_conversation() RETURNS trigger AS $$
BEGIN
  IF TG_TABLE_NAME = 'EducacionOpportunity' THEN
    IF NEW."waCycleId" IS NOT NULL THEN
      INSERT INTO "EducacionConversation" ("id", "opportunityId", "channel", "system", "externalId")
      VALUES (gen_random_uuid()::text, NEW."id", 'whatsapp', 'mali_whatsapp', NEW."waCycleId"::text)
      ON CONFLICT DO NOTHING;
    END IF;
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

CREATE TRIGGER educacion_opportunity_conversation
  AFTER INSERT OR UPDATE OF "waCycleId", "prospectiaConversationId" ON "EducacionOpportunity"
  FOR EACH ROW EXECUTE FUNCTION educacion_remember_conversation();
CREATE TRIGGER educacion_activity_conversation
  AFTER INSERT OR UPDATE OF "opportunityId", "externalRef" ON "EducacionCrmActivity"
  FOR EACH ROW EXECUTE FUNCTION educacion_remember_conversation();

INSERT INTO "EducacionConversation" ("id", "opportunityId", "channel", "system", "externalId", "createdAt")
SELECT gen_random_uuid()::text, "id", 'whatsapp', 'mali_whatsapp', "waCycleId"::text, "createdAt"
FROM "EducacionOpportunity" WHERE "waCycleId" IS NOT NULL
ON CONFLICT DO NOTHING;
INSERT INTO "EducacionConversation" ("id", "opportunityId", "channel", "system", "externalId", "createdAt")
SELECT gen_random_uuid()::text, "id", 'whatsapp', 'prospectia', "prospectiaConversationId"::text, "createdAt"
FROM "EducacionOpportunity" WHERE "prospectiaConversationId" IS NOT NULL
ON CONFLICT DO NOTHING;
INSERT INTO "EducacionConversation" ("id", "opportunityId", "channel", "system", "externalId", "createdAt")
SELECT gen_random_uuid()::text, "opportunityId", 'llamada', 'anura', "externalRef", min("occurredAt")
FROM "EducacionCrmActivity"
WHERE "externalSystem" = 'anura' AND "opportunityId" IS NOT NULL AND "externalRef" IS NOT NULL
GROUP BY "opportunityId", "externalRef"
ON CONFLICT DO NOTHING;
