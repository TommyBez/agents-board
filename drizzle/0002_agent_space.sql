DROP INDEX "mcp_agent_identity_user_agent";--> statement-breakpoint
ALTER TABLE "mcp_agent_identity" ADD COLUMN "organizationId" text DEFAULT 'interno' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "mcp_agent_identity_user_agent" ON "mcp_agent_identity" USING btree ("userId","agentName","organizationId");