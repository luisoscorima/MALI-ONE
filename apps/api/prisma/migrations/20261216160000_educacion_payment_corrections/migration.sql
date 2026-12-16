ALTER TABLE "EducacionPaymentReport" ADD COLUMN "correctedFromId" TEXT, ADD COLUMN "soldItem" JSONB;
CREATE UNIQUE INDEX "EducacionPaymentReport_correctedFromId_key" ON "EducacionPaymentReport"("correctedFromId");
CREATE TABLE "EducacionPaymentProof" (
  "reportId" TEXT PRIMARY KEY REFERENCES "EducacionPaymentReport"("id") ON UPDATE CASCADE,
  "image" BYTEA NOT NULL,
  "mime" TEXT NOT NULL
);
