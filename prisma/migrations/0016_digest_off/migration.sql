-- The weekly digest was on for every new account although nobody was asked. It is now off until chosen.
ALTER TABLE "user_preferences" ALTER COLUMN "digest" SET DEFAULT false;

-- Turned off only where the person never saved their preferences: nothing has written the row since set-up finished.
-- Settings, the only place with the switch, writes it later than that. A row saved there keeps what it has.
UPDATE "user_preferences" p SET "digest" = false FROM "better_auth_users" u
WHERE u."id" = p."user_id" AND p."digest" AND (u."onboarded_at" IS NULL OR p."updated_at" <= u."onboarded_at");
