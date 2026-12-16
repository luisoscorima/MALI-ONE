-- Una única sentencia atómica. No crear ventas, aplicaciones ni comprobantes.
-- El bloqueo impide que entren reportes entre la selección y la vinculación.
DO $conciliar$
BEGIN
  LOCK TABLE "EducacionOpportunity", "EducacionSale", "EducacionPaymentApplication",
    "EducacionPaymentReport", "EducacionPaymentAllocation" IN SHARE ROW EXCLUSIVE MODE;

  -- Un código declarado no acredita un cobro. Solo se recupera como pendiente.
  -- Para ventas sin vínculo directo se exige ciclo WA único, con el mismo contacto.
  WITH candidatos AS (
    SELECT s.id AS venta, o.id AS ciclo, COALESCE(o."paymentReportedAt", s."updatedAt") AS fecha,
           s."amountAgreed", s."reportedTxnCode", s."reportedMethod", s.notes,
           COALESCE(s."advisorEmail", o."advisorEmail", 'migracion@mali.pe') AS asesor
    FROM "EducacionSale" s
    JOIN "EducacionOpportunity" o ON o.id = s."opportunityId" OR (
      s."opportunityId" IS NULL AND s."waCycleId" = o."waCycleId"
      AND s."waContactId" = o."waContactId" AND o."stageSlug" = 'pago_reportado'
      AND NOT EXISTS (SELECT 1 FROM "EducacionOpportunity" x WHERE x."waCycleId" = s."waCycleId" AND x.id <> o.id)
    )
    WHERE o."closedAt" IS NULL AND (o."paymentReviewPending" OR o."stageSlug" = 'pago_reportado')
      AND (s."waContactId" IS NULL OR o."waContactId" IS NULL OR s."waContactId" = o."waContactId")
      AND (s."waCycleId" IS NULL OR o."waCycleId" IS NULL OR s."waCycleId" = o."waCycleId")
      AND s.status = 'open' AND s."billingStatus" = 'pending' AND s."paymentStatus" = 'sin_verificar'
      AND s."amountAgreed" > 0 AND NOT s."distributionPending" AND NULLIF(trim(s."reportedTxnCode"), '') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM "EducacionSale" x WHERE x.id <> s.id AND
        (x."opportunityId" = o.id OR x."waCycleId" = o."waCycleId" OR lower(trim(x."reportedTxnCode")) = lower(trim(s."reportedTxnCode"))))
      AND NOT EXISTS (SELECT 1 FROM "EducacionPaymentAllocation" x WHERE x."saleId" = s.id)
      AND NOT EXISTS (SELECT 1 FROM "EducacionPaymentApplication" a WHERE a."saleId" = s.id
        OR lower(trim(a."transactionCode")) = lower(trim(s."reportedTxnCode")))
      AND NOT EXISTS (SELECT 1 FROM "EducacionPaymentReport" r WHERE r."saleId" = s.id OR r."opportunityId" = o.id
        OR lower(trim(r."reportedTxnCode")) = lower(trim(s."reportedTxnCode")))
  ), nuevos AS (
    INSERT INTO "EducacionPaymentReport" (id, "createdAt", "saleId", "opportunityId", amount,
      "reportedTxnCode", "reportedMethod", notes, "reportedByEmail", status)
    SELECT 'hist_sale_' || venta, fecha, venta, ciclo, "amountAgreed", "reportedTxnCode", "reportedMethod", notes, asesor, 'pending'
    FROM candidatos
    ON CONFLICT (id) DO NOTHING
    RETURNING "saleId", "opportunityId", "createdAt"
  ), vinculadas AS (
    UPDATE "EducacionSale" s SET "opportunityId" = n."opportunityId"
    FROM nuevos n WHERE s.id = n."saleId" AND s."opportunityId" IS NULL
  )
  UPDATE "EducacionOpportunity" o SET "paymentReviewPending" = true,
    "paymentReportedAt" = COALESCE(o."paymentReportedAt", n."createdAt")
  FROM nuevos n WHERE o.id = n."opportunityId";

  -- La boleta vive en la aplicación original. No volver a cobrar ni cerrar el ciclo.
  INSERT INTO "EducacionPaymentReport" (id, "createdAt", "saleId", "opportunityId", amount,
    "reportedTxnCode", "reportedMethod", "reportedByEmail", status, "confirmedAt", "applicationId")
  SELECT 'hist_app_' || a.id, a."createdAt", s.id, o.id, a."amountApplied", a."transactionCode",
    a.method, COALESCE(s."advisorEmail", o."advisorEmail", a."validatedByEmail"), 'confirmed', a."validatedAt", a.id
  FROM "EducacionPaymentApplication" a
  JOIN "EducacionSale" s ON s.id = a."saleId"
  JOIN "EducacionOpportunity" o ON o.id = s."opportunityId"
  WHERE s.status = 'won' AND s."billingStatus" = 'boleteado' AND NOT s."distributionPending"
    AND (s."waCycleId" IS NULL OR o."waCycleId" IS NULL OR s."waCycleId" = o."waCycleId")
    AND (s."waContactId" IS NULL OR o."waContactId" IS NULL OR s."waContactId" = o."waContactId")
    AND a."reversedAt" IS NULL AND NULLIF(trim(a."receiptNumber"), '') IS NOT NULL
    AND a."amountApplied" > 0 AND a.currency = s.currency
    AND (SELECT sum(x."amountApplied") FROM "EducacionPaymentApplication" x
         WHERE x."saleId" = s.id AND x."reversedAt" IS NULL) <= s."amountAgreed"
    AND NOT EXISTS (SELECT 1 FROM "EducacionPaymentReport" r WHERE r."applicationId" = a.id OR
      (r."saleId" = s.id AND (r.status = 'confirmed' AND r."applicationId" IS NULL OR
       r.status = 'pending' AND lower(trim(r."reportedTxnCode")) = lower(trim(a."transactionCode")))))
  ON CONFLICT (id) DO NOTHING;
END $conciliar$;
