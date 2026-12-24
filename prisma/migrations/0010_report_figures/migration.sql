-- CreateEnum
CREATE TYPE "ReportReadStatus" AS ENUM ('READING', 'REVIEW', 'CONFIRMED', 'FAILED');

-- AlterEnum
ALTER TYPE "RunKind" ADD VALUE 'REPORT_LABELS';

-- CreateTable
CREATE TABLE "report_reads" (
    "filing_id" TEXT NOT NULL,
    "status" "ReportReadStatus" NOT NULL DEFAULT 'READING',
    "error" TEXT,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "read" JSONB,
    "edits" JSONB NOT NULL DEFAULT '{}',
    "revision" INTEGER NOT NULL DEFAULT 0,
    "confirmed_revision" INTEGER,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_reads_pkey" PRIMARY KEY ("filing_id")
);

-- CreateTable
CREATE TABLE "report_statements" (
    "id" TEXT NOT NULL,
    "filing_id" TEXT NOT NULL,
    "basis" "StatementBasis" NOT NULL,
    "period_end" DATE NOT NULL,
    "report_end" DATE NOT NULL,
    "entity_type" "EntityType" NOT NULL,
    "currency" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "places" JSONB NOT NULL,
    "integrity" JSONB NOT NULL DEFAULT '[]',
    "confirmed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_statements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "report_statements_filing_id_basis_period_end_key" ON "report_statements"("filing_id", "basis", "period_end");

-- AddForeignKey
ALTER TABLE "report_reads" ADD CONSTRAINT "report_reads_filing_id_fkey" FOREIGN KEY ("filing_id") REFERENCES "filings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_statements" ADD CONSTRAINT "report_statements_filing_id_fkey" FOREIGN KEY ("filing_id") REFERENCES "filings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

