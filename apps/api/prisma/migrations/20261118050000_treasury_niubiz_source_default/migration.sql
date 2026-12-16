-- El catálogo histórico intenta insertar 15 aunque la restricción exige 60.
-- Usar el valor por defecto sin cambiar el cron ni recrear fuentes dadas de baja.
DO $$
BEGIN
  IF to_regclass('_prisma_migrations') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM "_prisma_migrations"
      WHERE migration_name = '20261118060000_treasury_target_catalog'
        AND finished_at IS NOT NULL AND rolled_back_at IS NULL
    ) THEN
      RETURN;
    END IF;
  END IF;

  INSERT INTO "TreasurySource" ("id", "provider", "name", "legalEntity", "active", "createdAt", "updatedAt")
  SELECT 'cseed_niubiz_source01', 'niubiz_sales', 'Niubiz Comercio', 'Niubiz', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  WHERE NOT EXISTS (SELECT 1 FROM "TreasurySource" WHERE "provider" = 'niubiz_sales');
END $$;
