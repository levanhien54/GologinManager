CREATE TABLE "profile_cloud_sync_outbox" (
    "profile_id" TEXT NOT NULL,
    "cookie_hash" TEXT NOT NULL,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "enqueued_at" TIMESTAMP(3),
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "last_attempt_at" TIMESTAMP(3),
    "last_error" TEXT,

    CONSTRAINT "profile_cloud_sync_outbox_pkey" PRIMARY KEY ("profile_id")
);

CREATE INDEX "profile_cloud_sync_outbox_requested_at_idx"
ON "profile_cloud_sync_outbox"("requested_at");

ALTER TABLE "profile_cloud_sync_outbox"
ADD CONSTRAINT "profile_cloud_sync_outbox_profile_id_fkey"
FOREIGN KEY ("profile_id") REFERENCES "profiles"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "session_stop_receipts" (
    "stop_request_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "profile_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "payload_hash" TEXT NOT NULL,
    "cookies_changed" BOOLEAN NOT NULL,
    "cookie_hash" TEXT,
    "committed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_stop_receipts_pkey" PRIMARY KEY ("stop_request_id")
);

CREATE UNIQUE INDEX "session_stop_receipts_session_id_key"
ON "session_stop_receipts"("session_id");

CREATE INDEX "session_stop_receipts_profile_id_committed_at_idx"
ON "session_stop_receipts"("profile_id", "committed_at");

CREATE INDEX "session_stop_receipts_user_id_committed_at_idx"
ON "session_stop_receipts"("user_id", "committed_at");

ALTER TABLE "session_stop_receipts"
ADD CONSTRAINT "session_stop_receipts_profile_id_fkey"
FOREIGN KEY ("profile_id") REFERENCES "profiles"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "session_stop_receipts"
ADD CONSTRAINT "session_stop_receipts_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "users"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
