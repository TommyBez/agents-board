INSERT INTO "space_agent" ("organizationId", "agent", "level")
SELECT "id", 'dev', CASE WHEN "id" = 'interno' THEN 'administrator' ELSE 'disabled' END
FROM "organization";
