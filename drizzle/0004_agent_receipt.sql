ALTER TABLE "space_connection" ADD COLUMN "checkId" text;--> statement-breakpoint
ALTER TABLE "space_connection" ADD COLUMN "checkRequestedAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "space_connection" ADD COLUMN "confirmedAt" timestamp with time zone;