-- Fieldflow server-side API access.
-- Edge Functions authenticate users and enforce Fieldflow roles before using service_role.
-- Keep service_role credentials server-side only; never expose them to the browser.
GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- Ensure future Fieldflow tables/sequences created by the migration owner are available
-- to the server-side Edge Functions as well.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO service_role;
