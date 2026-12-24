ALTER TABLE "invite" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "invite" CASCADE;--> statement-breakpoint
ALTER TABLE "invitation" DROP CONSTRAINT "space_invite_side";--> statement-breakpoint
ALTER TABLE "invitation" ALTER COLUMN "inviterId" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "space_connection" ALTER COLUMN "purpose" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "invitation" ADD COLUMN "requestId" text;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_requestId_invite_request_id_fk" FOREIGN KEY ("requestId") REFERENCES "public"."invite_request"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_side" CHECK ("invitation"."side" in ('team','client') and ("invitation"."side" = 'team' or "invitation"."organizationId" <> 'interno'));--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_first_access" CHECK (("invitation"."inviterId" is null) = ("invitation"."role" = 'owner') and ("invitation"."role" = 'member' or "invitation"."organizationId" = 'interno'));