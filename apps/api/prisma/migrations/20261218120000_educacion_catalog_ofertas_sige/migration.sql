-- Ofertas vigentes de Cursos de Arte copiadas de SIGE (tabla programacion). Las escribe solo la sincronización (lectura en SIGE).
ALTER TABLE "EducacionCatalogCurso" ADD COLUMN "sigeCursoId" INTEGER;
CREATE UNIQUE INDEX "EducacionCatalogCurso_sigeCursoId_key" ON "EducacionCatalogCurso"("sigeCursoId");
ALTER TABLE "EducacionCatalogSede" ADD COLUMN "sigeSedeId" INTEGER;
CREATE UNIQUE INDEX "EducacionCatalogSede_sigeSedeId_key" ON "EducacionCatalogSede"("sigeSedeId");

CREATE TABLE "EducacionCatalogOferta" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "sigeId" INTEGER NOT NULL,
    "sigeCursoId" INTEGER NOT NULL,
    "sigeSedeId" INTEGER,
    "cursoNombre" TEXT NOT NULL,
    "sedeNombre" TEXT,
    "cursoId" TEXT,
    "sedeId" TEXT,
    "periodo" TEXT NOT NULL,
    "edad" TEXT,
    "horario" TEXT NOT NULL,
    "docente" TEXT,
    "fechaInicio" DATE NOT NULL,
    "fechaFin" DATE NOT NULL,
    "matriculados" INTEGER NOT NULL,
    "libres" INTEGER NOT NULL,
    "vigente" BOOLEAN NOT NULL DEFAULT true,
    "syncedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EducacionCatalogOferta_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EducacionCatalogOferta_sigeId_key" ON "EducacionCatalogOferta"("sigeId");
CREATE INDEX "EducacionCatalogOferta_vigente_sedeId_periodo_idx" ON "EducacionCatalogOferta"("vigente", "sedeId", "periodo");
CREATE INDEX "EducacionCatalogOferta_cursoId_idx" ON "EducacionCatalogOferta"("cursoId");
ALTER TABLE "EducacionCatalogOferta" ADD CONSTRAINT "EducacionCatalogOferta_cursoId_fkey" FOREIGN KEY ("cursoId") REFERENCES "EducacionCatalogCurso"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EducacionCatalogOferta" ADD CONSTRAINT "EducacionCatalogOferta_sedeId_fkey" FOREIGN KEY ("sedeId") REFERENCES "EducacionCatalogSede"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Ids de SIGE (sige2.sede y sige2.curso, 18/12/2026). Los cursos se unen por el código del Generador.
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 1 WHERE "slug" = 'principal' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 4 WHERE "slug" = 'la-molina' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 9 WHERE "slug" = 'san-miguel' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 11 WHERE "slug" = 'sjl' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 12 WHERE "slug" = 'virtual' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 14 WHERE "slug" = 'los-olivos' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 15 WHERE "slug" = 'innova-schools-santa-ana' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 17 WHERE "slug" = 'innova-schools-bertello' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 18 WHERE "slug" = 'innova-schools-santa-rosa' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 19 WHERE "slug" = 'innova-schools-surco' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 20 WHERE "slug" = 'innova-schools-peru' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 21 WHERE "slug" = 'innova-schools-el-sol' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 23 WHERE "slug" = 'innova-schools-mayorazgo' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 24 WHERE "slug" = 'innova-schools-ves' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 25 WHERE "slug" = 'innova-schools-carabayllo' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 26 WHERE "slug" = 'euroidiomas-miraflores' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 29 WHERE "slug" = 'innova-schools-lemos' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 30 WHERE "slug" = 'innova-schools-sanchez-pinillos' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 31 WHERE "slug" = 'chorrillos' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 34 WHERE "slug" = 'innova-schools-campoy' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 35 WHERE "slug" = 'innova-schools-sjm' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 36 WHERE "slug" = 'pueblo-libre' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 38 WHERE "slug" = 'innova-schools-el-retablo' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 42 WHERE "slug" = 'innova-schools-universo' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogSede" SET "sigeSedeId" = 43 WHERE "slug" = 'bellavista' AND "sigeSedeId" IS NULL;
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 21 WHERE "codigo" = 'BALL' AND "sigeCursoId" IS NULL; -- Ballet
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 818 WHERE "codigo" = 'BASK' AND "sigeCursoId" IS NULL; -- Basketball
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 28 WHERE "codigo" = 'CAAR' AND "sigeCursoId" IS NULL; -- Caligrafía Artística
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 57 WHERE "codigo" = 'CAPO' AND "sigeCursoId" IS NULL; -- Caporales
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 812 WHERE "codigo" = 'CAKI' AND "sigeCursoId" IS NULL; -- Caporales Kids
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 56 WHERE "codigo" = 'CADH' AND "sigeCursoId" IS NULL; -- Caricatura y dibujo humorístico
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 31 WHERE "codigo" = 'CLTE' AND "sigeCursoId" IS NULL; -- Clown y Teatro
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 38 WHERE "codigo" = 'DAFK' AND "sigeCursoId" IS NULL; -- Dance for Kids
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 39 WHERE "codigo" = 'DAAF' AND "sigeCursoId" IS NULL; -- Danzas Afroperuanas
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 99 WHERE "codigo" = 'DAFO' AND "sigeCursoId" IS NULL; -- Danzas Folkloricas
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 14 WHERE "codigo" = 'DIPI' AND "sigeCursoId" IS NULL; -- Dibujo y Pintura
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 802 WHERE "codigo" = 'DIAN' AND "sigeCursoId" IS NULL; -- Dibujos animados
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 40 WHERE "codigo" = 'FOTO' AND "sigeCursoId" IS NULL; -- Fotografía
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 816 WHERE "codigo" = 'FUTB' AND "sigeCursoId" IS NULL; -- Futbol
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 817 WHERE "codigo" = 'FUFE' AND "sigeCursoId" IS NULL; -- Futbol Femenino
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 820 WHERE "codigo" = 'GIRI' AND "sigeCursoId" IS NULL; -- Gimnasia rítmica
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 41 WHERE "codigo" = 'GUIT' AND "sigeCursoId" IS NULL; -- Guitarra
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 42 WHERE "codigo" = 'HIMC' AND "sigeCursoId" IS NULL; -- Historieta, Manga y Cómics
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 6 WHERE "codigo" = 'IMVC' AND "sigeCursoId" IS NULL; -- Impostación Vocal Canto
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 43 WHERE "codigo" = 'IMVH' AND "sigeCursoId" IS NULL; -- Impostación Vocal Habla
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 44 WHERE "codigo" = 'IMTE' AND "sigeCursoId" IS NULL; -- Improvisación Teatral
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 45 WHERE "codigo" = 'KPOP' AND "sigeCursoId" IS NULL; -- K Pop
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 46 WHERE "codigo" = 'LOCU' AND "sigeCursoId" IS NULL; -- Locución
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 813 WHERE "codigo" = 'MAKI' AND "sigeCursoId" IS NULL; -- Marinera Kids
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 18 WHERE "codigo" = 'MANO' AND "sigeCursoId" IS NULL; -- Marinera Norteña
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 47 WHERE "codigo" = 'ORPR' AND "sigeCursoId" IS NULL; -- Oratoria para Profesionales
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 48 WHERE "codigo" = 'ORLI' AND "sigeCursoId" IS NULL; -- Oratoria y Liderazgo
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 19 WHERE "codigo" = 'OREL' AND "sigeCursoId" IS NULL; -- Órgano Electrónico
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 34 WHERE "codigo" = 'PEES' AND "sigeCursoId" IS NULL; -- Pequeñas Estrellas
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 49 WHERE "codigo" = 'PEAR' AND "sigeCursoId" IS NULL; -- Pequeños Artistas
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 29 WHERE "codigo" = 'PIOL' AND "sigeCursoId" IS NULL; -- Pintura al Óleo
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 50 WHERE "codigo" = 'PIER' AND "sigeCursoId" IS NULL; -- Pintura y Escultura Recreativa
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 51 WHERE "codigo" = 'REFH' AND "sigeCursoId" IS NULL; -- Retrato y Figura Humana
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 30 WHERE "codigo" = 'RILA' AND "sigeCursoId" IS NULL; -- Ritmos latinos
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 826 WHERE "codigo" = 'ROED' AND "sigeCursoId" IS NULL; -- Robótica educativa
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 52 WHERE "codigo" = 'SADA' AND "sigeCursoId" IS NULL; -- Salsa Dance
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 33 WHERE "codigo" = 'TAKD' AND "sigeCursoId" IS NULL; -- Tae Kwon Do
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 53 WHERE "codigo" = 'TEMU' AND "sigeCursoId" IS NULL; -- Teatro Musical
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 54 WHERE "codigo" = 'TEAC' AND "sigeCursoId" IS NULL; -- Teatro y Actuación
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 55 WHERE "codigo" = 'URDA' AND "sigeCursoId" IS NULL; -- Urban Dance
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 801 WHERE "codigo" = 'URKI' AND "sigeCursoId" IS NULL; -- Urban Kids
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 20 WHERE "codigo" = 'VIOL' AND "sigeCursoId" IS NULL; -- Violín
UPDATE "EducacionCatalogCurso" SET "sigeCursoId" = 819 WHERE "codigo" = 'VOLE' AND "sigeCursoId" IS NULL; -- Voleyball
