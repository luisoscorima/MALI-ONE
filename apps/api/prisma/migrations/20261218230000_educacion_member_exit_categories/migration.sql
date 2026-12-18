-- Equipos que el asesor dejó en mali-whatsapp: termina lo que tiene en curso, no recibe nada nuevo de ahí.
ALTER TABLE "EducacionMember" ADD COLUMN "exitCategories" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
