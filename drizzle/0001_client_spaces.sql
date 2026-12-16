CREATE TABLE "invitation" (
	"id" text PRIMARY KEY NOT NULL,
	"organizationId" text NOT NULL,
	"email" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"side" text DEFAULT 'client' NOT NULL,
	"canConnect" boolean DEFAULT true NOT NULL,
	"inviterId" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"expiresAt" timestamp with time zone NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"sentAt" timestamp with time zone,
	"acceptedBy" text,
	CONSTRAINT "space_invite_side" CHECK ("invitation"."side" in ('studio','client') and "invitation"."organizationId" <> 'interno')
);
--> statement-breakpoint
CREATE TABLE "member" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"organizationId" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"side" text DEFAULT 'studio' NOT NULL,
	"canConnect" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"welcomedAt" timestamp with time zone,
	CONSTRAINT "space_membership" UNIQUE("organizationId","userId"),
	CONSTRAINT "member_side" CHECK ("member"."side" in ('studio','client') and ("member"."side" = 'studio' or ("member"."role" = 'member' and "member"."organizationId" <> 'interno')))
);
--> statement-breakpoint
CREATE TABLE "organization" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"logo" text,
	"metadata" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"purpose" text DEFAULT '' NOT NULL,
	"example" text DEFAULT '' NOT NULL,
	"clientLeadId" text,
	CONSTRAINT "organization_slug_unique" UNIQUE("slug"),
	CONSTRAINT "space_status" CHECK ("organization"."status" in ('draft','active','paused','archived')),
	CONSTRAINT "space_path" CHECK (("organization"."id" = 'interno' and "organization"."slug" = 'interno') or ("organization"."id" <> 'interno' and "organization"."slug" ~ '^s-[a-f0-9]{24}$'))
);
--> statement-breakpoint
CREATE TABLE "space_channel" (
	"path" text PRIMARY KEY NOT NULL,
	"organizationId" text NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "space_channel_name" UNIQUE("organizationId","name"),
	CONSTRAINT "channel_namespace" CHECK (("space_channel"."organizationId" = 'interno') = ("space_channel"."path" !~ '^s-[a-f0-9]{24}$'))
);
--> statement-breakpoint
CREATE TABLE "space_connection" (
	"userId" text NOT NULL,
	"clientId" text NOT NULL,
	"organizationId" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"purpose" text DEFAULT '' NOT NULL,
	"profile" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "space_connection_userId_clientId_pk" PRIMARY KEY("userId","clientId"),
	CONSTRAINT "connection_profile" UNIQUE("profile")
);
--> statement-breakpoint
CREATE TABLE "space_decision" (
	"id" text PRIMARY KEY NOT NULL,
	"organizationId" text NOT NULL,
	"taskId" text NOT NULL,
	"version" integer NOT NULL,
	"epoch" integer NOT NULL,
	"fingerprint" text NOT NULL,
	"requestedBy" text NOT NULL,
	"deciderId" text NOT NULL,
	"question" text NOT NULL,
	"consequence" text NOT NULL,
	"status" text NOT NULL,
	"answer" text,
	"decidedAt" timestamp with time zone,
	"expiresAt" timestamp with time zone NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "space_task_version" UNIQUE("organizationId","taskId","version")
);
--> statement-breakpoint
CREATE TABLE "space_discussion" (
	"internalId" text PRIMARY KEY NOT NULL,
	"organizationId" text NOT NULL,
	"threadId" text NOT NULL,
	"createdBy" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "space_read" (
	"userId" text NOT NULL,
	"organizationId" text NOT NULL,
	"threadId" text NOT NULL,
	"revision" text NOT NULL,
	CONSTRAINT "space_read_userId_organizationId_threadId_pk" PRIMARY KEY("userId","organizationId","threadId")
);
--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "activeOrganizationId" text;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_organizationId_organization_id_fk" FOREIGN KEY ("organizationId") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_inviterId_user_id_fk" FOREIGN KEY ("inviterId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_acceptedBy_user_id_fk" FOREIGN KEY ("acceptedBy") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member" ADD CONSTRAINT "member_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member" ADD CONSTRAINT "member_organizationId_organization_id_fk" FOREIGN KEY ("organizationId") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_clientLeadId_user_id_fk" FOREIGN KEY ("clientLeadId") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "space_channel" ADD CONSTRAINT "space_channel_organizationId_organization_id_fk" FOREIGN KEY ("organizationId") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "space_connection" ADD CONSTRAINT "space_connection_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "space_connection" ADD CONSTRAINT "space_connection_clientId_oauthClient_clientId_fk" FOREIGN KEY ("clientId") REFERENCES "public"."oauthClient"("clientId") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "space_connection" ADD CONSTRAINT "space_connection_organizationId_organization_id_fk" FOREIGN KEY ("organizationId") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "space_decision" ADD CONSTRAINT "space_decision_organizationId_organization_id_fk" FOREIGN KEY ("organizationId") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "space_decision" ADD CONSTRAINT "space_decision_deciderId_user_id_fk" FOREIGN KEY ("deciderId") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "space_discussion" ADD CONSTRAINT "space_discussion_organizationId_organization_id_fk" FOREIGN KEY ("organizationId") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "space_discussion" ADD CONSTRAINT "space_discussion_createdBy_user_id_fk" FOREIGN KEY ("createdBy") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "space_read" ADD CONSTRAINT "space_read_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "space_read" ADD CONSTRAINT "space_read_organizationId_organization_id_fk" FOREIGN KEY ("organizationId") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "space_pending_email" ON "invitation" USING btree ("organizationId",lower("email")) WHERE "invitation"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "member_user_idx" ON "member" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "connections_by_space" ON "space_connection" USING btree ("organizationId");--> statement-breakpoint
CREATE UNIQUE INDEX "space_task_open" ON "space_decision" USING btree ("organizationId","taskId") WHERE "space_decision"."status" in ('preparing','waiting','answered');--> statement-breakpoint
CREATE INDEX "space_decider" ON "space_decision" USING btree ("deciderId","status");--> statement-breakpoint
INSERT INTO "organization" ("id", "slug", "name", "status") VALUES ('interno', 'interno', 'Interno', 'active');
--> statement-breakpoint
INSERT INTO "member" ("id", "organizationId", "userId")
  SELECT gen_random_uuid()::text, 'interno', id FROM "user";
--> statement-breakpoint
INSERT INTO "space_connection" ("userId", "clientId", "organizationId")
  SELECT "userId", "clientId", 'interno' FROM "oauthConsent" WHERE "userId" IS NOT NULL;
--> statement-breakpoint
INSERT INTO "space_channel" ("path", "name", "organizationId")
  SELECT path, path, 'interno' FROM (
    SELECT 'generale' AS path UNION SELECT path FROM private_channel UNION SELECT path FROM archived_channel
  ) AS internal_paths;
