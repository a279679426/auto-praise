-- CreateTable
CREATE TABLE "NfcTerminal" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "storeIds" TEXT[],
    "name" TEXT NOT NULL,
    "deviceInfo" JSONB NOT NULL,
    "phase" TEXT NOT NULL DEFAULT 'STOPPED',
    "nfcEnabled" BOOLEAN NOT NULL DEFAULT false,
    "foreground" BOOLEAN NOT NULL DEFAULT false,
    "sessionEnabled" BOOLEAN NOT NULL DEFAULT false,
    "revoked" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 0,
    "fencingToken" INTEGER NOT NULL DEFAULT 0,
    "activeAttemptId" TEXT,
    "lastHeartbeatAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NfcTerminal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NfcPairing" (
    "id" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "pairCode" TEXT NOT NULL,
    "secretHash" TEXT NOT NULL,
    "deviceInfo" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "confirmation" JSONB,
    "terminalId" TEXT,
    "tokenHash" TEXT,

    CONSTRAINT "NfcPairing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NfcCredential" (
    "tokenHash" TEXT NOT NULL,
    "terminalId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "rotatedAt" TIMESTAMP(3),
    "rotationRequestId" TEXT,
    "replacementHash" TEXT,

    CONSTRAINT "NfcCredential_pkey" PRIMARY KEY ("tokenHash")
);

-- CreateTable
CREATE TABLE "NfcBatch" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "terminalId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NfcBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NfcTask" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "terminalId" TEXT NOT NULL,
    "entryId" TEXT,
    "batchId" TEXT,
    "sequence" INTEGER NOT NULL DEFAULT 0,
    "targetUrl" TEXT NOT NULL,
    "targetDigest" TEXT NOT NULL,
    "messageSizeBytes" INTEGER NOT NULL,
    "writePolicy" TEXT NOT NULL,
    "overwriteReason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "version" INTEGER NOT NULL DEFAULT 0,
    "cancelRequested" BOOLEAN NOT NULL DEFAULT false,
    "writeAuthorized" BOOLEAN NOT NULL DEFAULT false,
    "slotHeld" BOOLEAN NOT NULL DEFAULT false,
    "currentAttemptId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NfcTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NfcAttempt" (
    "id" TEXT NOT NULL,
    "terminalId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "fencingToken" INTEGER NOT NULL,
    "slotHeld" BOOLEAN NOT NULL DEFAULT true,
    "slotKey" TEXT,
    "phase" TEXT NOT NULL DEFAULT 'ASSIGNED',
    "leaseExpiresAt" TIMESTAMP(3) NOT NULL,
    "lastSequence" INTEGER NOT NULL DEFAULT 0,
    "permitId" TEXT,
    "permitIssuedAt" TIMESTAMP(3),
    "startBefore" TIMESTAMP(3),
    "writingAt" TIMESTAMP(3),
    "removed" BOOLEAN NOT NULL DEFAULT false,
    "resultAck" BOOLEAN NOT NULL DEFAULT false,
    "retired" BOOLEAN NOT NULL DEFAULT false,
    "observation" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NfcAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NfcEvent" (
    "eventId" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "digest" TEXT NOT NULL,
    "envelope" JSONB NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NfcEvent_pkey" PRIMARY KEY ("eventId")
);

-- CreateTable
CREATE TABLE "NfcDetection" (
    "id" TEXT NOT NULL,
    "terminalId" TEXT NOT NULL,
    "body" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAttemptId" TEXT,

    CONSTRAINT "NfcDetection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NfcRequest" (
    "key" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "response" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NfcRequest_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "NfcImport" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "terminalId" TEXT NOT NULL,
    "previewHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "metadata" JSONB NOT NULL,
    "rows" JSONB NOT NULL,
    "errors" JSONB NOT NULL,
    "preview" JSONB NOT NULL,

    CONSTRAINT "NfcImport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "NfcTerminal_activeAttemptId_key" ON "NfcTerminal"("activeAttemptId");

-- CreateIndex
CREATE INDEX "NfcTerminal_merchantId_idx" ON "NfcTerminal"("merchantId");

-- CreateIndex
CREATE UNIQUE INDEX "NfcPairing_requestKey_key" ON "NfcPairing"("requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "NfcPairing_pairCode_key" ON "NfcPairing"("pairCode");

-- CreateIndex
CREATE UNIQUE INDEX "NfcPairing_terminalId_key" ON "NfcPairing"("terminalId");

-- CreateIndex
CREATE INDEX "NfcPairing_expiresAt_idx" ON "NfcPairing"("expiresAt");

-- CreateIndex
CREATE INDEX "NfcCredential_terminalId_idx" ON "NfcCredential"("terminalId");

-- CreateIndex
CREATE INDEX "NfcBatch_merchantId_storeId_idx" ON "NfcBatch"("merchantId", "storeId");

-- CreateIndex
CREATE UNIQUE INDEX "NfcTask_currentAttemptId_key" ON "NfcTask"("currentAttemptId");

-- CreateIndex
CREATE INDEX "NfcTask_terminalId_status_createdAt_idx" ON "NfcTask"("terminalId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "NfcTask_merchantId_storeId_idx" ON "NfcTask"("merchantId", "storeId");

-- CreateIndex
CREATE UNIQUE INDEX "NfcTask_batchId_sequence_key" ON "NfcTask"("batchId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "NfcAttempt_slotKey_key" ON "NfcAttempt"("slotKey");

-- CreateIndex
CREATE UNIQUE INDEX "NfcAttempt_permitId_key" ON "NfcAttempt"("permitId");

-- CreateIndex
CREATE INDEX "NfcAttempt_taskId_idx" ON "NfcAttempt"("taskId");

-- CreateIndex
CREATE UNIQUE INDEX "NfcAttempt_terminalId_fencingToken_key" ON "NfcAttempt"("terminalId", "fencingToken");

-- CreateIndex
CREATE UNIQUE INDEX "NfcEvent_attemptId_sequence_key" ON "NfcEvent"("attemptId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "NfcDetection_resolvedAttemptId_key" ON "NfcDetection"("resolvedAttemptId");

-- CreateIndex
CREATE INDEX "NfcDetection_terminalId_createdAt_idx" ON "NfcDetection"("terminalId", "createdAt");

-- CreateIndex
CREATE INDEX "NfcImport_expiresAt_idx" ON "NfcImport"("expiresAt");

-- AddForeignKey
ALTER TABLE "NfcTerminal" ADD CONSTRAINT "NfcTerminal_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NfcCredential" ADD CONSTRAINT "NfcCredential_terminalId_fkey" FOREIGN KEY ("terminalId") REFERENCES "NfcTerminal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NfcBatch" ADD CONSTRAINT "NfcBatch_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NfcBatch" ADD CONSTRAINT "NfcBatch_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NfcBatch" ADD CONSTRAINT "NfcBatch_terminalId_fkey" FOREIGN KEY ("terminalId") REFERENCES "NfcTerminal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NfcTask" ADD CONSTRAINT "NfcTask_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NfcTask" ADD CONSTRAINT "NfcTask_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NfcTask" ADD CONSTRAINT "NfcTask_terminalId_fkey" FOREIGN KEY ("terminalId") REFERENCES "NfcTerminal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NfcTask" ADD CONSTRAINT "NfcTask_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "Device"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NfcTask" ADD CONSTRAINT "NfcTask_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "NfcBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NfcAttempt" ADD CONSTRAINT "NfcAttempt_terminalId_fkey" FOREIGN KEY ("terminalId") REFERENCES "NfcTerminal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NfcAttempt" ADD CONSTRAINT "NfcAttempt_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "NfcTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NfcEvent" ADD CONSTRAINT "NfcEvent_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "NfcAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NfcDetection" ADD CONSTRAINT "NfcDetection_terminalId_fkey" FOREIGN KEY ("terminalId") REFERENCES "NfcTerminal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Physical slots cannot be held without the unique terminal key.
ALTER TABLE "NfcAttempt" ADD CONSTRAINT "NfcAttempt_slot_consistent"
CHECK (("slotHeld" AND "slotKey" = "terminalId" AND "slotKey" IS NOT NULL)
    OR (NOT "slotHeld" AND "slotKey" IS NULL));
