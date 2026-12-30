ALTER TABLE "users"
  ADD COLUMN "phone" TEXT,
  ADD COLUMN "accent" TEXT NOT NULL DEFAULT 'indigo',
  ADD COLUMN "mutedEvents" "NotificationType"[] NOT NULL DEFAULT ARRAY[]::"NotificationType"[],
  ADD COLUMN "signIns" TIMESTAMP(3)[] NOT NULL DEFAULT ARRAY[]::TIMESTAMP(3)[];
