-- Reabre en MALI ONE 3 ciclos que la migración cerró por inactividad aunque hubo actividad en mali-whatsapp después del
-- cierre (18/12/2026). Uno es Valeria (51938104896): su mensaje llegó junto al aviso histórico y quedó con hora anterior
-- al cierre. El código que corrige esa carrera va aparte; este script solo repara los 3 que ya pasaron.
--   psql -v ON_ERROR_STOP=1 -f crm-educacion-reabrir-migracion-2026-12-18.sql            → ensayo: cuenta y deshace
--   psql -v ON_ERROR_STOP=1 -v aplicar=1 -f crm-educacion-reabrir-migracion-2026-12-18.sql → guarda
-- No borra nada. Las filas anteriores quedan en respaldo.educacion_ciclos_202612. Repetirlo no cambia nada más.
\if :{?aplicar}
\else
  \set aplicar 0
\endif
BEGIN;
SET LOCAL lock_timeout = '10s';
CREATE SCHEMA IF NOT EXISTS respaldo;

-- Etapa abierta que hoy muestra mali-whatsapp (así la sincronización no la cambia) y última actividad allá.
CREATE TEMP TABLE correccion (id text PRIMARY KEY, etapa text NOT NULL, mensaje timestamptz NOT NULL) ON COMMIT DROP;
INSERT INTO correccion
SELECT o.id, v.etapa, v.mensaje::timestamptz
FROM (VALUES
  ('cmxlk1pum05zep5078xuitcxy', 'contactado', '2026-12-16 20:41:39+00'),    -- ciclo WA 3155
  ('cmxll2hji1yrmp507dhqudmou', 'contactado', '2026-12-16 20:41:41+00'),    -- ciclo WA 14927
  ('cmxryyc90025nqp07y95z929r', 'por_contactar', '2026-12-17 19:46:33+00')  -- ciclo WA 21896, Valeria
) v(id, etapa, mensaje)
JOIN "EducacionOpportunity" o ON o.id = v.id
WHERE o."closedAt" IS NOT NULL AND o."closeReason" = 'inactividad' AND v.mensaje::timestamptz > o."closedAt"
  AND (SELECT a."externalSystem" FROM "EducacionCrmActivity" a
       WHERE a."opportunityId" = o.id AND a.channel = 'stage' ORDER BY a."occurredAt" DESC LIMIT 1) = 'migracion_inactividad'
  AND NOT EXISTS (SELECT 1 FROM "EducacionOpportunity" x
    WHERE x."personId" = o."personId" AND x.category = o.category AND x."closedAt" IS NULL);

SELECT 'reabrir' AS caso, count(*) FROM correccion;

CREATE TABLE IF NOT EXISTS respaldo.educacion_ciclos_202612 (id text, caso text, guardado timestamptz DEFAULT now(), fila jsonb);
INSERT INTO respaldo.educacion_ciclos_202612 (id, caso, fila)
SELECT c.id, 'reabrir_migracion_1218', to_jsonb(o) FROM correccion c JOIN "EducacionOpportunity" o USING (id);

UPDATE "EducacionOpportunity" o SET
  "closedAt" = NULL, "closeReason" = NULL, "stageSlug" = c.etapa,
  "lastInteractionAt" = GREATEST(o."lastInteractionAt", c.mensaje), "inactivitySide" = 'team',
  "nextActionOwnerEmail" = o."advisorEmail",
  "nextActionType" = CASE WHEN c.etapa = 'por_contactar' THEN 'primer_contacto' ELSE o."nextActionType" END,
  "nextActionAt" = CASE WHEN c.etapa = 'por_contactar' THEN c.mensaje ELSE o."nextActionAt" END,
  "stageChangeActor" = 'MALI ONE', "stageChangeSource" = 'mali_one',
  "stageChangeNote" = 'Corrección: hubo actividad en mali-whatsapp después del cierre de la migración', "updatedAt" = now()
FROM correccion c WHERE c.id = o.id;

\if :aplicar
COMMIT;
\else
ROLLBACK;
\endif
