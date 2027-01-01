-- Additive: the previous release never reads these tables.
CREATE TABLE "user_restrictions" (
    "userId" TEXT NOT NULL,
    "dailyTokenLimit" BIGINT,
    "computerNetwork" TEXT NOT NULL DEFAULT 'open',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_restrictions_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "user_restrictions" ADD CONSTRAINT "user_restrictions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "user_daily_usage" (
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "tokens" BIGINT NOT NULL,

    CONSTRAINT "user_daily_usage_pkey" PRIMARY KEY ("userId", "day")
);

ALTER TABLE "user_daily_usage" ADD CONSTRAINT "user_daily_usage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A person may read their own limits. Only the server, as the system, changes them.
ALTER TABLE "user_restrictions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_restrictions_tenant ON "user_restrictions" FOR SELECT
  USING ("userId" = NULLIF(current_setting('app.user_id', true), ''));
CREATE POLICY user_restrictions_system ON "user_restrictions"
  USING ((SELECT app_rls_bypass()));

ALTER TABLE "user_daily_usage" ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_daily_usage_tenant ON "user_daily_usage" FOR SELECT
  USING ("userId" = NULLIF(current_setting('app.user_id', true), ''));
CREATE POLICY user_daily_usage_system ON "user_daily_usage"
  USING ((SELECT app_rls_bypass()));
