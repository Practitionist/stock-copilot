-- AlterEnum
ALTER TYPE "RunKind" ADD VALUE 'DEEP_PLAN';

-- CreateTable
CREATE TABLE "board_shares" (
    "board_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "state" JSONB NOT NULL,
    "expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "board_shares_pkey" PRIMARY KEY ("board_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "board_shares_token_hash_key" ON "board_shares"("token_hash");

-- AddForeignKey
ALTER TABLE "board_shares" ADD CONSTRAINT "board_shares_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE CASCADE ON UPDATE CASCADE;
