-- Cada línea de WhatsApp de Norte, Centro y Sur es una sede: la llegada por esa línea trae la sede de interés.
-- Clave: phone_number_id de Meta (igual en todos los ambientes). Solo se llena si la sede existe y está vacía.
ALTER TABLE "EducacionCatalogSede" ADD COLUMN "waPhoneNumberId" TEXT;
CREATE UNIQUE INDEX "EducacionCatalogSede_waPhoneNumberId_key" ON "EducacionCatalogSede"("waPhoneNumberId");

UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1409193072285837' WHERE "slug" = 'principal' AND "waPhoneNumberId" IS NULL; -- Museo de Arte de Lima
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1461751663686125' WHERE "slug" = 'innova-schools-mayorazgo' AND "waPhoneNumberId" IS NULL; -- Ate Mayorazgo
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1440945485769734' WHERE "slug" = 'innova-schools-sanchez-pinillos' AND "waPhoneNumberId" IS NULL; -- Cercado Sánchez Pinillos
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1467512036447955' WHERE "slug" = 'la-molina' AND "waPhoneNumberId" IS NULL; -- La Molina
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1460975343764373' WHERE "slug" = 'pueblo-libre' AND "waPhoneNumberId" IS NULL; -- Pueblo Libre
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1372116212662054' WHERE "slug" = 'sjl' AND "waPhoneNumberId" IS NULL; -- SJL Arabiscos
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1452768571254534' WHERE "slug" = 'innova-schools-el-sol' AND "waPhoneNumberId" IS NULL; -- SJL el Sol
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1493363973856116' WHERE "slug" = 'san-miguel' AND "waPhoneNumberId" IS NULL; -- San Miguel
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1419158587955278' WHERE "slug" = 'innova-schools-bertello' AND "waPhoneNumberId" IS NULL; -- Bertello
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1499874849868449' WHERE "slug" = 'bellavista' AND "waPhoneNumberId" IS NULL; -- Callao Bellavista
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1379405358599886' WHERE "slug" = 'innova-schools-lemos' AND "waPhoneNumberId" IS NULL; -- Callao Lemos
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1403596569511901' WHERE "slug" = 'innova-schools-santa-rosa' AND "waPhoneNumberId" IS NULL; -- Callao Santa Rosa
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1437166326150153' WHERE "slug" = 'innova-schools-carabayllo' AND "waPhoneNumberId" IS NULL; -- Carabayllo
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1381406955066415' WHERE "slug" = 'innova-schools-el-retablo' AND "waPhoneNumberId" IS NULL; -- Comas Retablo
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1501663809698786' WHERE "slug" = 'innova-schools-santa-ana' AND "waPhoneNumberId" IS NULL; -- Los Olivos Sta Ana
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1432110013319872' WHERE "slug" = 'los-olivos' AND "waPhoneNumberId" IS NULL; -- Los Olivos Villa Sol
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1537206232806528' WHERE "slug" = 'chorrillos' AND "waPhoneNumberId" IS NULL; -- Chorrillos Horizontes
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1551881801337543' WHERE "slug" = 'innova-schools-universo' AND "waPhoneNumberId" IS NULL; -- Chorrillos Universo
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1527056620487119' WHERE "slug" = 'euroidiomas-miraflores' AND "waPhoneNumberId" IS NULL; -- Miraflores
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1407002665838650' WHERE "slug" = 'innova-schools-peru' AND "waPhoneNumberId" IS NULL; -- SMP Perú
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1557316744122338' WHERE "slug" = 'innova-schools-sjm' AND "waPhoneNumberId" IS NULL; -- San Juan de Miraflores
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1436056449598270' WHERE "slug" = 'innova-schools-surco' AND "waPhoneNumberId" IS NULL; -- Surco
UPDATE "EducacionCatalogSede" SET "waPhoneNumberId" = '1540790319114345' WHERE "slug" = 'innova-schools-ves' AND "waPhoneNumberId" IS NULL; -- Villa El Salvador
