-- Reportes de pago acumulables: varios pending por venta; Caja valida uno a uno.
CREATE TABLE "EducacionPaymentReport" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "saleId" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "reportedTxnCode" TEXT,
    "reportedMethod" TEXT,
    "notes" TEXT,
    "proofUrl" TEXT,
    "reportedByEmail" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "observedNote" TEXT,
    "observedAt" TIMESTAMP(3),
    "confirmedAt" TIMESTAMP(3),
    "applicationId" TEXT,

    CONSTRAINT "EducacionPaymentReport_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EducacionPaymentReport_saleId_status_idx" ON "EducacionPaymentReport"("saleId", "status");
CREATE INDEX "EducacionPaymentReport_opportunityId_status_idx" ON "EducacionPaymentReport"("opportunityId", "status");
CREATE INDEX "EducacionPaymentReport_status_createdAt_idx" ON "EducacionPaymentReport"("status", "createdAt");

ALTER TABLE "EducacionPaymentReport" ADD CONSTRAINT "EducacionPaymentReport_saleId_fkey"
  FOREIGN KEY ("saleId") REFERENCES "EducacionSale"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: un reporte pending por venta que Caja aún debe revisar.
INSERT INTO "EducacionPaymentReport" (
  "id", "createdAt", "saleId", "opportunityId", "amount", "reportedTxnCode", "reportedMethod",
  "notes", "reportedByEmail", "status"
)
SELECT
  'rpt_' || s."id",
  COALESCE(o."paymentReportedAt", s."updatedAt", s."createdAt"),
  s."id",
  s."opportunityId",
  s."amountAgreed",
  s."reportedTxnCode",
  s."reportedMethod",
  s."notes",
  COALESCE(s."advisorEmail", o."advisorEmail", 'migracion@mali.pe'),
  'pending'
FROM "EducacionSale" s
JOIN "EducacionOpportunity" o ON o."id" = s."opportunityId"
WHERE o."paymentReviewPending" = true
  AND s."opportunityId" IS NOT NULL;
