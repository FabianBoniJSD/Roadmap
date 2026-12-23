BEGIN;

ALTER TABLE "ReleaseNote"
  ADD COLUMN "firstPublishedAt" TIMESTAMP(3),
  ADD COLUMN "creationKey" UUID,
  ADD COLUMN "mailSnapshot" JSONB;

CREATE UNIQUE INDEX "ReleaseNote_creationKey_key" ON "ReleaseNote"("creationKey");

-- Do not notify for the existing release history, even after a withdrawal.
UPDATE "ReleaseNote" SET "firstPublishedAt" = "publishedAt" WHERE "publishedAt" IS NOT NULL;

CREATE TABLE "RoadmapAccount" (
    "userKey" TEXT PRIMARY KEY,
    "email" TEXT NOT NULL,
    "givenName" TEXT,
    "aliases" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE TYPE "ReleaseMailState" AS ENUM ('queued', 'sending', 'sent', 'failed', 'uncertain', 'cancelled');

CREATE TABLE "ReleaseMailDelivery" (
    "id" SERIAL PRIMARY KEY,
    "releaseId" INTEGER NOT NULL REFERENCES "ReleaseNote"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "recipient" TEXT,
    "givenName" TEXT,
    "state" "ReleaseMailState" NOT NULL DEFAULT 'queued',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "retryAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE UNIQUE INDEX "ReleaseMailDelivery_releaseId_recipient_key" ON "ReleaseMailDelivery"("releaseId", "recipient");
CREATE INDEX "ReleaseMailDelivery_state_retryAt_idx" ON "ReleaseMailDelivery"("state", "retryAt");

COMMIT;
