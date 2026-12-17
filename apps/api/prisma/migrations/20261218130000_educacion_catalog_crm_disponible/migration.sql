-- Extensión Profesional no está en SIGE: un interruptor dice si el curso o programa se ofrece en el CRM.
-- Cursos de Arte no lo usan: su disponibilidad viene de las ofertas de SIGE.
ALTER TABLE "EducacionCatalogCurso" ADD COLUMN "crmDisponible" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "EducacionCatalogPrograma" ADD COLUMN "crmDisponible" BOOLEAN NOT NULL DEFAULT false;
-- Arranca encendido lo que hoy está activo en EP (DCC y ACL) y los programas activos.
UPDATE "EducacionCatalogCurso" c SET "crmDisponible" = true
FROM "EducacionCatalogArea" a WHERE a."id" = c."areaId" AND a."codigo" IN ('DCC', 'ACL') AND c."activo";
UPDATE "EducacionCatalogPrograma" SET "crmDisponible" = true WHERE "activo";
