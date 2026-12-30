CREATE TABLE "FarmProfile" (
  "farmId" TEXT NOT NULL,
  "publishedAt" TIMESTAMP(3),
  "consentAt" TIMESTAMP(3),
  "consentVersion" INTEGER,
  "consentBy" TEXT,
  "blockedAt" TIMESTAMP(3),
  "shareAnimals" BOOLEAN NOT NULL DEFAULT false,
  "shareMilk" BOOLEAN NOT NULL DEFAULT false,
  "shareKpis" BOOLEAN NOT NULL DEFAULT false,
  "shareAchievements" BOOLEAN NOT NULL DEFAULT false,
  "shareRank" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FarmProfile_pkey" PRIMARY KEY ("farmId"),
  CONSTRAINT "FarmProfile_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "FarmFollow" (
  "id" TEXT NOT NULL,
  "followerId" TEXT NOT NULL,
  "farmId" TEXT NOT NULL,
  "blockedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FarmFollow_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FarmFollow_followerId_fkey" FOREIGN KEY ("followerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "FarmFollow_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "FarmFollow_followerId_farmId_key" ON "FarmFollow"("followerId", "farmId");
CREATE INDEX "FarmFollow_farmId_createdAt_idx" ON "FarmFollow"("farmId", "createdAt");
