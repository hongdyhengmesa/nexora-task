CREATE TABLE "task_comment_receipts" (
    "commentId" TEXT NOT NULL REFERENCES "task_comments"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "deliveredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seenAt" TIMESTAMP(3),
    PRIMARY KEY ("commentId", "userId")
);

CREATE INDEX "task_comment_receipts_userId_idx" ON "task_comment_receipts"("userId");
