CREATE TABLE "attachment_contents" (
  "attachmentId" TEXT PRIMARY KEY REFERENCES "attachments"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "bytes" BYTEA NOT NULL
);
