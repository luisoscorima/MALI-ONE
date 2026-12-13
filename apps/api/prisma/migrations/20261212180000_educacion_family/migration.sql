-- Familia: agrupa contactos y participantes (papá, mamá, hijos).
ALTER TABLE "EducacionPerson" ADD COLUMN "familyId" TEXT;
CREATE INDEX "EducacionPerson_familyId_idx" ON "EducacionPerson"("familyId");

CREATE TABLE "EducacionFamilyChange" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "familyId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "fromFamilyId" TEXT,
    "actorEmail" TEXT,
    CONSTRAINT "EducacionFamilyChange_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "EducacionFamilyChange_familyId_createdAt_idx" ON "EducacionFamilyChange"("familyId", "createdAt");
CREATE INDEX "EducacionFamilyChange_personId_idx" ON "EducacionFamilyChange"("personId");
