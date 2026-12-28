-- Rakhal IDs (T-20261228-galib-03): a short permanent code per farm (F-7K4M2) and animal (A-7K4M2X).
-- Random, so it reveals neither the number of farms nor the size of a herd. No 0/O, 1/I and no vowels (look-alikes, words).
-- A column default, so every way of creating a row gets one, also from an API version that does not know the column yet.
CREATE FUNCTION rakhal_public_id(kind text) RETURNS text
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
    ELSE
      SELECT EXISTS (SELECT 1 FROM "Cattle" WHERE "publicId" = code) INTO taken;
    END IF;
    IF NOT taken THEN
      RETURN code;
    END IF;
  END LOOP;
END $$;

ALTER TABLE "Farm" ADD COLUMN "publicId" TEXT;
ALTER TABLE "Cattle" ADD COLUMN "publicId" TEXT;
CREATE UNIQUE INDEX "Farm_publicId_key" ON "Farm"("publicId");
CREATE UNIQUE INDEX "Cattle_publicId_key" ON "Cattle"("publicId");

-- One statement per row: the function has to see the codes given to the rows before it.
DO $$
DECLARE
  row_id text;
BEGIN
  FOR row_id IN SELECT "id" FROM "Farm" LOOP
    UPDATE "Farm" SET "publicId" = rakhal_public_id('F') WHERE "id" = row_id;
  END LOOP;
  FOR row_id IN SELECT "id" FROM "Cattle" LOOP
    UPDATE "Cattle" SET "publicId" = rakhal_public_id('A') WHERE "id" = row_id;
  END LOOP;
END $$;

ALTER TABLE "Farm" ALTER COLUMN "publicId" SET NOT NULL, ALTER COLUMN "publicId" SET DEFAULT rakhal_public_id('F'::text);
ALTER TABLE "Cattle" ALTER COLUMN "publicId" SET NOT NULL, ALTER COLUMN "publicId" SET DEFAULT rakhal_public_id('A'::text);
