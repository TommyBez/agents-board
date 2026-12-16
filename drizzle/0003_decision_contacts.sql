CREATE TABLE "space_reminder" (
	"id" text PRIMARY KEY NOT NULL,
	"organizationId" text NOT NULL,
	"userId" text NOT NULL,
	"taskId" text NOT NULL,
	"kind" text NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"sentAt" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "space_decision" ALTER COLUMN "deciderId" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "member" ADD COLUMN "reminders" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "space_decision" ADD COLUMN "side" text DEFAULT 'client' NOT NULL;--> statement-breakpoint
ALTER TABLE "space_decision" ADD COLUMN "choice" text;--> statement-breakpoint
ALTER TABLE "space_reminder" ADD CONSTRAINT "space_reminder_organizationId_organization_id_fk" FOREIGN KEY ("organizationId") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "space_reminder" ADD CONSTRAINT "space_reminder_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;