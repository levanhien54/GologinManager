CREATE TABLE "gologin_cloud_rate_limits" (
    "token_hash" CHAR(64) NOT NULL,
    "window_started_at" TIMESTAMP(3) NOT NULL,
    "reservation_count" INTEGER NOT NULL DEFAULT 0,
    "invalidated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "gologin_cloud_rate_limits_pkey" PRIMARY KEY ("token_hash")
);
