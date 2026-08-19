CREATE TYPE "GologinCloudRequestOutcome" AS ENUM (
    'SUCCEEDED',
    'FAILED',
    'TOKEN_INVALIDATED'
);

ALTER TABLE "gologin_cloud_rate_limits"
ADD COLUMN "next_request_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "pending_reservation_id" UUID,
ADD COLUMN "pending_started_at" TIMESTAMP(3),
ADD COLUMN "last_reservation_id" UUID,
ADD COLUMN "last_outcome" "GologinCloudRequestOutcome",
ADD COLUMN "last_completed_at" TIMESTAMP(3);

CREATE UNIQUE INDEX "gologin_cloud_rate_limits_pending_reservation_id_key"
ON "gologin_cloud_rate_limits"("pending_reservation_id");
