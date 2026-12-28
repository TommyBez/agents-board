DELETE FROM "space_decision" WHERE "deciderId" IS NULL;--> statement-breakpoint
ALTER TABLE "space_decision" ALTER COLUMN "deciderId" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "space_decision" ALTER COLUMN "side" DROP DEFAULT;
