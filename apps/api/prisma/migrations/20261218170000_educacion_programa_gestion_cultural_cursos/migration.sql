-- Cursos que forman el Programa de Gestión Cultural (Excel «Catálogo de códigos de cursos»). Por separado se venden como Cursos Libres.
INSERT INTO "EducacionCatalogProgramaCurso" ("programaId", "cursoId", "sortOrder")
SELECT p.id, c.id, (row_number() OVER (ORDER BY c.nombre))::int - 1
FROM "EducacionCatalogPrograma" p
JOIN "EducacionCatalogCurso" c ON c.codigo IN
  ('BAGC', 'CIDE', 'CIGC', 'DEPC', 'DIPC', 'ECIC', 'EVPC', 'FICU', 'GEPC', 'GEES', 'LECU', 'MCED', 'POCI')
WHERE p.codigo = 'PEGC'
ON CONFLICT DO NOTHING;
