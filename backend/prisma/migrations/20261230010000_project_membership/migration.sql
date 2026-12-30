CREATE TYPE "ProjectRole" AS ENUM ('OWNER','MANAGER','MEMBER','VIEWER');

CREATE TABLE "project_members" (
  "projectId" TEXT NOT NULL REFERENCES "projects"("id") ON UPDATE CASCADE ON DELETE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "users"("id") ON UPDATE CASCADE ON DELETE CASCADE,
  "role" "ProjectRole" NOT NULL,
  "removedAt" TIMESTAMP(3),
  PRIMARY KEY ("projectId","userId")
);
CREATE INDEX "project_members_userId_idx" ON "project_members"("userId");
CREATE UNIQUE INDEX "project_one_owner" ON "project_members"("projectId") WHERE "role" = 'OWNER';

-- Legacy projects did not record the creator. Prefer the current lead, then an admin.
INSERT INTO "project_members" ("projectId","userId","role")
SELECT p.id, owner.id, 'OWNER' FROM projects p
JOIN LATERAL (
  SELECT id FROM users WHERE "isActive" AND
    ((id = p."managerId" AND role = 'MANAGER') OR role = 'ADMIN')
  ORDER BY (id = p."managerId") DESC, "createdAt", id LIMIT 1
) owner ON TRUE;

ALTER TABLE "invitations"
  ADD COLUMN "projectId" TEXT REFERENCES "projects"("id") ON UPDATE CASCADE ON DELETE CASCADE,
  ADD COLUMN "projectRole" "ProjectRole",
  ADD COLUMN "recipientId" TEXT REFERENCES "users"("id") ON UPDATE CASCADE ON DELETE CASCADE;
CREATE INDEX "invitations_recipientId_idx" ON "invitations"("recipientId");
CREATE UNIQUE INDEX "pending_project_invitation" ON "invitations"("projectId",email)
  WHERE "acceptedAt" IS NULL AND "revokedAt" IS NULL AND "projectId" IS NOT NULL;
