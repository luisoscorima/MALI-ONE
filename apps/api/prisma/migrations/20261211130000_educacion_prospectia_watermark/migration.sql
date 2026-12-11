-- Importación incremental de Prospectia por actividad reciente (antes leía la última página y no veía contactos nuevos).
ALTER TABLE "EducacionProspectiaCursor" ADD COLUMN "watermarkAt" TIMESTAMP(3);
ALTER TABLE "EducacionProspectiaCursor" ADD COLUMN "passStartedAt" TIMESTAMP(3);
