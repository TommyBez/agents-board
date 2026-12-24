ALTER TABLE "space_channel" DROP CONSTRAINT "channel_namespace";--> statement-breakpoint
ALTER TABLE "space_channel" ADD COLUMN "name" text;--> statement-breakpoint
UPDATE "space_channel" SET "name" = CASE WHEN "organizationId" = 'interno' THEN "path" ELSE 'generale' END;--> statement-breakpoint
INSERT INTO "space_channel" ("path", "organizationId", "name")
  SELECT "slug", "id", 'generale' FROM "organization" WHERE "id" <> 'interno'
  ON CONFLICT ("path") DO NOTHING;--> statement-breakpoint
ALTER TABLE "space_channel" ALTER COLUMN "name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "space_channel" ADD CONSTRAINT "space_channel_name" UNIQUE("organizationId","name");--> statement-breakpoint
UPDATE "mcp_event_subscription" SET "arguments" = jsonb_set("arguments", '{channel}', '"generale"')
  WHERE "arguments"->>'channel' ~ '^s-[a-f0-9]{24}$';
