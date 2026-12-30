CREATE TABLE "workspace_backgrounds" (
    "userId" TEXT NOT NULL,
    "image" BYTEA NOT NULL,
    CONSTRAINT "workspace_backgrounds_pkey" PRIMARY KEY ("userId"),
    CONSTRAINT "workspace_backgrounds_userId_fkey" FOREIGN KEY ("userId")
        REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
