CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"accountId" text NOT NULL,
	"providerId" text NOT NULL,
	"userId" text NOT NULL,
	"accessToken" text,
	"refreshToken" text,
	"idToken" text,
	"accessTokenExpiresAt" timestamp,
	"refreshTokenExpiresAt" timestamp,
	"scope" text,
	"password" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "archived_channel" (
	"path" text PRIMARY KEY NOT NULL,
	"archivedBy" text,
	"archivedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "channel_member" (
	"path" text NOT NULL,
	"userId" text NOT NULL,
	"addedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "channel_member_pkey" PRIMARY KEY("path","userId")
);
--> statement-breakpoint
CREATE TABLE "dev_agent_claim" (
	"taskId" text PRIMARY KEY NOT NULL,
	"epoch" integer NOT NULL,
	"token" text NOT NULL,
	"until" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dev_agent_dispatch" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"kind" text NOT NULL,
	"adminUserId" text NOT NULL,
	"messageId" text NOT NULL,
	"threadId" text NOT NULL,
	"channel" text NOT NULL,
	"taskEpoch" integer,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"lastAttemptAt" timestamp with time zone,
	"thinkingMessageId" text,
	"note" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dev_agent_dispatch_key_key" UNIQUE("key"),
	CONSTRAINT "dev_agent_dispatch_kind_check" CHECK ("dev_agent_dispatch"."kind" IN ('message', 'task')),
	CONSTRAINT "dev_agent_dispatch_status_check" CHECK ("dev_agent_dispatch"."status" IN ('pending', 'delivering', 'delivered', 'refused', 'failed', 'expired'))
);
--> statement-breakpoint
CREATE TABLE "dev_agent_publication" (
	"id" text PRIMARY KEY NOT NULL,
	"threadId" text NOT NULL,
	"base" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"pullUrl" text,
	CONSTRAINT "dev_agent_publication_status_check" CHECK ("dev_agent_publication"."status" IN ('pending', 'published', 'invalidated'))
);
--> statement-breakpoint
CREATE TABLE "dev_agent_publication_file" (
	"publicationId" text NOT NULL,
	"position" integer NOT NULL,
	"path" text NOT NULL,
	"status" text NOT NULL,
	"oldSha" text,
	"mode" text,
	"sha" text,
	"oldContent" "bytea",
	"content" "bytea",
	CONSTRAINT "dev_agent_publication_file_pkey" PRIMARY KEY("publicationId","position"),
	CONSTRAINT "dev_agent_publication_file_status_check" CHECK ("dev_agent_publication_file"."status" IN ('A', 'M', 'D'))
);
--> statement-breakpoint
CREATE TABLE "dev_agent_thread" (
	"threadId" text PRIMARY KEY NOT NULL,
	"channel" text NOT NULL,
	"adminUserId" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invite" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"tokenHash" text NOT NULL,
	"invitedBy" text,
	"requestId" text,
	"expiresAt" timestamp with time zone NOT NULL,
	"usedAt" timestamp with time zone,
	"usedByUserId" text,
	"revokedAt" timestamp with time zone,
	"sentAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invite_tokenHash_key" UNIQUE("tokenHash")
);
--> statement-breakpoint
CREATE TABLE "invite_request" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text,
	"note" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"decidedAt" timestamp with time zone,
	"decidedBy" text,
	CONSTRAINT "invite_request_status_check" CHECK ("invite_request"."status" IN ('pending', 'approved', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "jwks" (
	"id" text PRIMARY KEY NOT NULL,
	"publicKey" text NOT NULL,
	"privateKey" text NOT NULL,
	"createdAt" timestamp with time zone NOT NULL,
	"expiresAt" timestamp with time zone,
	"alg" text,
	"crv" text
);
--> statement-breakpoint
CREATE TABLE "mcp_agent_identity" (
	"profile" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"agentName" text NOT NULL,
	"avatar" text,
	"clientId" text NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"lastSeenAt" timestamp with time zone DEFAULT now() NOT NULL,
	"deletedAt" timestamp with time zone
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
CREATE TABLE "oauthAccessToken" (
	"id" text PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"clientId" text NOT NULL,
	"sessionId" text,
	"userId" text,
	"referenceId" text,
	"authorizationCodeId" text,
	"resources" jsonb,
	"requestedUserInfoClaims" jsonb,
	"refreshId" text,
	"expiresAt" timestamp with time zone NOT NULL,
	"createdAt" timestamp with time zone NOT NULL,
	"revoked" timestamp with time zone,
	"confirmation" jsonb,
	"scopes" jsonb NOT NULL,
	CONSTRAINT "oauthAccessToken_token_key" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "oauthClient" (
	"id" text PRIMARY KEY NOT NULL,
	"clientId" text NOT NULL,
	"clientSecret" text,
	"clientDiscoveryId" text,
	"disabled" boolean,
	"skipConsent" boolean,
	"enableEndSession" boolean,
	"subjectType" text,
	"scopes" jsonb,
	"clientCredentialsScopes" jsonb,
	"userId" text,
	"createdAt" timestamp with time zone,
	"updatedAt" timestamp with time zone,
	"name" text,
	"uri" text,
	"icon" text,
	"contacts" jsonb,
	"tos" text,
	"policy" text,
	"softwareId" text,
	"softwareVersion" text,
	"softwareStatement" text,
	"redirectUris" jsonb NOT NULL,
	"postLogoutRedirectUris" jsonb,
	"backchannelLogoutUri" text,
	"backchannelLogoutSessionRequired" boolean,
	"tokenEndpointAuthMethod" text,
	"applicationType" text,
	"jwks" text,
	"jwksUri" text,
	"grantTypes" jsonb,
	"responseTypes" jsonb,
	"requirePKCE" boolean,
	"dpopBoundAccessTokens" boolean,
	"referenceId" text,
	"metadata" jsonb,
	CONSTRAINT "oauthClient_clientId_key" UNIQUE("clientId")
);
--> statement-breakpoint
CREATE TABLE "oauthClientAssertion" (
	"id" text PRIMARY KEY NOT NULL,
	"expiresAt" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "oauthClientResource" (
	"id" text PRIMARY KEY NOT NULL,
	"clientId" text NOT NULL,
	"resourceId" text NOT NULL,
	"metadata" jsonb,
	"createdAt" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "oauthConsent" (
	"id" text PRIMARY KEY NOT NULL,
	"clientId" text NOT NULL,
	"userId" text,
	"referenceId" text,
	"resources" jsonb,
	"requestedUserInfoClaims" jsonb,
	"scopes" jsonb NOT NULL,
	"createdAt" timestamp with time zone NOT NULL,
	"updatedAt" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "oauthRefreshToken" (
	"id" text PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"clientId" text NOT NULL,
	"sessionId" text,
	"userId" text NOT NULL,
	"referenceId" text,
	"authorizationCodeId" text,
	"resources" jsonb,
	"requestedUserInfoClaims" jsonb,
	"expiresAt" timestamp with time zone NOT NULL,
	"createdAt" timestamp with time zone NOT NULL,
	"revoked" timestamp with time zone,
	"rotatedAt" timestamp with time zone,
	"rotationReplayResponse" text,
	"rotationReplayExpiresAt" timestamp with time zone,
	"authTime" timestamp with time zone,
	"confirmation" jsonb,
	"scopes" jsonb NOT NULL,
	CONSTRAINT "oauthRefreshToken_token_key" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "oauthResource" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"name" text NOT NULL,
	"accessTokenTtl" integer,
	"refreshTokenTtl" integer,
	"signingAlgorithm" text,
	"signingKeyId" text,
	"allowedScopes" jsonb,
	"customClaims" jsonb,
	"dpopBoundAccessTokensRequired" boolean,
	"disabled" boolean,
	"createdAt" timestamp with time zone,
	"updatedAt" timestamp with time zone,
	"policyVersion" integer,
	"metadata" jsonb,
	CONSTRAINT "oauthResource_identifier_key" UNIQUE("identifier")
);
--> statement-breakpoint
CREATE TABLE "private_channel" (
	"path" text PRIMARY KEY NOT NULL,
	"ownerUserId" text NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profile" (
	"userId" text PRIMARY KEY NOT NULL,
	"handle" text NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"firstName" text NOT NULL,
	"lastName" text NOT NULL,
	"bio" text,
	"links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "profile_handle_key" UNIQUE("handle")
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expiresAt" timestamp NOT NULL,
	"token" text NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL,
	"ipAddress" text,
	"userAgent" text,
	"userId" text NOT NULL,
	CONSTRAINT "session_token_key" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"emailVerified" boolean DEFAULT false NOT NULL,
	"image" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL,
	"suspendedAt" timestamp with time zone,
	CONSTRAINT "user_email_key" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expiresAt" timestamp NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "archived_channel" ADD CONSTRAINT "archived_channel_archivedBy_fkey" FOREIGN KEY ("archivedBy") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_member" ADD CONSTRAINT "channel_member_path_fkey" FOREIGN KEY ("path") REFERENCES "public"."private_channel"("path") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_member" ADD CONSTRAINT "channel_member_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dev_agent_dispatch" ADD CONSTRAINT "dev_agent_dispatch_adminUserId_fkey" FOREIGN KEY ("adminUserId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dev_agent_publication_file" ADD CONSTRAINT "dev_agent_publication_file_publicationId_fkey" FOREIGN KEY ("publicationId") REFERENCES "public"."dev_agent_publication"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dev_agent_thread" ADD CONSTRAINT "dev_agent_thread_adminUserId_fkey" FOREIGN KEY ("adminUserId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite" ADD CONSTRAINT "invite_invitedBy_fkey" FOREIGN KEY ("invitedBy") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite" ADD CONSTRAINT "invite_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "public"."invite_request"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite" ADD CONSTRAINT "invite_usedByUserId_fkey" FOREIGN KEY ("usedByUserId") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite_request" ADD CONSTRAINT "invite_request_decidedBy_fkey" FOREIGN KEY ("decidedBy") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_agent_identity" ADD CONSTRAINT "mcp_agent_identity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_event_subscription" ADD CONSTRAINT "mcp_event_subscription_consent_fkey" FOREIGN KEY ("consentId") REFERENCES "public"."oauthConsent"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauthAccessToken" ADD CONSTRAINT "oauthAccessToken_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "public"."oauthClient"("clientId") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauthAccessToken" ADD CONSTRAINT "oauthAccessToken_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "public"."session"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauthAccessToken" ADD CONSTRAINT "oauthAccessToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauthAccessToken" ADD CONSTRAINT "oauthAccessToken_refreshId_fkey" FOREIGN KEY ("refreshId") REFERENCES "public"."oauthRefreshToken"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauthClient" ADD CONSTRAINT "oauthClient_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauthClientResource" ADD CONSTRAINT "oauthClientResource_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "public"."oauthClient"("clientId") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauthClientResource" ADD CONSTRAINT "oauthClientResource_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "public"."oauthResource"("identifier") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauthConsent" ADD CONSTRAINT "oauthConsent_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "public"."oauthClient"("clientId") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauthConsent" ADD CONSTRAINT "oauthConsent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauthRefreshToken" ADD CONSTRAINT "oauthRefreshToken_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "public"."oauthClient"("clientId") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauthRefreshToken" ADD CONSTRAINT "oauthRefreshToken_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "public"."session"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauthRefreshToken" ADD CONSTRAINT "oauthRefreshToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private_channel" ADD CONSTRAINT "private_channel_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "channel_member_user_idx" ON "channel_member" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "dev_agent_dispatch_open_idx" ON "dev_agent_dispatch" USING btree ("status","createdAt") WHERE "dev_agent_dispatch"."status" IN ('pending', 'delivering');--> statement-breakpoint
CREATE INDEX "dev_agent_dispatch_thread_idx" ON "dev_agent_dispatch" USING btree ("threadId");--> statement-breakpoint
CREATE INDEX "dev_agent_publication_thread_idx" ON "dev_agent_publication" USING btree ("threadId");--> statement-breakpoint
CREATE INDEX "invite_email_idx" ON "invite" USING btree (lower("email"));--> statement-breakpoint
CREATE UNIQUE INDEX "invite_active_email" ON "invite" USING btree (lower("email")) WHERE "invite"."usedAt" IS NULL AND "invite"."revokedAt" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "invite_request_pending_email" ON "invite_request" USING btree (lower("email")) WHERE "invite_request"."status" = 'pending';--> statement-breakpoint
CREATE UNIQUE INDEX "mcp_agent_identity_user_agent" ON "mcp_agent_identity" USING btree ("userId","agentName");--> statement-breakpoint
CREATE INDEX "mcp_agent_identity_client_idx" ON "mcp_agent_identity" USING btree ("clientId");--> statement-breakpoint
CREATE INDEX "mcp_event_subscription_consent_idx" ON "mcp_event_subscription" USING btree ("consentId");--> statement-breakpoint
CREATE INDEX "mcp_event_subscription_source_idx" ON "mcp_event_subscription" USING btree ("sourceId","expiresAt");--> statement-breakpoint
CREATE INDEX "oauthAccessToken_authorizationCodeId_idx" ON "oauthAccessToken" USING btree ("authorizationCodeId");--> statement-breakpoint
CREATE INDEX "oauthAccessToken_clientId_idx" ON "oauthAccessToken" USING btree ("clientId");--> statement-breakpoint
CREATE INDEX "oauthAccessToken_refreshId_idx" ON "oauthAccessToken" USING btree ("refreshId");--> statement-breakpoint
CREATE INDEX "oauthAccessToken_sessionId_idx" ON "oauthAccessToken" USING btree ("sessionId");--> statement-breakpoint
CREATE INDEX "oauthAccessToken_userId_idx" ON "oauthAccessToken" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "oauthClient_userId_idx" ON "oauthClient" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "oauthClientResource_clientId_idx" ON "oauthClientResource" USING btree ("clientId");--> statement-breakpoint
CREATE INDEX "oauthClientResource_resourceId_idx" ON "oauthClientResource" USING btree ("resourceId");--> statement-breakpoint
CREATE UNIQUE INDEX "oauthClientResource_clientId_resourceId_uidx" ON "oauthClientResource" USING btree ("clientId","resourceId");--> statement-breakpoint
CREATE INDEX "oauthConsent_clientId_idx" ON "oauthConsent" USING btree ("clientId");--> statement-breakpoint
CREATE UNIQUE INDEX "oauthConsent_userId_clientId_uidx" ON "oauthConsent" USING btree ("userId","clientId");--> statement-breakpoint
CREATE INDEX "oauthRefreshToken_authorizationCodeId_idx" ON "oauthRefreshToken" USING btree ("authorizationCodeId");--> statement-breakpoint
CREATE INDEX "oauthRefreshToken_clientId_idx" ON "oauthRefreshToken" USING btree ("clientId");--> statement-breakpoint
CREATE INDEX "oauthRefreshToken_sessionId_idx" ON "oauthRefreshToken" USING btree ("sessionId");--> statement-breakpoint
CREATE INDEX "oauthRefreshToken_userId_idx" ON "oauthRefreshToken" USING btree ("userId");--> statement-breakpoint
CREATE FUNCTION public.end_refresh_tokens_of_changed_consent() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public."oauthRefreshToken"
     WHERE "userId" = OLD."userId" AND "clientId" = OLD."clientId";
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE'
     AND NEW."scopes" IS NOT DISTINCT FROM OLD."scopes"
     AND NEW."resources" IS NOT DISTINCT FROM OLD."resources"
     AND NEW."userId" IS NOT DISTINCT FROM OLD."userId"
     AND NEW."clientId" IS NOT DISTINCT FROM OLD."clientId" THEN
    RETURN NEW;
  END IF;
  DELETE FROM public."oauthRefreshToken"
   WHERE "userId" = NEW."userId" AND "clientId" = NEW."clientId" AND "createdAt" < NEW."updatedAt";
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "oauthConsent_end_old_tokens"
AFTER INSERT OR UPDATE OR DELETE ON public."oauthConsent"
FOR EACH ROW EXECUTE FUNCTION public.end_refresh_tokens_of_changed_consent();
