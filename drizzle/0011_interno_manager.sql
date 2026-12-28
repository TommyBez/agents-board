UPDATE "member" SET "role" = 'owner'
WHERE "organizationId" = 'interno' AND "userId" = (
  SELECT "usedByUserId" FROM "invite"
  WHERE "invitedBy" IS NULL AND "usedByUserId" IS NOT NULL
  ORDER BY "usedAt" DESC LIMIT 1
);--> statement-breakpoint
UPDATE "organization" SET "purpose" = 'Il lavoro quotidiano del team' WHERE "id" = 'interno';
