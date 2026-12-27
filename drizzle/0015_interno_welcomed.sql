UPDATE "member" SET "welcomedAt" = now() WHERE "organizationId" = 'interno' AND "welcomedAt" IS NULL;
