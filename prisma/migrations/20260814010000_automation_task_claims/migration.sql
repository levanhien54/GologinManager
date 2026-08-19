-- Existing active rows predate workstation claims and cannot have a valid
-- claimant or dispatcher. Fail them explicitly so users can run them again.
UPDATE "automation_tasks"
SET
  "status" = 'FAILED',
  "completed_at" = CURRENT_TIMESTAMP,
  "error_msg" = 'Automation task interrupted by workstation protocol upgrade'
WHERE "status" IN ('QUEUED', 'RUNNING');

ALTER TABLE "automation_tasks"
ADD COLUMN "dispatch_ready_at" TIMESTAMP(3),
ADD COLUMN "claimed_by_id" TEXT,
ADD COLUMN "claimed_client_id" TEXT,
ADD COLUMN "claimed_session_id" TEXT,
ADD COLUMN "claim_heartbeat_at" TIMESTAMP(3),
ADD COLUMN "claim_expires_at" TIMESTAMP(3);

CREATE INDEX "automation_tasks_status_dispatch_ready_at_idx"
ON "automation_tasks"("status", "dispatch_ready_at");

CREATE INDEX "automation_tasks_status_claim_expires_at_idx"
ON "automation_tasks"("status", "claim_expires_at");

CREATE INDEX "automation_tasks_status_updated_at_idx"
ON "automation_tasks"("status", "updated_at");

CREATE INDEX "automation_tasks_claimed_by_id_claim_expires_at_idx"
ON "automation_tasks"("claimed_by_id", "claim_expires_at");

CREATE INDEX "automation_tasks_claimed_session_id_status_claim_expires_at_idx"
ON "automation_tasks"("claimed_session_id", "status", "claim_expires_at");

ALTER TABLE "automation_tasks"
ADD CONSTRAINT "automation_tasks_claimed_by_id_fkey"
FOREIGN KEY ("claimed_by_id") REFERENCES "users"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
