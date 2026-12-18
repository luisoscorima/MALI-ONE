-- Texto de los buscadores del CRM: minúsculas y sin tildes. Postgres lo calcula en cada cambio, también para las filas existentes.
CREATE FUNCTION educacion_search_text(value text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$ SELECT lower(regexp_replace(normalize(COALESCE(value, ''), NFD), '[\u0300-\u036f]', '', 'g')) $$;

-- Teléfonos solo con dígitos, principal y adicionales.
ALTER TABLE "EducacionPerson" ADD COLUMN "searchText" TEXT GENERATED ALWAYS AS (
  educacion_search_text(COALESCE(name, '') || ' ' || COALESCE("lastName", '') || ' ' || COALESCE("documentId", '') || ' ' || COALESCE(email, ''))
  || ' ' || regexp_replace(COALESCE(phone, ''), '\D', '', 'g')
  || ' ' || regexp_replace(COALESCE(phones::text, ''), '[^0-9,]', '', 'g')
) STORED;
ALTER TABLE "EducacionOpportunity" ADD COLUMN "searchText" TEXT GENERATED ALWAYS AS (
  educacion_search_text(COALESCE("interestCourse", '') || ' ' || COALESCE("interestSede", ''))
) STORED;
ALTER TABLE "EducacionSale" ADD COLUMN "searchText" TEXT GENERATED ALWAYS AS (
  educacion_search_text(COALESCE("studentName", '') || ' ' || COALESCE("buyerName", '') || ' ' || COALESCE("reportedTxnCode", ''))
) STORED;
ALTER TABLE "EducacionSaleItem" ADD COLUMN "searchText" TEXT GENERATED ALWAYS AS (educacion_search_text(label)) STORED;
