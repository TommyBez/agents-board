CREATE TABLE "mcp_event_source" (
	"key" text PRIMARY KEY NOT NULL,
	"ownerId" text NOT NULL,
	"intentId" text NOT NULL,
	"connectorId" text,
	"subscriptionId" text,
	"status" text NOT NULL,
	"expiresAt" timestamp with time zone,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mcp_event_subscription" (
	"id" text PRIMARY KEY NOT NULL,
	"sourceId" text NOT NULL,
	"consentId" text NOT NULL,
	"principal" text NOT NULL,
	"name" text NOT NULL,
	"arguments" jsonb NOT NULL,
	"operationId" text NOT NULL,
	"reservedUntil" timestamp with time zone,
	"generation" text,
	"endpoint" text,
	"activatedAt" timestamp with time zone,
	"expiresAt" timestamp with time zone,
	"lastDeliveryAt" timestamp with time zone,
	"failedSince" timestamp with time zone,
	"lastError" text,
	"suspended" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mcp_event_subscription" ADD CONSTRAINT "mcp_event_subscription_consent_fkey" FOREIGN KEY ("consentId") REFERENCES "public"."oauthConsent"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mcp_event_subscription_consent_idx" ON "mcp_event_subscription" USING btree ("consentId");--> statement-breakpoint
CREATE INDEX "mcp_event_subscription_source_idx" ON "mcp_event_subscription" USING btree ("sourceId","expiresAt");