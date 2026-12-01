ALTER TABLE "PamRegistration"
  ADD COLUMN "welcomeEmailMessageId" TEXT,
  ADD COLUMN "welcomeWhatsappMessageId" TEXT,
  ADD COLUMN "welcomeWhatsappFailed" BOOLEAN NOT NULL DEFAULT false;
