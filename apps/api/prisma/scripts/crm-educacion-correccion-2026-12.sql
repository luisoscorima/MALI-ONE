-- Corrección de datos del CRM Educación en la base de MALI ONE (diciembre de 2026).
-- Ejecutar DESPUÉS de publicar el código que guarda las respuestas largas de WhatsApp, y una sola vez:
--   psql -v ON_ERROR_STOP=1 -f crm-educacion-correccion-2026-12.sql            → ensayo: cuenta y deshace
--   psql -v ON_ERROR_STOP=1 -v aplicar=1 -f crm-educacion-correccion-2026-12.sql → guarda
-- No borra nada. Las filas anteriores quedan en respaldo.educacion_ciclos_202612. Repetirlo no cambia nada más.
\if :{?aplicar}
\else
  \set aplicar 0
\endif
BEGIN;
SET LOCAL lock_timeout = '10s';
CREATE SCHEMA IF NOT EXISTS respaldo;

CREATE TEMP TABLE correccion (id text PRIMARY KEY, caso text NOT NULL, mensaje timestamp) ON COMMIT DROP;

-- 1. Cerrados por inactividad aunque el cliente había escrito dentro del plazo (30 días; 60 en EP) y sin otro ciclo abierto.
--    La fecha es la de su último mensaje en mali-whatsapp.
INSERT INTO correccion
SELECT o.id, 'reabrir', v.mensaje::timestamp
FROM (VALUES
  ('cmwmvvz8p00ynpn01s8b5zr2i', '2026-11-05 03:13:33'),
  ('cmwmwpdfq0337pn01l3b8mf83', '2026-11-06 17:37:22'),
  ('cmwmxa4u80463pn010f76ykwh', '2026-11-07 16:31:01'),
  ('cmwmy1inh05w8pn015gsrggft', '2026-12-10 21:37:03'),
  ('cmxlk1wg106ihp507ew07glgr', '2026-10-23 21:01:31'),
  ('cmxlk1xfa06kxp5074kdq7npt', '2026-10-28 00:03:11'),
  ('cmxlk1y4d06n5p507eh8zs9rg', '2026-10-22 15:46:38'),
  ('cmxlk2gsk081zp507fbnejjwc', '2026-10-23 19:38:02'),
  ('cmxlk34mq09jpp5075e08jiey', '2026-11-03 12:45:03'),
  ('cmxlk3kzk0anrp5074fxsjv2v', '2026-10-25 14:56:57'),
  ('cmxlk3mgp0arkp507zfxsu5x4', '2026-10-24 15:57:08'),
  ('cmxlk3nde0au2p507bts4vqat', '2026-11-13 02:20:08'),
  ('cmxlk64aw0gzpp5073292raj2', '2026-11-14 15:20:57'),
  ('cmxlk9g2l0o7vp507jx3neq9t', '2026-11-16 14:24:38'),
  ('cmxlk9v7b0p2ip507unh6c95v', '2026-10-27 21:10:50'),
  ('cmxlkd2460vkkp50773zji6q0', '2026-11-06 16:10:10'),
  ('cmxlkfbon103wp5078huq6ie7', '2026-10-30 16:50:56'),
  ('cmxlkg7wy11wlp507viq4puco', '2026-11-07 02:00:52'),
  ('cmxlkghvs12l1p5075ol9pf6j', '2026-11-08 14:19:43'),
  ('cmxlkiqyg15i9p507sl8albny', '2026-10-21 15:33:01'),
  ('cmxlkitku15m5p50712m19yjl', '2026-11-13 05:33:08'),
  ('cmxlkjt2z16j2p507fap6m67x', '2026-10-16 19:21:25'),
  ('cmxlklnhc174dp5074l8569uk', '2026-10-28 19:11:57'),
  ('cmxlkloty1754p50798q85289', '2026-11-04 15:19:25'),
  ('cmxlkm67c17dkp507ym4bao8d', '2026-10-28 16:50:29'),
  ('cmxlknknh1993p507dt22tdlu', '2026-11-25 15:27:11'),
  ('cmxlknurr19vap507ok8rxhe6', '2026-10-26 17:35:46'),
  ('cmxlknvcv19wsp507ld7i36nx', '2026-10-17 21:27:18'),
  ('cmxlko6uj1am4p507kbci2pqo', '2026-10-17 15:44:10'),
  ('cmxlkp04a1c80p507fvmf6nob', '2026-10-23 19:23:22'),
  ('cmxlkvnjb1mfzp507bc4z5427', '2026-11-07 21:11:37'),
  ('cmxlkw2th1ne8p507swcyelu1', '2026-10-14 20:10:52'),
  ('cmxlkx7ei1qkhp5078w1rc328', '2026-10-28 14:48:40'),
  ('cmxll18ix1vzdp507kgntdy92', '2026-11-02 18:01:54'),
  ('cmxll1gx51wnxp507mvmiqfvo', '2026-10-15 21:35:47'),
  ('cmxll1uae1xc8p507ukyr4mc7', '2026-10-28 17:41:07'),
  ('cmxll2dk41yi9p5073mf0pigu', '2026-10-24 20:41:47'),
  ('cmxll2f9u1ylqp5072xz4qi5z', '2026-10-21 19:03:00'),
  ('cmxll2ix11yv6p507svsdlesn', '2026-10-14 23:29:06'),
  ('cmxll352u20eop507hxk5vdbm', '2026-11-03 19:04:53'),
  ('cmxll86og2c7sp507qp5mjntn', '2026-11-16 16:44:49'),
  ('cmxll8qah2dk0p507rybq22fm', '2026-11-12 00:47:11'),
  ('cmxllanmz2i2lp5073hga8byp', '2026-11-12 18:00:11'),
  ('cmxllg0hs2w3fp507h6hwyv2g', '2026-12-05 23:24:00'),
  ('cmxn947p7336rp507p3e9yvyw', '2026-12-14 12:31:01')
) v(id, mensaje)
JOIN "EducacionOpportunity" o ON o.id = v.id
WHERE o."closeReason" = 'inactividad' AND o."closedAt" IS NOT NULL
  AND v.mensaje::timestamp > now() - CASE WHEN o.category = 'ep' THEN interval '60 days' ELSE interval '30 days' END
  AND NOT EXISTS (SELECT 1 FROM "EducacionOpportunity" x WHERE x."personId" = o."personId" AND x."closedAt" IS NULL);

-- 2. Importados de Prospectia en «Sin respuesta» (etapa de cierre) pero abiertos: vuelven a Contactado.
--    Si nadie escribe, el cierre por inactividad los cierra en su plazo.
INSERT INTO correccion
SELECT id, 'contactado' FROM "EducacionOpportunity" WHERE "closedAt" IS NULL AND "stageSlug" = 'sin_respuesta';

-- 3. Varios ciclos abiertos de la misma persona y programa con el mismo curso o sin curso: Coordinación decide cuál queda.
INSERT INTO correccion
SELECT o.id, 'revisar' FROM "EducacionOpportunity" o
WHERE o."closedAt" IS NULL AND NOT o."requiresReview" AND EXISTS (
  SELECT 1 FROM "EducacionOpportunity" x
  WHERE x.id <> o.id AND x."personId" = o."personId" AND x.category = o.category AND x."closedAt" IS NULL
    AND (lower(btrim(coalesce(x."interestCourse", ''))) = lower(btrim(coalesce(o."interestCourse", '')))
      OR btrim(coalesce(x."interestCourse", '')) = '' OR btrim(coalesce(o."interestCourse", '')) = ''))
ON CONFLICT DO NOTHING;

SELECT caso, count(*) FROM correccion GROUP BY caso ORDER BY caso;

CREATE TABLE IF NOT EXISTS respaldo.educacion_ciclos_202612 (id text, caso text, guardado timestamptz DEFAULT now(), fila jsonb);
INSERT INTO respaldo.educacion_ciclos_202612 (id, caso, fila)
SELECT c.id, c.caso, to_jsonb(o) FROM correccion c JOIN "EducacionOpportunity" o USING (id);

UPDATE "EducacionOpportunity" o SET
  "closedAt" = NULL, "closeReason" = NULL,
  "stageSlug" = COALESCE((SELECT a.payload->>'from' FROM "EducacionCrmActivity" a
    WHERE a."opportunityId" = o.id AND a.channel = 'stage' AND a.payload->>'to' = 'inactividad'
      AND a.payload->>'from' NOT IN ('sin_respuesta', 'inactividad', 'no_interesado', 'perdido', 'venta_exitosa')
    ORDER BY a."occurredAt" DESC LIMIT 1), 'contactado'),
  "lastInteractionAt" = GREATEST(o."lastInteractionAt", c.mensaje), "inactivitySide" = 'team',
  "nextActionOwnerEmail" = o."advisorEmail", "cameWithInbound" = true,
  "stageChangeActor" = 'MALI ONE', "stageChangeSource" = 'mali_one',
  "stageChangeNote" = 'Corrección: el cliente había escrito dentro del plazo', "updatedAt" = now()
FROM correccion c WHERE c.id = o.id AND c.caso = 'reabrir';

UPDATE "EducacionOpportunity" o SET
  "stageSlug" = 'contactado', "stageChangeActor" = 'MALI ONE', "stageChangeSource" = 'mali_one',
  "stageChangeNote" = 'Corrección: estaba abierto en una etapa de cierre', "updatedAt" = now()
FROM correccion c WHERE c.id = o.id AND c.caso = 'contactado';

UPDATE "EducacionOpportunity" o SET "requiresReview" = true, "updatedAt" = now()
FROM correccion c WHERE c.id = o.id AND c.caso = 'revisar';

\if :aplicar
COMMIT;
\else
ROLLBACK;
\endif
