CREATE TABLE "task_comment_files" (
  "commentId" TEXT PRIMARY KEY REFERENCES "task_comments"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "fileName" TEXT NOT NULL,
  "fileSize" INTEGER NOT NULL,
  "mimeType" TEXT NOT NULL,
  "content" BYTEA NOT NULL
);
