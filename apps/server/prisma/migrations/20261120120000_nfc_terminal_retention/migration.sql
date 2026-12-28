ALTER TABLE "NfcTerminal" ADD COLUMN "retentionPurged" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "NfcTerminal_retentionPurged_lastHeartbeatAt_idx"
ON "NfcTerminal"("retentionPurged", "lastHeartbeatAt");
