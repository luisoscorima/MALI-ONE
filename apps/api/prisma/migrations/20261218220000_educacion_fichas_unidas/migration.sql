-- Ficha repetida que el coordinador unió a otra: se conserva vacía de señales y apunta a la que quedó.
ALTER TABLE "EducacionPerson" ADD COLUMN "mergedIntoId" TEXT;
