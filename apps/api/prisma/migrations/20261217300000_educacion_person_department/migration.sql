-- Departamento de la persona (lista cerrada). El distrito solo se usa para Lima Metropolitana.
ALTER TABLE "EducacionPerson" ADD COLUMN "department" TEXT;

-- Distritos ya guardados que son de Lima Metropolitana (sin importar tildes ni mayúsculas) quedan en Lima.
-- El texto del distrito no se modifica.
UPDATE "EducacionPerson" p SET "department" = 'Lima'
FROM (VALUES
  ('Ancón'),
  ('Ate'),
  ('Barranco'),
  ('Breña'),
  ('Carabayllo'),
  ('Chaclacayo'),
  ('Chorrillos'),
  ('Cieneguilla'),
  ('Comas'),
  ('El Agustino'),
  ('Independencia'),
  ('Jesús María'),
  ('La Molina'),
  ('La Victoria'),
  ('Lima'),
  ('Lince'),
  ('Los Olivos'),
  ('Lurigancho'),
  ('Lurín'),
  ('Magdalena del Mar'),
  ('Miraflores'),
  ('Pachacámac'),
  ('Pucusana'),
  ('Pueblo Libre'),
  ('Puente Piedra'),
  ('Punta Hermosa'),
  ('Punta Negra'),
  ('Rímac'),
  ('San Bartolo'),
  ('San Borja'),
  ('San Isidro'),
  ('San Juan de Lurigancho'),
  ('San Juan de Miraflores'),
  ('San Luis'),
  ('San Martín de Porres'),
  ('San Miguel'),
  ('Santa Anita'),
  ('Santa María del Mar'),
  ('Santa Rosa'),
  ('Santiago de Surco'),
  ('Surquillo'),
  ('Villa El Salvador'),
  ('Villa María del Triunfo')
) AS lima(name)
WHERE p."district" IS NOT NULL
  AND lower(translate(trim(p."district"), 'áéíóúÁÉÍÓÚ', 'aeiouAEIOU')) = lower(translate(lima.name, 'áéíóúÁÉÍÓÚ', 'aeiouAEIOU'));
