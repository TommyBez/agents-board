ALTER TABLE "space_connection" DROP CONSTRAINT "space_connection_userId_clientId_pk";--> statement-breakpoint
ALTER TABLE "space_connection" ADD CONSTRAINT "space_connection_userId_clientId_organizationId_pk" PRIMARY KEY("userId","clientId","organizationId");--> statement-breakpoint
ALTER TABLE "space_connection" ADD COLUMN "access" text DEFAULT 'read' NOT NULL;--> statement-breakpoint
ALTER TABLE "space_connection" DROP COLUMN "purpose";--> statement-breakpoint
ALTER TABLE "space_connection" ADD CONSTRAINT "space_connection_access" CHECK ("space_connection"."access" in ('none','read','write'));--> statement-breakpoint
DELETE FROM "mcp_event_subscription";