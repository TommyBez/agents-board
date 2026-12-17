ALTER TABLE "space_channel" DROP CONSTRAINT "space_channel_name";--> statement-breakpoint
ALTER TABLE "invitation" DROP CONSTRAINT "space_invite_side";--> statement-breakpoint
ALTER TABLE "member" DROP CONSTRAINT "member_side";--> statement-breakpoint
ALTER TABLE "space_discussion" DROP CONSTRAINT "space_discussion_createdBy_user_id_fk";
--> statement-breakpoint
ALTER TABLE "mcp_agent_identity" ALTER COLUMN "organizationId" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "member" ALTER COLUMN "side" SET DEFAULT 'team';--> statement-breakpoint
ALTER TABLE "space_channel" DROP COLUMN "name";--> statement-breakpoint
ALTER TABLE "space_discussion" DROP COLUMN "createdBy";--> statement-breakpoint
ALTER TABLE "space_reminder" DROP COLUMN "kind";--> statement-breakpoint
UPDATE "member" SET "side" = 'team' WHERE "side" = 'studio';--> statement-breakpoint
UPDATE "invitation" SET "side" = 'team' WHERE "side" = 'studio';--> statement-breakpoint
UPDATE "space_decision" SET "side" = 'team' WHERE "side" = 'studio';--> statement-breakpoint
DELETE FROM "mcp_event_subscription" WHERE NOT ("principal"::jsonb ? 'organizationId');--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "space_invite_side" CHECK ("invitation"."side" in ('team','client') and "invitation"."organizationId" <> 'interno');--> statement-breakpoint
ALTER TABLE "member" ADD CONSTRAINT "member_side" CHECK ("member"."side" in ('team','client') and ("member"."side" = 'team' or ("member"."role" = 'member' and "member"."organizationId" <> 'interno')));