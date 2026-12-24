-- CreateTable
CREATE TABLE "boards" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "last_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "boards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "board_versions" (
    "board_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "parent" INTEGER,
    "by" TEXT NOT NULL,
    "run_id" TEXT,
    "request_key" TEXT,
    "operations" JSONB NOT NULL,
    "state" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "board_versions_pkey" PRIMARY KEY ("board_id","version")
);

-- CreateIndex
CREATE UNIQUE INDEX "boards_conversation_id_key" ON "boards"("conversation_id");

-- CreateIndex
CREATE INDEX "boards_user_id_updated_at_idx" ON "boards"("user_id", "updated_at" DESC);

-- CreateIndex
CREATE INDEX "board_versions_run_id_idx" ON "board_versions"("run_id");

-- CreateIndex
CREATE UNIQUE INDEX "board_versions_board_id_request_key_key" ON "board_versions"("board_id", "request_key");

-- AddForeignKey
ALTER TABLE "boards" ADD CONSTRAINT "boards_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "better_auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boards" ADD CONSTRAINT "boards_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "board_versions" ADD CONSTRAINT "board_versions_board_id_fkey" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE CASCADE ON UPDATE CASCADE;
