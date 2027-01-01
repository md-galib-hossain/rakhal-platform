-- Support tickets: a short ticket ID per feedback and a history the reporter can read.
CREATE OR REPLACE FUNCTION rakhal_public_id(kind text) RETURNS text
LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  alphabet CONSTANT text := '23456789BCDFGHJKLMNPQRSTVWXYZ';
  size CONSTANT int := CASE kind WHEN 'F' THEN 5 ELSE 6 END;
  code text;
  taken boolean;
BEGIN
  LOOP
    code := kind || '-';
    FOR i IN 1..size LOOP
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    END LOOP;
    IF kind = 'F' THEN
      SELECT EXISTS (SELECT 1 FROM "Farm" WHERE "publicId" = code) INTO taken;
    ELSIF kind = 'T' THEN
      SELECT EXISTS (SELECT 1 FROM "SupportFeedback" WHERE "publicId" = code) INTO taken;
    ELSE
      SELECT EXISTS (SELECT 1 FROM "Cattle" WHERE "publicId" = code) INTO taken;
    END IF;
    IF NOT taken THEN
      RETURN code;
    END IF;
  END LOOP;
END $$;

ALTER TABLE "SupportFeedback" ADD COLUMN "publicId" TEXT;
CREATE UNIQUE INDEX "SupportFeedback_publicId_key" ON "SupportFeedback"("publicId");

-- One statement per row: the function has to see the codes given to the rows before it.
DO $$
DECLARE
  row_id text;
BEGIN
  FOR row_id IN SELECT "id" FROM "SupportFeedback" LOOP
    UPDATE "SupportFeedback" SET "publicId" = rakhal_public_id('T') WHERE "id" = row_id;
  END LOOP;
END $$;

ALTER TABLE "SupportFeedback" ALTER COLUMN "publicId" SET DEFAULT rakhal_public_id('T'::text);
ALTER TABLE "SupportFeedback" ALTER COLUMN "publicId" SET NOT NULL;

DROP INDEX IF EXISTS "SupportFeedback_farmId_idx";
CREATE INDEX "SupportFeedback_farmId_userId_createdAt_idx" ON "SupportFeedback"("farmId", "userId", "createdAt");

CREATE TABLE "SupportFeedbackUpdate" (
  "id" TEXT NOT NULL,
  "feedbackId" TEXT NOT NULL,
  "status" "FeedbackStatus" NOT NULL,
  "message" TEXT,
  "adminId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SupportFeedbackUpdate_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SupportFeedbackUpdate_feedbackId_createdAt_idx" ON "SupportFeedbackUpdate"("feedbackId", "createdAt");
ALTER TABLE "SupportFeedbackUpdate" ADD CONSTRAINT "SupportFeedbackUpdate_feedbackId_fkey"
  FOREIGN KEY ("feedbackId") REFERENCES "SupportFeedback"("id") ON DELETE CASCADE ON UPDATE CASCADE;
