-- JIT compilaba ~1 s por consulta de la bandeja de Educación para leer filas que salen en ~30 ms.
-- Rige para las conexiones nuevas; la API migra antes de abrir las suyas.
DO $$ BEGIN
  EXECUTE format('ALTER DATABASE %I SET jit = off', current_database());
END $$;
