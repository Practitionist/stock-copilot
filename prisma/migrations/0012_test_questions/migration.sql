-- CreateTable
CREATE TABLE "test_questions" (
    "id" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "must_cover" TEXT NOT NULL,
    "instrument_id" TEXT NOT NULL,
    "lens_id" TEXT,
    "answer" JSONB,
    "answered_with" TEXT,
    "answered_at" TIMESTAMPTZ(6),
    "run_id" TEXT,
    "running_since" TIMESTAMPTZ(6),
    "verdict" TEXT,
    "note" TEXT,
    "previous_verdict" TEXT,
    "previous_note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "test_questions_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "test_questions" ADD CONSTRAINT "test_questions_instrument_id_fkey" FOREIGN KEY ("instrument_id") REFERENCES "instruments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_questions" ADD CONSTRAINT "test_questions_lens_id_fkey" FOREIGN KEY ("lens_id") REFERENCES "lenses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_questions" ADD CONSTRAINT "test_questions_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "ai_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Nothing but the app may read it. The app connects as the owner, whom this does not limit.
ALTER TABLE "test_questions" ENABLE ROW LEVEL SECURITY;
