DO $$
DECLARE entry record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='club_runtime') THEN
    CREATE ROLE club_runtime NOLOGIN;
  END IF;
  GRANT USAGE ON SCHEMA club TO club_runtime;
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA club TO club_runtime;
  FOR entry IN SELECT tablename FROM pg_tables WHERE schemaname='club' AND tablename NOT IN ('migrations','local_mail','local_objects') LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON club.%I TO club_runtime', entry.tablename);
    EXECUTE format('CREATE POLICY server_runtime ON club.%I FOR ALL TO club_runtime USING (true) WITH CHECK (true)', entry.tablename);
  END LOOP;
END $$;
