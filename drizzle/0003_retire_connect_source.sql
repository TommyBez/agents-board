-- 0002 shipped in a preview. Remove only the unused Connect registry.
-- Never orphan an earlier deployment's subscription or discard its binding.
DO $$
BEGIN
  LOCK TABLE "mcp_event_source" IN ACCESS EXCLUSIVE MODE;
  IF EXISTS (SELECT 1 FROM "mcp_event_source") THEN
    RAISE EXCEPTION 'Existing MCP source bindings require review before retiring Connect';
  END IF;
  DROP TABLE "mcp_event_source";
END $$;
