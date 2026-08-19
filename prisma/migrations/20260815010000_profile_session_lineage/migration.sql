ALTER TABLE "profiles"
ADD COLUMN "last_session_id" TEXT,
ADD COLUMN "last_session_user_id" TEXT,
ADD COLUMN "last_session_client_id" TEXT;

-- Preserve authorization for sessions that are already live when this
-- migration is deployed, including an expired row awaiting cleanup.
UPDATE "profiles" AS profile
SET
    "last_session_id" = session_lock."session_id",
    "last_session_user_id" = session_lock."user_id",
    "last_session_client_id" = session_lock."client_id"
FROM "session_locks" AS session_lock
WHERE session_lock."profile_id" = profile."id";

CREATE INDEX "session_stop_receipts_committed_at_idx"
ON "session_stop_receipts"("committed_at");
