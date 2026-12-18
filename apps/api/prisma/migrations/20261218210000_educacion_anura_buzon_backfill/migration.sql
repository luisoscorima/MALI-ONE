-- Llamadas de Anura ya guardadas: saliente «contestada» con menos de 5 s cobrados = buzón de voz (misma regla que mapResult).
-- Es un toque sin respuesta: se deshace el reinicio de toques que causó al tomarse como respuesta del cliente.

-- Las filas antiguas sin payload guardan los segundos al final de la nota («… · 3s»).
CREATE TEMP TABLE buzon AS
SELECT "id", "opportunityId", "externalRef", "occurredAt"
FROM "EducacionCrmActivity"
WHERE "externalSystem" = 'anura' AND "channel" = 'call' AND "direction" = 'outbound' AND "result" = 'reached'
  AND COALESCE(substring("payload"->>'billSeconds' from '^\d+'), substring("notes" from '· (\d+)s$'))::numeric < 5;

UPDATE "EducacionCrmActivity" SET "result" = 'left_voicemail', "updatedAt" = NOW() WHERE "id" IN (SELECT "id" FROM buzon);

UPDATE "EducacionAttemptLog" a SET "notes" = 'Buzón de voz'
FROM buzon b
WHERE a."opportunityId" = b."opportunityId" AND a."externalRef" = b."externalRef"
  AND a."platform" = 'anura' AND a."notes" = 'Llamada contestada';

-- Ciclos abiertos con buzón y la última respuesta real del cliente: otra llamada contestada o entrante, un mensaje de
-- WhatsApp, o la última interacción si quedó a cargo del equipo (única huella de una respuesta por Prospectia).
CREATE TEMP TABLE ciclo_buzon AS
SELECT o."id", b.ultimo, o."prospectiaConversationId" IS NOT NULL AS con_prospectia,
  GREATEST(
    (SELECT MAX(c."occurredAt") FROM "EducacionCrmActivity" c
     WHERE c."opportunityId" = o."id" AND (c."result" = 'reached' OR c."direction" = 'inbound')),
    (SELECT MAX(e."occurredAt") FROM "EducacionChannelEvent" e
     WHERE e."eventType" IN ('wa.message.inbound', 'wa.message.ambiguous')
       AND (e."payload"->>'waCycleId' = o."waCycleId"::text
         OR e."payload"->'opportunityCandidates' @> to_jsonb(o."waCycleId")
         OR e."payload"->>'conversationId' IN (SELECT v."externalId" FROM "EducacionConversation" v
           WHERE v."opportunityId" = o."id" AND v."system" = 'mali_whatsapp'))),
    CASE WHEN o."inactivitySide" = 'team'
      AND NOT EXISTS (SELECT 1 FROM buzon x WHERE x."opportunityId" = o."id" AND x."occurredAt" = o."lastInteractionAt")
      THEN o."lastInteractionAt" END
  ) AS respuesta
FROM "EducacionOpportunity" o
-- Solo buzones registrados como toque: las llamadas anteriores a esa regla nunca sumaron ni reiniciaron.
JOIN (SELECT "opportunityId", MAX("createdAt") AS ultimo FROM "EducacionAttemptLog" a
  WHERE a."platform" = 'anura' AND a."notes" = 'Buzón de voz' GROUP BY 1) b ON b."opportunityId" = o."id"
WHERE o."closedAt" IS NULL;

-- Vuelve a contar un toque por canal y día, como recordTouch, desde esa respuesta hasta el último buzón.
-- Con Prospectia no se sabe cuándo respondió antes: ahí solo se recuperan los buzones.
UPDATE "EducacionAttemptLog" SET "countsTowardLimit" = true
WHERE "id" IN (
  SELECT "id" FROM (
    SELECT DISTINCT ON (a."opportunityId", a."dayKey", a."kind", CASE WHEN a."kind" = 'call' THEN '' ELSE a."platform" END)
      a."id", a."countsTowardLimit"
    FROM "EducacionAttemptLog" a
    JOIN ciclo_buzon c ON c."id" = a."opportunityId"
    WHERE a."countsTowardLimit" OR (
      a."createdAt" <= c.ultimo AND (c.respuesta IS NULL OR a."createdAt" > c.respuesta)
      AND (NOT c.con_prospectia OR a."notes" = 'Buzón de voz'))
    ORDER BY a."opportunityId", a."dayKey", a."kind", CASE WHEN a."kind" = 'call' THEN '' ELSE a."platform" END,
      a."countsTowardLimit" DESC, a."createdAt"
  ) t WHERE NOT "countsTowardLimit"
);

-- No se llena "eighthAttemptAt": el backfill no cierra ciclos. Con 8 o más, el siguiente toque inicia la espera de 24 h.
UPDATE "EducacionOpportunity" o
SET "totalCallAttempts" = t.llamadas, "totalMessageAttempts" = t.mensajes,
  -- Si la última interacción fue el buzón, el último en actuar fue el equipo, no el cliente.
  "inactivitySide" = CASE WHEN o."inactivitySide" = 'team'
    AND EXISTS (SELECT 1 FROM buzon x WHERE x."opportunityId" = o."id" AND x."occurredAt" = o."lastInteractionAt")
    THEN 'lead' ELSE o."inactivitySide" END
FROM (
  SELECT a."opportunityId",
    COUNT(*) FILTER (WHERE a."kind" = 'call') AS llamadas, COUNT(*) FILTER (WHERE a."kind" = 'messaging') AS mensajes
  FROM "EducacionAttemptLog" a JOIN ciclo_buzon c ON c."id" = a."opportunityId"
  WHERE a."countsTowardLimit" GROUP BY 1
) t
WHERE o."id" = t."opportunityId";

DROP TABLE ciclo_buzon;
DROP TABLE buzon;
