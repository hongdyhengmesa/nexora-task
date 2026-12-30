ALTER TABLE "task_comments" ADD COLUMN "replyToId" TEXT;
ALTER TABLE "task_comments" ADD CONSTRAINT "task_comments_replyToId_fkey"
  FOREIGN KEY ("replyToId") REFERENCES "task_comments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "task_comments_replyToId_idx" ON "task_comments"("replyToId");
