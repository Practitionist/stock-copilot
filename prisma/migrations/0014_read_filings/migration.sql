-- What a person's own document says it is about, also for a company that is not in our list, and what is shown when it is opened.
ALTER TABLE "filings" ADD COLUMN "company_name" TEXT, ADD COLUMN "opening" JSONB;
