-- What the "What's new" page last showed each person about each company they follow.
CREATE TABLE "company_looks" (
    "user_id" TEXT NOT NULL,
    "instrument_id" TEXT NOT NULL,
    "state" JSONB NOT NULL,
    "visit_at" TIMESTAMPTZ(6) NOT NULL,
    "before" JSONB,
    "before_at" TIMESTAMPTZ(6),

    CONSTRAINT "company_looks_pkey" PRIMARY KEY ("user_id","instrument_id")
);

-- AddForeignKey
ALTER TABLE "company_looks" ADD CONSTRAINT "company_looks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "better_auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_looks" ADD CONSTRAINT "company_looks_instrument_id_fkey" FOREIGN KEY ("instrument_id") REFERENCES "instruments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Nothing but the app may read it. The app connects as the owner, whom this does not limit.
ALTER TABLE "company_looks" ENABLE ROW LEVEL SECURITY;
