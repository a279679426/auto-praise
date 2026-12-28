ALTER TABLE "Device" ADD COLUMN "generationEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "generationFacts" TEXT NOT NULL DEFAULT '', ADD COLUMN "generationRules" TEXT NOT NULL DEFAULT '';
CREATE TABLE "GenerationTask" (
  "id" TEXT PRIMARY KEY, "deviceId" TEXT NOT NULL, "merchantId" TEXT NOT NULL, "storeId" TEXT NOT NULL,
  "requestId" TEXT NOT NULL, "accessHash" TEXT NOT NULL, "storeName" TEXT NOT NULL,
  "facts" TEXT NOT NULL, "rules" TEXT NOT NULL, "model" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'queued',
  "result" TEXT, "errorCode" TEXT, "traceId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "startedAt" TIMESTAMP(3), "finishedAt" TIMESTAMP(3),
  CONSTRAINT "GenerationTask_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "GenerationTask_status_check" CHECK ("status" IN ('queued','running','succeeded','failed','timed_out','cancelled','interrupted'))
);
CREATE UNIQUE INDEX "GenerationTask_deviceId_requestId_key" ON "GenerationTask"("deviceId","requestId");
CREATE INDEX "GenerationTask_status_createdAt_idx" ON "GenerationTask"("status","createdAt");
CREATE INDEX "GenerationTask_merchantId_createdAt_idx" ON "GenerationTask"("merchantId","createdAt");
