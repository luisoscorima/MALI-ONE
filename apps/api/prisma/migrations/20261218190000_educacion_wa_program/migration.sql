-- Programa del ciclo en mali-whatsapp. Norte, Centro y Sur son sedes: mali-whatsapp solo acepta como asesor a quien
-- tiene esa sede. Los ciclos existentes se completan con prisma/scripts/crm-educacion-wa-program-backfill.js.
ALTER TABLE "EducacionOpportunity" ADD COLUMN "waProgram" TEXT;
