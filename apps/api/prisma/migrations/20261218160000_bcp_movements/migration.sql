CREATE TABLE "BcpSyncState" (
  "sourceId" TEXT PRIMARY KEY REFERENCES "TreasurySource"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "runId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL,
  "finishedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "done" INTEGER NOT NULL DEFAULT 0,
  "added" INTEGER NOT NULL DEFAULT 0,
  "error" TEXT,
  "accounts" JSONB NOT NULL DEFAULT '{}'
);
CREATE TABLE "BcpMovement" (
  "sourceId" TEXT NOT NULL REFERENCES "TreasurySource"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "id" TEXT NOT NULL,
  "accountHash" TEXT NOT NULL,
  "account" TEXT NOT NULL,
  "currency" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "valueDate" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "operation" TEXT NOT NULL,
  "amount" TEXT NOT NULL,
  "agency" TEXT NOT NULL,
  "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("sourceId", "id")
);
CREATE INDEX "BcpMovement_sourceId_importedAt_id_idx" ON "BcpMovement"("sourceId","importedAt","id");
