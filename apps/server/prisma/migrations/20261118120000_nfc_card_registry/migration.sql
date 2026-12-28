BEGIN;

ALTER TABLE "NfcTask" ADD COLUMN "cardUid" TEXT, ADD COLUMN "cardSessionId" TEXT;
CREATE UNIQUE INDEX "NfcTask_cardSessionId_key" ON "NfcTask"("cardSessionId");

CREATE TABLE "NfcCard" (
    "uid" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "terminalId" TEXT NOT NULL,
    "observation" JSONB NOT NULL,
    "readbackUrl" TEXT,
    "observedAt" TIMESTAMP(3) NOT NULL,
    "sessionId" TEXT,
    "connectedUntil" TIMESTAMP(3),
    CONSTRAINT "NfcCard_pkey" PRIMARY KEY ("uid"),
    CONSTRAINT "NfcCard_terminalId_fkey" FOREIGN KEY ("terminalId") REFERENCES "NfcTerminal"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "NfcCard_sessionId_key" ON "NfcCard"("sessionId");
CREATE INDEX "NfcCard_merchantId_observedAt_uid_idx" ON "NfcCard"("merchantId", "observedAt", "uid");
CREATE INDEX "NfcCard_terminalId_idx" ON "NfcCard"("terminalId");

-- Use the first merchant that recorded a real UID, and its latest observation.
WITH scans AS (
    SELECT upper(d."body"#>>'{observation,uid}') AS uid,
           t."merchantId", d."terminalId", d."body", d."createdAt",
           first_value(t."merchantId") OVER (
               PARTITION BY upper(d."body"#>>'{observation,uid}') ORDER BY d."createdAt", d."id"
           ) AS owner
    FROM "NfcDetection" d JOIN "NfcTerminal" t ON t."id" = d."terminalId"
    WHERE d."body"#>>'{observation,uid}' ~ '^([0-9A-Fa-f]{2}){4,10}$'
      AND d."body"#>>'{observation,readOutcome}' = 'OK'
)
INSERT INTO "NfcCard" ("uid", "merchantId", "terminalId", "observation", "readbackUrl", "observedAt")
SELECT DISTINCT ON (uid) uid, "merchantId", "terminalId", "body"->'observation',
    "body"->>'readbackUrl', COALESCE(("body"->>'observedAt')::timestamptz AT TIME ZONE 'UTC', "createdAt")
FROM scans WHERE owner = "merchantId"
ORDER BY uid, "body"->>'observedAt' DESC, "createdAt" DESC;

COMMIT;
