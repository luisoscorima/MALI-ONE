-- CreateTable
CREATE TABLE "BrandSpinnerSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "size" INTEGER NOT NULL DEFAULT 48,
    "color" TEXT NOT NULL DEFAULT '#c3c8bf',
    "speed" DOUBLE PRECISION NOT NULL DEFAULT 1.2,
    "backdrop" TEXT NOT NULL DEFAULT 'aurora',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrandSpinnerSettings_pkey" PRIMARY KEY ("id")
);

INSERT INTO "BrandSpinnerSettings" ("id", "size", "color", "speed", "backdrop", "updatedAt")
VALUES ('default', 48, '#c3c8bf', 1.2, 'aurora', CURRENT_TIMESTAMP);
