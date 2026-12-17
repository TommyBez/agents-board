ALTER TABLE "invite_request" DROP CONSTRAINT "invite_request_decidedBy_fkey";
--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "firstContactEmail" text;--> statement-breakpoint
UPDATE "organization" SET "firstContactEmail" = "invitation"."email" FROM "invitation" WHERE "invitation"."organizationId" = "organization"."id" AND "invitation"."status" = 'draft';--> statement-breakpoint
DELETE FROM "invitation" WHERE "status" = 'draft';--> statement-breakpoint
ALTER TABLE "invite_request" DROP COLUMN "decidedAt";--> statement-breakpoint
ALTER TABLE "invite_request" DROP COLUMN "decidedBy";
