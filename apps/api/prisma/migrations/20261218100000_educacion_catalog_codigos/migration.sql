-- Códigos del «Generador de códigos de cursos» (Excel del 15/12/2026). Plantilla: LINEA-CODIGO-M-MMAA o -VVVV.
-- Línea: CAC Cursos de Arte, DCC Diseño y Comunicaciones, ACL Cursos Libres (Arte y Cultura), ACP programa de Gestión Cultural.
-- Se cruza por nombre (sin tildes ni mayúsculas). Nada se borra; los cursos que no existían entran inactivos
-- (no salen en la web ni en los enlaces hasta que alguien los active en el catálogo).
ALTER TABLE "EducacionCatalogArea" ADD COLUMN "codigo" TEXT;
ALTER TABLE "EducacionCatalogCurso" ADD COLUMN "codigo" TEXT;
ALTER TABLE "EducacionCatalogPrograma" ADD COLUMN "codigo" TEXT;
CREATE UNIQUE INDEX "EducacionCatalogArea_codigo_key" ON "EducacionCatalogArea"("codigo");
CREATE UNIQUE INDEX "EducacionCatalogCurso_codigo_key" ON "EducacionCatalogCurso"("codigo");
CREATE UNIQUE INDEX "EducacionCatalogPrograma_codigo_key" ON "EducacionCatalogPrograma"("codigo");

UPDATE "EducacionCatalogArea" SET "codigo" = 'CAC' WHERE "id" = (SELECT a."id" FROM "EducacionCatalogArea" a
  WHERE btrim(regexp_replace(lower(translate(a."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) = 'cursos de arte'
  ORDER BY (SELECT count(*) FROM "EducacionCatalogCurso" c WHERE c."areaId" = a."id") DESC LIMIT 1);
UPDATE "EducacionCatalogArea" SET "codigo" = 'DCC' WHERE "id" = (SELECT a."id" FROM "EducacionCatalogArea" a
  WHERE btrim(regexp_replace(lower(translate(a."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) = 'diseno y comunicaciones'
  ORDER BY (SELECT count(*) FROM "EducacionCatalogCurso" c WHERE c."areaId" = a."id") DESC LIMIT 1);
UPDATE "EducacionCatalogArea" SET "codigo" = 'ACL' WHERE "id" = (SELECT a."id" FROM "EducacionCatalogArea" a
  WHERE btrim(regexp_replace(lower(translate(a."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) = 'arte y cultura'
  ORDER BY (SELECT count(*) FROM "EducacionCatalogCurso" c WHERE c."areaId" = a."id") DESC LIMIT 1);
UPDATE "EducacionCatalogPrograma" SET "codigo" = 'PEGC' WHERE "id" = (SELECT p."id" FROM "EducacionCatalogPrograma" p
  WHERE btrim(regexp_replace(lower(translate(p."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) = 'programa de especializacion de gestion cultural' ORDER BY p."activo" DESC, p."createdAt" LIMIT 1);
UPDATE "EducacionCatalogCurso" SET "codigo" = 'AXSA' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('axe y samba') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'AXSA');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'BACH' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('bachata') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'BACH');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'BALL' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('ballet') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'BALL');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'BASK' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('basketball') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'BASK');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'CAAR' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('caligrafia artistica') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CAAR');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'CAPO' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('caporales') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CAPO');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'CAKI' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('caporales kids') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CAKI');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'CADH' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('caricatura y dibujo humoristico') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CADH');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'CLTE' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('clown y teatro') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CLTE');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'DAFK' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('dance for kids') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DAFK');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'DAAF' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('danzas afroperuanas') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DAAF');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'DAFO' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('danzas folkloricas') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DAFO');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'DIPI' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('dibujo y pintura') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DIPI');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'DIAN' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('dibujos animados') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DIAN');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'FOTO' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('fotografia', 'fotografia digital') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'FOTO');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'FOCE' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('fotografia con celular') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'FOCE');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'FUTB' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('futbol') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'FUTB');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'FUFE' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('futbol femenino') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'FUFE');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'GIRI' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('gimnasia ritmica') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'GIRI');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'GUIT' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('guitarra') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'GUIT');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'HIMC' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('historieta manga y comics') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'HIMC');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'IMVC' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('impostacion vocal canto', 'impostacion vocal para el canto') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'IMVC');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'IMVH' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('impostacion vocal habla', 'impostacion vocal para el habla') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'IMVH');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'IMTE' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('improvisacion teatral') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'IMTE');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'KPOP' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('k pop') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'KPOP');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'LOCU' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('locucion') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'LOCU');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'MAKI' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('marinera kids') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'MAKI');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'MALI' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('marinera limena') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'MALI');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'MANO' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('marinera nortena') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'MANO');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'ORPR' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('oratoria para profesionales') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'ORPR');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'ORLI' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('oratoria y liderazgo') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'ORLI');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'OREL' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('organo electronico') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'OREL');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'PEES' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('pequenas estrellas') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'PEES');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'PEAR' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('pequenos artistas') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'PEAR');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'PIOL' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('pintura al oleo') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'PIOL');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'PIER' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('pintura y escultura recreativa') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'PIER');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'REFH' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('retrato y figura humana') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'REFH');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'RILA' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('ritmos latinos') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'RILA');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'ROED' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('robotica educativa') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'ROED');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'SADA' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('salsa dance') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'SADA');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'TAKD' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('tae kwon do') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'TAKD');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'TEFI' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('teatro fisico') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'TEFI');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'TEMU' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('teatro musical') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'TEMU');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'TEAC' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('teatro y actuacion') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'TEAC');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'URDA' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('urban dance') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'URDA');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'URKI' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('urban kids') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'URKI');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'VIOL' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('violin') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'VIOL');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'VOLE' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('voleyball') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'VOLE');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'ARBE' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('arteterapia y bienestar emocional') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'ARBE');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'AULV' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('autoficcion: la literatura de lo vivido') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'AULV');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'COMU' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('composicion musical') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'COMU');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'CCSM' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('creacion de contenidos para social media') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CCSM');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'CLRB' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('creacion literaria: relato breve y cuento') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CLRB');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'CMIA' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('creacion musical con ia') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CMIA');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'CRPV' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('creacion y produccion de videoclips') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CRPV');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'DIAC' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('direccion de arte y creatividad') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DIAC');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'DIEE' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('diseno de eventos y experiencia') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DIEE');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'DIIA' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('diseno de interiores para arquitectos') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DIIA');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'DIEG' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('diseno de interiores para espacios gastronomicos y hoteles') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DIEG');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'DIER' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('diseno de interiores para espacios residenciales') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DIER');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'DSCE' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('diseno de servicios y customer experience') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DSCE');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'DIGD' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('diseno grafico digital') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DIGD');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'EPPA' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('edicion y post produccion audiovisual') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'EPPA');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'FOAE' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('fotografia artistica para exposiciones') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'FOAE');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'FOBA' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('fotografia basica') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'FOBA');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'FBFE' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('fotografia basica + fotografia para exposiciones') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'FBFE');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'IAAR' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('ia para arquitectos') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'IAAR');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'IADO' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('ia para docentes') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'IADO');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'IATU' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('ia para el turismo') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'IATU');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'IAGC' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('ia para la gestion cultural y artistica') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'IAGC');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'IAIE' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('ia para la innovacion educativa') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'IAIE');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'IACR' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('inteligencia artificial para creativos') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'IACR');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'LIFA' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('literatura fantastica') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'LIFA');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'LIIN' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('literatura infantil') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'LIIN');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'LIIJ' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('literatura infantil y juvenil') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'LIIJ');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'MADC' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('marketing digital para creativos') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'MADC');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'MITE' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('misterio y terror') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'MITE');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'MUBU' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('music business') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'MUBU');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'NOVE' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('novela') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'NOVE');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'PADJ' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('paisajismo y diseno de jardines') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'PADJ');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'POES' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('poesia') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'POES');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'PRMU' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('produccion musical') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'PRMU');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'PTDA' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('produccion teatral y direccion de artes escenicas') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'PTDA');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'PRNM' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('produccion y negocios musicales') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'PRNM');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'TRDI' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('trafficker digital') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'TRDI');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'AHAC' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('apreciacion e historia del arte contemporaneo') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'AHAC');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'AHAP' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('apreciacion e historia del arte precolombino') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'AHAP');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'BAGC' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('bases de la gestion cultural') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'BAGC');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'CTDA' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('coaching teatral para el desarrollo de adolescentes lideres') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CTDA');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'CTDN' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('coaching teatral para el desarrollo de ninos lideres') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CTDN');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'CTDP' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('coaching teatral para el desarrollo de profesionales lideres') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CTDP');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'CGEA' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('curaduria y gestion de exposiciones de arte') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CGEA');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'CIDE' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('curso integral diseno estrategico de proyectos culturales', 'diseno estrategico de proyectos culturales') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CIDE');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'CIGC' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('curso integral gestion cultural politicas publicas', 'gestion cultural y politicas publicas') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CIGC');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'DEPC' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('desarrollo de publicos para la cultura') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DEPC');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'DIPC' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('diseno de proyectos culturales') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DIPC');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'ECIC' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('economia cultura e industrias creativas') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'ECIC');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'EVPC' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('evaluacion de proyectos culturales') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'EVPC');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'FICU' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('financiamiento de la cultura') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'FICU');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'GEPC' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('gestion del patrimonio cultural') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'GEPC');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'GEES' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('gestion estrategica de las organizaciones culturales', 'gestion estrategicas de las organizaciones culturales') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'GEES');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'LCPP' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('legislacion cinematografica y politicas publicas') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'LCPP');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'LECU' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('legislacion cultural') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'LECU');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'MCED' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('marketing cultural y estrategia digital') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'MCED');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'MUDE' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('museografia y diseno de exhibiciones') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'MUDE');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'POCI' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('politicas culturales e institucionalidad') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'POCI');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'PTIA' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('produccion tecnica para instalaciones de arte y tecnologia') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'PTIA');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'STEA' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('storytelling estrategico avanzado') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'STEA');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'STEB' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('storytelling estrategico basico') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'STEB');
UPDATE "EducacionCatalogCurso" SET "codigo" = 'STES' WHERE "id" = (SELECT c."id" FROM "EducacionCatalogCurso" c
  WHERE c."codigo" IS NULL AND btrim(regexp_replace(lower(translate(c."nombre", 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[[:space:],]+', ' ', 'g')) IN ('storytelling estrategico completo') ORDER BY c."activo" DESC, c."createdAt" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'STES');
-- Los que no existían: inactivos, en su línea.
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Axe y Samba', 'AXSA', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'AXSA');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Bachata', 'BACH', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'BACH');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Ballet', 'BALL', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'BALL');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Basketball', 'BASK', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'BASK');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Caligrafía Artística', 'CAAR', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CAAR');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Caporales', 'CAPO', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CAPO');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Caporales Kids', 'CAKI', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CAKI');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Caricatura y dibujo humorístico', 'CADH', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CADH');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Clown y Teatro', 'CLTE', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CLTE');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Dance for Kids', 'DAFK', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DAFK');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Danzas Afroperuanas', 'DAAF', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DAAF');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Danzas Folkloricas', 'DAFO', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DAFO');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Dibujo y Pintura', 'DIPI', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DIPI');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Dibujos animados', 'DIAN', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DIAN');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Fotografía', 'FOTO', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'FOTO');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Fotografía con celular', 'FOCE', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'FOCE');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Futbol', 'FUTB', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'FUTB');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Futbol Femenino', 'FUFE', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'FUFE');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Gimnasia rítmica', 'GIRI', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'GIRI');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Guitarra', 'GUIT', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'GUIT');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Historieta, Manga y Cómics', 'HIMC', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'HIMC');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Impostación Vocal Canto', 'IMVC', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'IMVC');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Impostación Vocal Habla', 'IMVH', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'IMVH');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Improvisación Teatral', 'IMTE', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'IMTE');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'K Pop', 'KPOP', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'KPOP');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Locución', 'LOCU', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'LOCU');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Marinera Kids', 'MAKI', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'MAKI');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Marinera Limeña', 'MALI', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'MALI');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Marinera Norteña', 'MANO', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'MANO');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Oratoria para Profesionales', 'ORPR', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'ORPR');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Oratoria y Liderazgo', 'ORLI', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'ORLI');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Órgano Electrónico', 'OREL', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'OREL');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Pequeñas Estrellas', 'PEES', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'PEES');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Pequeños Artistas', 'PEAR', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'PEAR');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Pintura al Óleo', 'PIOL', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'PIOL');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Pintura y Escultura Recreativa', 'PIER', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'PIER');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Retrato y Figura Humana', 'REFH', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'REFH');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Ritmos latinos', 'RILA', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'RILA');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Robótica educativa', 'ROED', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'ROED');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Salsa Dance', 'SADA', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'SADA');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Tae Kwon Do', 'TAKD', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'TAKD');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Teatro físico', 'TEFI', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'TEFI');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Teatro Musical', 'TEMU', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'TEMU');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Teatro y Actuación', 'TEAC', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'TEAC');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Urban Dance', 'URDA', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'URDA');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Urban Kids', 'URKI', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'URKI');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Violín', 'VIOL', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'VIOL');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Voleyball', 'VOLE', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'CAC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'VOLE');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Arteterapia y Bienestar Emocional', 'ARBE', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'ARBE');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Autoficción: La literatura de lo vivido', 'AULV', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'AULV');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Composición Musical', 'COMU', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'COMU');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Creación de contenidos para Social Media', 'CCSM', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CCSM');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Creación Literaria: Relato breve y cuento', 'CLRB', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CLRB');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Creación Musical con IA', 'CMIA', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CMIA');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Creación y Producción de Videoclips', 'CRPV', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CRPV');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Dirección de Arte y Creatividad', 'DIAC', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DIAC');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Diseño de Eventos y Experiencia', 'DIEE', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DIEE');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Diseño de Interiores para Arquitectos', 'DIIA', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DIIA');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Diseño de Interiores para Espacios Gastronómicos y Hoteles', 'DIEG', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DIEG');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Diseño de Interiores para Espacios Residenciales', 'DIER', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DIER');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Diseño de Servicios y Customer Experience', 'DSCE', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DSCE');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Diseño Gráfico Digital', 'DIGD', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DIGD');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Edición y Post Producción Audiovisual', 'EPPA', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'EPPA');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Fotografía Artística para Exposiciones', 'FOAE', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'FOAE');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Fotografía Básica', 'FOBA', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'FOBA');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Fotografía Básica + Fotografía para exposiciones', 'FBFE', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'FBFE');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'IA para Arquitectos', 'IAAR', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'IAAR');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'IA para Docentes', 'IADO', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'IADO');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'IA para el Turismo', 'IATU', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'IATU');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'IA para la Gestión Cultural y Artística', 'IAGC', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'IAGC');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'IA para la Innovación Educativa', 'IAIE', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'IAIE');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Inteligencia Artificial para Creativos', 'IACR', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'IACR');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Literatura Fantástica', 'LIFA', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'LIFA');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Literatura Infantil', 'LIIN', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'LIIN');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Literatura Infantil y Juvenil', 'LIIJ', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'LIIJ');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Marketing digital para Creativos', 'MADC', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'MADC');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Misterio y terror', 'MITE', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'MITE');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Music Business', 'MUBU', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'MUBU');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Novela', 'NOVE', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'NOVE');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Paisajismo y Diseño de Jardines', 'PADJ', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'PADJ');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Poesía', 'POES', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'POES');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Producción Musical', 'PRMU', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'PRMU');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Producción Teatral y Dirección de Artes Escénicas', 'PTDA', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'PTDA');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Producción y Negocios Musicales', 'PRNM', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'PRNM');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Trafficker Digital', 'TRDI', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'DCC'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'TRDI');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Apreciación e historia del arte contemporáneo', 'AHAC', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'AHAC');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Apreciación e historia del arte precolombino', 'AHAP', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'AHAP');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Bases de la Gestión Cultural', 'BAGC', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'BAGC');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Coaching teatral para el desarrollo de adolescentes líderes', 'CTDA', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CTDA');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Coaching teatral para el desarrollo de niños líderes', 'CTDN', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CTDN');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Coaching teatral para el desarrollo de profesionales líderes', 'CTDP', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CTDP');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Curaduría y gestión de exposiciones de arte', 'CGEA', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CGEA');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Curso Integral Diseño Estratégico de Proyectos Culturales', 'CIDE', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CIDE');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Curso Integral Gestión Cultural, Políticas Públicas', 'CIGC', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'CIGC');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Desarrollo de públicos para la cultura', 'DEPC', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DEPC');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Diseño de proyectos culturales', 'DIPC', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'DIPC');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Economía, cultura e industrias creativas', 'ECIC', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'ECIC');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Evaluación de proyectos culturales', 'EVPC', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'EVPC');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Financiamiento de la cultura', 'FICU', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'FICU');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Gestión del patrimonio cultural', 'GEPC', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'GEPC');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Gestión Estratégica de las organizaciones culturales', 'GEES', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'GEES');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Legislación cinematográfica y políticas públicas', 'LCPP', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'LCPP');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Legislación cultural', 'LECU', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'LECU');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Marketing Cultural y Estrategia Digital', 'MCED', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'MCED');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Museografía y diseño de exhibiciones', 'MUDE', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'MUDE');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Políticas culturales e institucionalidad', 'POCI', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'POCI');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Producción Técnica para Instalaciones de Arte y Tecnología', 'PTIA', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'PTIA');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Storytelling Estratégico Avanzado', 'STEA', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'STEA');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Storytelling Estratégico Básico', 'STEB', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'STEB');
INSERT INTO "EducacionCatalogCurso" ("id", "nombre", "codigo", "activo", "areaId", "updatedAt")
SELECT gen_random_uuid()::text, 'Storytelling Estratégico Completo', 'STES', false, (SELECT "id" FROM "EducacionCatalogArea" WHERE "codigo" = 'ACL'), now()
WHERE NOT EXISTS (SELECT 1 FROM "EducacionCatalogCurso" WHERE "codigo" = 'STES');
