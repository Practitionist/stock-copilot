-- The whole schema. Prisma generated it from prisma/schema, except what its schema language cannot say:
-- the two extensions, the generated "tsv" column, the HNSW index, and the checks and triggers at the end.
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UsageUnit" AS ENUM ('QUICK', 'DEEP');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('PENDING', 'ACTIVE', 'PAST_DUE', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "EntityType" AS ENUM ('GENERAL', 'BANK', 'NBFC', 'INSURER');

-- CreateEnum
CREATE TYPE "StatementBasis" AS ENUM ('CONSOLIDATED', 'STANDALONE');

-- CreateEnum
CREATE TYPE "PeriodType" AS ENUM ('ANNUAL', 'QUARTER');

-- CreateEnum
CREATE TYPE "DataLicence" AS ENUM ('PUBLIC', 'COMMERCIAL', 'UNLICENSED', 'USER', 'TEST');

-- CreateEnum
CREATE TYPE "MetricStatus" AS ENUM ('OK', 'INSUFFICIENT_DATA', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "FilingStatus" AS ENUM ('DISCOVERED', 'FETCHING', 'PARSED', 'INDEXED', 'FAILED');

-- CreateEnum
CREATE TYPE "RunKind" AS ENUM ('QUICK_ANSWER', 'DEEP_MEMO', 'THESIS_DRAFT', 'THESIS_REVIEW', 'GUIDANCE_EXTRACT', 'FILING_DIFF', 'SCREEN_PARSE');

-- CreateEnum
CREATE TYPE "RunStatus" AS ENUM ('QUEUED', 'RUNNING', 'VALIDATING', 'SUCCEEDED', 'TRIMMED', 'DECLINED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LensVersionStatus" AS ENUM ('DRAFT', 'TESTING', 'PASSED', 'FAILED');

-- CreateEnum
CREATE TYPE "ThesisStatus" AS ENUM ('DRAFT', 'INTACT', 'WATCH', 'BROKEN', 'ARCHIVED');

-- CreateTable
CREATE TABLE "better_auth_users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "email_verified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "role" TEXT NOT NULL DEFAULT 'investor',
    "credit_balance" INTEGER NOT NULL DEFAULT 50,
    "plan_tier" TEXT NOT NULL DEFAULT 'Starter Free',
    "onboarding_completed" BOOLEAN NOT NULL DEFAULT false,
    "onboarded_at" TIMESTAMPTZ(6),
    "onboarding_step" INTEGER NOT NULL DEFAULT 1,
    "onboarding_preferences" JSONB NOT NULL DEFAULT '{}',
    "banned" BOOLEAN DEFAULT false,
    "ban_reason" TEXT,
    "ban_expires" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "two_factor_enabled" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "better_auth_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "better_auth_sessions" (
    "id" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "token" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "impersonated_by" TEXT,
    "user_id" TEXT NOT NULL,

    CONSTRAINT "better_auth_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "better_auth_accounts" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "provider_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "access_token" TEXT,
    "refresh_token" TEXT,
    "id_token" TEXT,
    "access_token_expires_at" TIMESTAMPTZ(6),
    "refresh_token_expires_at" TIMESTAMPTZ(6),
    "scope" TEXT,
    "password" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "better_auth_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "better_auth_verifications" (
    "id" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "better_auth_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "better_auth_two_factors" (
    "id" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "backup_codes" TEXT NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT true,
    "failed_verification_count" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(6),
    "user_id" TEXT NOT NULL,

    CONSTRAINT "better_auth_two_factors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "better_auth_rate_limits" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "last_request" BIGINT NOT NULL,

    CONSTRAINT "better_auth_rate_limits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plans" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "quick_per_month" INTEGER NOT NULL,
    "deep_per_month" INTEGER NOT NULL,
    "thesis_limit" INTEGER NOT NULL,
    "features" JSONB NOT NULL DEFAULT '[]',
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_prices" (
    "id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "interval" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "razorpay_plan_id" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "plan_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "topup_packs" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" "UsageUnit" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "valid_days" INTEGER NOT NULL DEFAULT 365,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "topup_packs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "price_id" TEXT NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'PENDING',
    "razorpay_id" TEXT,
    "current_period_start" TIMESTAMPTZ(6),
    "current_period_end" TIMESTAMPTZ(6),
    "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_grants" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "unit" "UsageUnit" NOT NULL,
    "amount" INTEGER NOT NULL,
    "remaining" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_entries" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "grant_id" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "run_id" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "reason" TEXT,
    "actor_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "purpose" TEXT NOT NULL,
    "ref_id" TEXT NOT NULL,
    "razorpay_order_id" TEXT,
    "razorpay_payment_id" TEXT,
    "amount_minor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CREATED',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_events" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "processed_at" TIMESTAMPTZ(6),
    "error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "instruments" (
    "id" TEXT NOT NULL,
    "exchange" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "isin" TEXT,
    "cik" TEXT,
    "sector" TEXT,
    "industry" TEXT,
    "entity_type" "EntityType" NOT NULL DEFAULT 'GENERAL',
    "phase" INTEGER NOT NULL DEFAULT 4,
    "coverage" BOOLEAN NOT NULL DEFAULT false,
    "about" TEXT,
    "about_source" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "instruments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_bars" (
    "instrument_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "open" DECIMAL(20,6) NOT NULL,
    "high" DECIMAL(20,6) NOT NULL,
    "low" DECIMAL(20,6) NOT NULL,
    "close" DECIMAL(20,6) NOT NULL,
    "adj_close" DECIMAL(20,6) NOT NULL,
    "volume" BIGINT NOT NULL,
    "source" TEXT NOT NULL,
    "licence" "DataLicence" NOT NULL,

    CONSTRAINT "price_bars_pkey" PRIMARY KEY ("instrument_id","date")
);

-- CreateTable
CREATE TABLE "statement_periods" (
    "id" TEXT NOT NULL,
    "instrument_id" TEXT NOT NULL,
    "basis" "StatementBasis" NOT NULL,
    "period_type" "PeriodType" NOT NULL,
    "period_end" DATE NOT NULL,
    "fiscal_label" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "integrity" JSONB NOT NULL DEFAULT '[]',
    "source" TEXT NOT NULL,
    "source_url" TEXT,
    "licence" "DataLicence" NOT NULL,
    "filed_at" TIMESTAMPTZ(6),
    "filing_id" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "superseded_by_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "statement_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "metric_values" (
    "id" TEXT NOT NULL,
    "instrument_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "period_type" "PeriodType" NOT NULL,
    "period_end" DATE NOT NULL,
    "value" DOUBLE PRECISION,
    "status" "MetricStatus" NOT NULL,
    "missing" JSONB NOT NULL DEFAULT '[]',
    "formula_version" TEXT NOT NULL,
    "inputs" JSONB NOT NULL DEFAULT '{}',
    "is_latest" BOOLEAN NOT NULL DEFAULT false,
    "computed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "metric_values_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shareholding_periods" (
    "instrument_id" TEXT NOT NULL,
    "period_end" DATE NOT NULL,
    "promoter_pct" DOUBLE PRECISION,
    "promoter_pledged_pct" DOUBLE PRECISION,
    "fii_pct" DOUBLE PRECISION,
    "dii_pct" DOUBLE PRECISION,
    "public_pct" DOUBLE PRECISION,
    "source" TEXT NOT NULL,
    "source_url" TEXT,
    "licence" "DataLicence" NOT NULL,

    CONSTRAINT "shareholding_periods_pkey" PRIMARY KEY ("instrument_id","period_end")
);

-- CreateTable
CREATE TABLE "corporate_events" (
    "id" TEXT NOT NULL,
    "instrument_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}',
    "source" TEXT NOT NULL,
    "source_url" TEXT,
    "licence" "DataLicence" NOT NULL,

    CONSTRAINT "corporate_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fx_rates" (
    "pair" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "rate" DECIMAL(18,8) NOT NULL,
    "source" TEXT NOT NULL,
    "licence" "DataLicence" NOT NULL,

    CONSTRAINT "fx_rates_pkey" PRIMARY KEY ("pair","date")
);

-- CreateTable
CREATE TABLE "filings" (
    "id" TEXT NOT NULL,
    "instrument_id" TEXT,
    "owner_user_id" TEXT,
    "type" TEXT NOT NULL,
    "form" TEXT,
    "title" TEXT NOT NULL,
    "period_end" DATE,
    "filed_at" TIMESTAMPTZ(6),
    "source_url" TEXT,
    "external_id" TEXT,
    "storage_key" TEXT,
    "content_hash" TEXT,
    "byte_size" INTEGER,
    "source" TEXT NOT NULL,
    "licence" "DataLicence" NOT NULL,
    "status" "FilingStatus" NOT NULL DEFAULT 'DISCOVERED',
    "error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "filings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_chunks" (
    "id" TEXT NOT NULL,
    "filing_id" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "page" INTEGER,
    "section" TEXT,
    "text" TEXT NOT NULL,
    "token_count" INTEGER NOT NULL,
    "tsv" tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce("section", '') || ' ' || "text")) STORED,
    "embedding" vector(1536),
    "embedding_model" TEXT,

    CONSTRAINT "document_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversations" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "instrument_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messages" (
    "id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "run_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_runs" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "kind" "RunKind" NOT NULL,
    "status" "RunStatus" NOT NULL DEFAULT 'QUEUED',
    "instrument_id" TEXT,
    "conversation_id" TEXT,
    "idempotency_key" TEXT,
    "input" JSONB NOT NULL,
    "evidence" JSONB NOT NULL DEFAULT '{}',
    "output" JSONB,
    "validation" JSONB,
    "model_id" TEXT,
    "prompt_refs" JSONB NOT NULL DEFAULT '[]',
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_micro_usd" INTEGER NOT NULL DEFAULT 0,
    "latency_ms" INTEGER,
    "error" TEXT,
    "request_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "ai_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_run_steps" (
    "id" TEXT NOT NULL,
    "run_id" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "input" JSONB,
    "output" JSONB,
    "duration_ms" INTEGER,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_run_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lenses" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "active_version_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "lenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lens_versions" (
    "id" TEXT NOT NULL,
    "lens_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "body" TEXT NOT NULL,
    "note" TEXT,
    "status" "LensVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "eval_report" JSONB,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lens_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "theses" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "instrument_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "status" "ThesisStatus" NOT NULL DEFAULT 'DRAFT',
    "last_checked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "theses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "thesis_claims" (
    "id" TEXT NOT NULL,
    "thesis_id" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "metric_key" TEXT,
    "operator" TEXT,
    "threshold" DOUBLE PRECISION,
    "period_type" "PeriodType",
    "status" TEXT NOT NULL DEFAULT 'UNCHECKED',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "thesis_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "thesis_checks" (
    "id" TEXT NOT NULL,
    "claim_id" TEXT NOT NULL,
    "trigger_key" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "observed" DOUBLE PRECISION,
    "explanation" TEXT NOT NULL,
    "evidence" JSONB NOT NULL DEFAULT '[]',
    "run_id" TEXT,
    "checked_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "thesis_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_items" (
    "id" TEXT NOT NULL,
    "instrument_id" TEXT NOT NULL,
    "filing_id" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "quote" TEXT NOT NULL,
    "chunk_id" TEXT NOT NULL,
    "metric_key" TEXT,
    "target_low" DOUBLE PRECISION,
    "target_high" DOUBLE PRECISION,
    "target_period" TEXT,
    "due_date" DATE,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "resolution" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "model_portfolios" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "methodology" TEXT NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "constituents" JSONB NOT NULL DEFAULT '[]',
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "model_portfolios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "corrections" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "affected" TEXT,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "fixed_at" TIMESTAMPTZ(6),
    "published" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "corrections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_preferences" (
    "user_id" TEXT NOT NULL,
    "market" TEXT NOT NULL DEFAULT 'IN',
    "explain_level" TEXT NOT NULL DEFAULT 'PLAIN',
    "base_currency" TEXT NOT NULL DEFAULT 'INR',
    "digest" BOOLEAN NOT NULL DEFAULT true,
    "theme" TEXT NOT NULL DEFAULT 'system',
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "user_preferences_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "watchlists" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "watchlists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "watchlist_items" (
    "watchlist_id" TEXT NOT NULL,
    "instrument_id" TEXT NOT NULL,
    "added_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "watchlist_items_pkey" PRIMARY KEY ("watchlist_id","instrument_id")
);

-- CreateTable
CREATE TABLE "investor_portfolios" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "investor_portfolios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holdings" (
    "id" TEXT NOT NULL,
    "portfolio_id" TEXT NOT NULL,
    "instrument_id" TEXT NOT NULL,
    "quantity" DECIMAL(20,6) NOT NULL,
    "avg_cost" DECIMAL(20,6) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "holdings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_screens" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "query" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_screens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_notifications" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "href" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'INFO',
    "dedupe_key" TEXT NOT NULL,
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_records" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "purpose" TEXT NOT NULL,
    "notice_version" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consent_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "privacy_requests" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "details" TEXT,
    "outcome" JSONB,
    "due_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "privacy_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "nominees" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contact" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nominees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_runs" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "counts" JSONB NOT NULL DEFAULT '{}',
    "error" TEXT,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "job_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "actor_id" TEXT,
    "action" TEXT NOT NULL,
    "target" TEXT,
    "reason" TEXT,
    "meta" JSONB NOT NULL DEFAULT '{}',
    "request_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "better_auth_users_email_key" ON "better_auth_users"("email");

-- CreateIndex
CREATE INDEX "better_auth_users_role_idx" ON "better_auth_users"("role");

-- CreateIndex
CREATE UNIQUE INDEX "better_auth_sessions_token_key" ON "better_auth_sessions"("token");

-- CreateIndex
CREATE INDEX "better_auth_sessions_user_id_idx" ON "better_auth_sessions"("user_id");

-- CreateIndex
CREATE INDEX "better_auth_accounts_user_id_idx" ON "better_auth_accounts"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "better_auth_accounts_provider_id_account_id_key" ON "better_auth_accounts"("provider_id", "account_id");

-- CreateIndex
CREATE INDEX "better_auth_two_factors_user_id_idx" ON "better_auth_two_factors"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "better_auth_rate_limits_key_key" ON "better_auth_rate_limits"("key");

-- CreateIndex
CREATE UNIQUE INDEX "plan_prices_plan_id_interval_currency_key" ON "plan_prices"("plan_id", "interval", "currency");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_razorpay_id_key" ON "subscriptions"("razorpay_id");

-- CreateIndex
CREATE INDEX "subscriptions_user_id_status_idx" ON "subscriptions"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "credit_grants_idempotency_key_key" ON "credit_grants"("idempotency_key");

-- CreateIndex
CREATE INDEX "credit_grants_user_id_unit_expires_at_idx" ON "credit_grants"("user_id", "unit", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "usage_entries_idempotency_key_key" ON "usage_entries"("idempotency_key");

-- CreateIndex
CREATE INDEX "usage_entries_user_id_created_at_idx" ON "usage_entries"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "usage_entries_run_id_idx" ON "usage_entries"("run_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_razorpay_order_id_key" ON "payments"("razorpay_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_razorpay_payment_id_key" ON "payments"("razorpay_payment_id");

-- CreateIndex
CREATE INDEX "payments_user_id_created_at_idx" ON "payments"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "instruments_country_phase_idx" ON "instruments"("country", "phase");

-- CreateIndex
CREATE INDEX "instruments_isin_idx" ON "instruments"("isin");

-- CreateIndex
CREATE INDEX "instruments_cik_idx" ON "instruments"("cik");

-- CreateIndex
CREATE INDEX "instruments_name_trgm_idx" ON "instruments" USING GIN ("name" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "instruments_symbol_trgm_idx" ON "instruments" USING GIN ("symbol" gin_trgm_ops);

-- CreateIndex
CREATE UNIQUE INDEX "instruments_exchange_symbol_key" ON "instruments"("exchange", "symbol");

-- CreateIndex
CREATE INDEX "statement_periods_instrument_id_period_type_period_end_idx" ON "statement_periods"("instrument_id", "period_type", "period_end" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "statement_periods_instrument_id_basis_period_type_period_en_key" ON "statement_periods"("instrument_id", "basis", "period_type", "period_end", "version");

-- CreateIndex
CREATE INDEX "metric_values_key_is_latest_value_idx" ON "metric_values"("key", "is_latest", "value");

-- CreateIndex
CREATE UNIQUE INDEX "metric_values_instrument_id_key_period_type_period_end_key" ON "metric_values"("instrument_id", "key", "period_type", "period_end");

-- CreateIndex
CREATE INDEX "corporate_events_date_idx" ON "corporate_events"("date");

-- CreateIndex
CREATE UNIQUE INDEX "corporate_events_instrument_id_type_date_title_key" ON "corporate_events"("instrument_id", "type", "date", "title");

-- CreateIndex
CREATE INDEX "filings_instrument_id_filed_at_idx" ON "filings"("instrument_id", "filed_at" DESC);

-- CreateIndex
CREATE INDEX "filings_owner_user_id_idx" ON "filings"("owner_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "filings_source_external_id_key" ON "filings"("source", "external_id");

-- CreateIndex
CREATE INDEX "document_chunks_tsv_idx" ON "document_chunks" USING GIN ("tsv");

-- CreateIndex
CREATE INDEX "document_chunks_embedding_idx" ON "document_chunks" USING hnsw ("embedding" vector_cosine_ops);

-- CreateIndex
CREATE UNIQUE INDEX "document_chunks_filing_id_ordinal_key" ON "document_chunks"("filing_id", "ordinal");

-- CreateIndex
CREATE INDEX "conversations_user_id_updated_at_idx" ON "conversations"("user_id", "updated_at" DESC);

-- CreateIndex
CREATE INDEX "messages_conversation_id_created_at_idx" ON "messages"("conversation_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ai_runs_idempotency_key_key" ON "ai_runs"("idempotency_key");

-- CreateIndex
CREATE INDEX "ai_runs_user_id_created_at_idx" ON "ai_runs"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "ai_runs_status_created_at_idx" ON "ai_runs"("status", "created_at");

-- CreateIndex
CREATE INDEX "ai_runs_created_at_idx" ON "ai_runs"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ai_run_steps_run_id_ordinal_key" ON "ai_run_steps"("run_id", "ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "lenses_slug_key" ON "lenses"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "lenses_active_version_id_key" ON "lenses"("active_version_id");

-- CreateIndex
CREATE UNIQUE INDEX "lens_versions_lens_id_version_key" ON "lens_versions"("lens_id", "version");

-- CreateIndex
CREATE INDEX "theses_user_id_status_idx" ON "theses"("user_id", "status");

-- CreateIndex
CREATE INDEX "theses_instrument_id_idx" ON "theses"("instrument_id");

-- CreateIndex
CREATE UNIQUE INDEX "thesis_claims_thesis_id_ordinal_key" ON "thesis_claims"("thesis_id", "ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "thesis_checks_claim_id_trigger_key_key" ON "thesis_checks"("claim_id", "trigger_key");

-- CreateIndex
CREATE INDEX "guidance_items_instrument_id_status_idx" ON "guidance_items"("instrument_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "watchlists_user_id_name_key" ON "watchlists"("user_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "investor_portfolios_user_id_name_key" ON "investor_portfolios"("user_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "holdings_portfolio_id_instrument_id_key" ON "holdings"("portfolio_id", "instrument_id");

-- CreateIndex
CREATE INDEX "user_notifications_user_id_created_at_idx" ON "user_notifications"("user_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "user_notifications_user_id_dedupe_key_key" ON "user_notifications"("user_id", "dedupe_key");

-- CreateIndex
CREATE INDEX "consent_records_user_id_purpose_created_at_idx" ON "consent_records"("user_id", "purpose", "created_at" DESC);

-- CreateIndex
CREATE INDEX "privacy_requests_status_due_at_idx" ON "privacy_requests"("status", "due_at");

-- CreateIndex
CREATE UNIQUE INDEX "nominees_user_id_key" ON "nominees"("user_id");

-- CreateIndex
CREATE INDEX "job_runs_name_started_at_idx" ON "job_runs"("name", "started_at" DESC);

-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at" DESC);

-- AddForeignKey
ALTER TABLE "better_auth_sessions" ADD CONSTRAINT "better_auth_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "better_auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "better_auth_accounts" ADD CONSTRAINT "better_auth_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "better_auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "better_auth_two_factors" ADD CONSTRAINT "better_auth_two_factors_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "better_auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_prices" ADD CONSTRAINT "plan_prices_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "better_auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_price_id_fkey" FOREIGN KEY ("price_id") REFERENCES "plan_prices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_grants" ADD CONSTRAINT "credit_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "better_auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_entries" ADD CONSTRAINT "usage_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "better_auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_entries" ADD CONSTRAINT "usage_entries_grant_id_fkey" FOREIGN KEY ("grant_id") REFERENCES "credit_grants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "better_auth_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_bars" ADD CONSTRAINT "price_bars_instrument_id_fkey" FOREIGN KEY ("instrument_id") REFERENCES "instruments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statement_periods" ADD CONSTRAINT "statement_periods_instrument_id_fkey" FOREIGN KEY ("instrument_id") REFERENCES "instruments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statement_periods" ADD CONSTRAINT "statement_periods_filing_id_fkey" FOREIGN KEY ("filing_id") REFERENCES "filings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "metric_values" ADD CONSTRAINT "metric_values_instrument_id_fkey" FOREIGN KEY ("instrument_id") REFERENCES "instruments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shareholding_periods" ADD CONSTRAINT "shareholding_periods_instrument_id_fkey" FOREIGN KEY ("instrument_id") REFERENCES "instruments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corporate_events" ADD CONSTRAINT "corporate_events_instrument_id_fkey" FOREIGN KEY ("instrument_id") REFERENCES "instruments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "filings" ADD CONSTRAINT "filings_instrument_id_fkey" FOREIGN KEY ("instrument_id") REFERENCES "instruments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "filings" ADD CONSTRAINT "filings_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "better_auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_chunks" ADD CONSTRAINT "document_chunks_filing_id_fkey" FOREIGN KEY ("filing_id") REFERENCES "filings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "better_auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "better_auth_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_instrument_id_fkey" FOREIGN KEY ("instrument_id") REFERENCES "instruments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_run_steps" ADD CONSTRAINT "ai_run_steps_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "ai_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lens_versions" ADD CONSTRAINT "lens_versions_lens_id_fkey" FOREIGN KEY ("lens_id") REFERENCES "lenses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theses" ADD CONSTRAINT "theses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "better_auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theses" ADD CONSTRAINT "theses_instrument_id_fkey" FOREIGN KEY ("instrument_id") REFERENCES "instruments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "thesis_claims" ADD CONSTRAINT "thesis_claims_thesis_id_fkey" FOREIGN KEY ("thesis_id") REFERENCES "theses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "thesis_checks" ADD CONSTRAINT "thesis_checks_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "thesis_claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_items" ADD CONSTRAINT "guidance_items_instrument_id_fkey" FOREIGN KEY ("instrument_id") REFERENCES "instruments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_items" ADD CONSTRAINT "guidance_items_filing_id_fkey" FOREIGN KEY ("filing_id") REFERENCES "filings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "better_auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watchlists" ADD CONSTRAINT "watchlists_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "better_auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watchlist_items" ADD CONSTRAINT "watchlist_items_watchlist_id_fkey" FOREIGN KEY ("watchlist_id") REFERENCES "watchlists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watchlist_items" ADD CONSTRAINT "watchlist_items_instrument_id_fkey" FOREIGN KEY ("instrument_id") REFERENCES "instruments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investor_portfolios" ADD CONSTRAINT "investor_portfolios_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "better_auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holdings" ADD CONSTRAINT "holdings_portfolio_id_fkey" FOREIGN KEY ("portfolio_id") REFERENCES "investor_portfolios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holdings" ADD CONSTRAINT "holdings_instrument_id_fkey" FOREIGN KEY ("instrument_id") REFERENCES "instruments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_screens" ADD CONSTRAINT "saved_screens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "better_auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_notifications" ADD CONSTRAINT "user_notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "better_auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "better_auth_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "privacy_requests" ADD CONSTRAINT "privacy_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "better_auth_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nominees" ADD CONSTRAINT "nominees_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "better_auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Invariants enforced by the database, not only by application code.
ALTER TABLE "credit_grants" ADD CONSTRAINT "credit_grants_remaining_range" CHECK ("remaining" >= 0 AND "remaining" <= "amount");
ALTER TABLE "usage_entries" ADD CONSTRAINT "usage_entries_delta_nonzero" CHECK ("delta" <> 0);
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_positive" CHECK ("amount_minor" > 0);

-- Append-only tables: updates are rejected, except detaching an erased user.
CREATE FUNCTION "reject_append_only_update"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(OLD) - 'user_id') = (to_jsonb(NEW) - 'user_id') AND NEW."user_id" IS NULL THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END $$;
CREATE TRIGGER "usage_entries_append_only" BEFORE UPDATE ON "usage_entries" FOR EACH ROW EXECUTE FUNCTION "reject_append_only_update"();
CREATE TRIGGER "consent_records_append_only" BEFORE UPDATE ON "consent_records" FOR EACH ROW EXECUTE FUNCTION "reject_append_only_update"();
