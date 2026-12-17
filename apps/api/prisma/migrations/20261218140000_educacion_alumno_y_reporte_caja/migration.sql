-- Datos del alumno para boletear y datos del reporte para Caja (boleta o factura, anotaciones, oferta de SIGE).
ALTER TABLE "EducacionPerson" ADD COLUMN "documentType" TEXT;
ALTER TABLE "EducacionPerson" ADD COLUMN "gender" TEXT;
ALTER TABLE "EducacionPerson" ADD COLUMN "address" TEXT;
ALTER TABLE "EducacionPaymentReport" ADD COLUMN "receiptType" TEXT;
ALTER TABLE "EducacionPaymentReport" ADD COLUMN "invoiceRuc" TEXT;
ALTER TABLE "EducacionPaymentReport" ADD COLUMN "invoiceName" TEXT;
ALTER TABLE "EducacionPaymentReport" ADD COLUMN "cajaNote" TEXT;
ALTER TABLE "EducacionPaymentReport" ADD COLUMN "ofertaId" TEXT;
ALTER TABLE "EducacionPaymentReport" ADD COLUMN "ofertaCodigo" TEXT;
