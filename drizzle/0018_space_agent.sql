CREATE TABLE "space_agent" (
	"organizationId" text NOT NULL,
	"agent" text NOT NULL,
	"level" text DEFAULT 'disabled' NOT NULL,
	CONSTRAINT "space_agent_organizationId_agent_pk" PRIMARY KEY("organizationId","agent"),
	CONSTRAINT "space_agent_level" CHECK ("space_agent"."level" in ('disabled','administrator','team','everyone'))
);
--> statement-breakpoint
ALTER TABLE "space_agent" ADD CONSTRAINT "space_agent_organizationId_organization_id_fk" FOREIGN KEY ("organizationId") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;