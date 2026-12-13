-- Datos de venta normalizados: persona, lo vendido y comprobante por pago.
ALTER TABLE "EducacionPerson" ADD COLUMN "birthDate" DATE, ADD COLUMN "district" TEXT;
ALTER TABLE "EducacionSale" ADD COLUMN "reportedMethod" TEXT;
ALTER TABLE "EducacionSaleItem" ADD COLUMN "version" TEXT, ADD COLUMN "modality" TEXT, ADD COLUMN "schedule" TEXT, ADD COLUMN "sede" TEXT;
ALTER TABLE "EducacionPaymentApplication" ADD COLUMN "receiptNumber" TEXT, ADD COLUMN "paidAt" TIMESTAMP(3), ADD COLUMN "method" TEXT;
CREATE INDEX "EducacionPaymentApplication_receiptNumber_idx" ON "EducacionPaymentApplication"("receiptNumber");
