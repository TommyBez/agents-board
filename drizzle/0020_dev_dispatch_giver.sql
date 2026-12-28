ALTER TABLE "dev_agent_thread" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "dev_agent_thread" CASCADE;--> statement-breakpoint
ALTER TABLE "dev_agent_dispatch" RENAME COLUMN "adminUserId" TO "userId";--> statement-breakpoint
ALTER TABLE "dev_agent_dispatch" DROP CONSTRAINT "dev_agent_dispatch_adminUserId_fkey";
--> statement-breakpoint
ALTER TABLE "dev_agent_dispatch" ADD CONSTRAINT "dev_agent_dispatch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;