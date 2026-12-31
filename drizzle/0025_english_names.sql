ALTER TABLE "invitation" DROP CONSTRAINT "invitation_side";--> statement-breakpoint
ALTER TABLE "invitation" DROP CONSTRAINT "invitation_first_access";--> statement-breakpoint
ALTER TABLE "member" DROP CONSTRAINT "member_side";--> statement-breakpoint
ALTER TABLE "organization" DROP CONSTRAINT "space_path";--> statement-breakpoint
INSERT INTO "organization" ("id", "name", "slug", "logo", "metadata", "createdAt", "status", "purpose", "clientLeadId")
  SELECT 'internal', 'Internal', 'internal', "logo", "metadata", "createdAt", "status", 'Day-to-day team work', "clientLeadId" FROM "organization" WHERE "id" = 'interno';--> statement-breakpoint
UPDATE "invitation" SET "organizationId" = 'internal' WHERE "organizationId" = 'interno';--> statement-breakpoint
UPDATE "member" SET "organizationId" = 'internal' WHERE "organizationId" = 'interno';--> statement-breakpoint
UPDATE "space_agent" SET "organizationId" = 'internal' WHERE "organizationId" = 'interno';--> statement-breakpoint
UPDATE "space_channel" SET "organizationId" = 'internal' WHERE "organizationId" = 'interno';--> statement-breakpoint
UPDATE "space_connection" SET "organizationId" = 'internal' WHERE "organizationId" = 'interno';--> statement-breakpoint
UPDATE "space_decision" SET "organizationId" = 'internal' WHERE "organizationId" = 'interno';--> statement-breakpoint
UPDATE "space_reminder" SET "organizationId" = 'internal' WHERE "organizationId" = 'interno';--> statement-breakpoint
UPDATE "mcp_agent_identity" SET "organizationId" = 'internal' WHERE "organizationId" = 'interno';--> statement-breakpoint
UPDATE "session" SET "activeOrganizationId" = 'internal' WHERE "activeOrganizationId" = 'interno';--> statement-breakpoint
DELETE FROM "organization" WHERE "id" = 'interno';--> statement-breakpoint
UPDATE "space_channel" SET "path" = 'general' WHERE "path" = 'generale';--> statement-breakpoint
UPDATE "space_channel" SET "name" = 'general' WHERE "name" = 'generale';--> statement-breakpoint
UPDATE "dev_agent_dispatch" SET "channel" = 'general' WHERE "channel" = 'generale';--> statement-breakpoint
UPDATE "mcp_event_subscription" SET "arguments" = jsonb_set("arguments", '{channel}', '"general"') WHERE "arguments"->>'channel' = 'generale';--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_side" CHECK ("invitation"."side" in ('team','client') and ("invitation"."side" = 'team' or "invitation"."organizationId" <> 'internal'));--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_first_access" CHECK (("invitation"."inviterId" is null) = ("invitation"."role" = 'owner') and ("invitation"."role" = 'member' or "invitation"."organizationId" = 'internal'));--> statement-breakpoint
ALTER TABLE "member" ADD CONSTRAINT "member_side" CHECK ("member"."side" in ('team','client') and ("member"."side" = 'team' or ("member"."role" = 'member' and "member"."organizationId" <> 'internal')));--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "space_path" CHECK (("organization"."id" = 'internal' and "organization"."slug" = 'internal') or ("organization"."id" <> 'internal' and "organization"."slug" ~ '^s-[a-f0-9]{24}$'));
