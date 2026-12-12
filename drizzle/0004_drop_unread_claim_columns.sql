ALTER TABLE "dev_agent_claim" DROP CONSTRAINT "dev_agent_claim_dispatchId_fkey";
--> statement-breakpoint
DROP INDEX "dev_agent_claim_thread_idx";--> statement-breakpoint
ALTER TABLE "dev_agent_claim" DROP COLUMN "threadId";--> statement-breakpoint
ALTER TABLE "dev_agent_claim" DROP COLUMN "dispatchId";--> statement-breakpoint
ALTER TABLE "dev_agent_claim" DROP COLUMN "leaseSeconds";