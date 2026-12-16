-- Disponibilidad de asesores por día (Lima). Sin fila = disponible.
CREATE TABLE "EducacionAdvisorAvailability" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "advisorEmail" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "available" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "EducacionAdvisorAvailability_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EducacionAdvisorAvailability_advisorEmail_dayKey_key"
  ON "EducacionAdvisorAvailability"("advisorEmail", "dayKey");

CREATE INDEX "EducacionAdvisorAvailability_dayKey_available_idx"
  ON "EducacionAdvisorAvailability"("dayKey", "available");

CREATE INDEX "EducacionAdvisorAvailability_advisorEmail_idx"
  ON "EducacionAdvisorAvailability"("advisorEmail");
