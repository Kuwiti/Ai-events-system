CREATE SCHEMA IF NOT EXISTS club;
REVOKE ALL ON SCHEMA club FROM PUBLIC;

CREATE TABLE club.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug text UNIQUE NOT NULL,
  title_ar text NOT NULL DEFAULT '', title_en text NOT NULL DEFAULT '',
  speaker_ar text NOT NULL DEFAULT '', speaker_en text NOT NULL DEFAULT '',
  description_ar text NOT NULL DEFAULT '', description_en text NOT NULL DEFAULT '',
  campus text NOT NULL DEFAULT '', room text NOT NULL DEFAULT '',
  event_day date NOT NULL, planned_open_day date, starts_at timestamptz, ends_at timestamptz,
  opens_at timestamptz, closes_at timestamptz,
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','scheduled','open','closed','completed')),
  domains text[] NOT NULL DEFAULT '{}', id_pattern text NOT NULL DEFAULT '[0-9]{1,24}',
  capacity integer CHECK (capacity > 0),
  policy text NOT NULL DEFAULT 'entry' CHECK (policy IN ('entry','exit','both')),
  entry_open boolean NOT NULL DEFAULT false, exit_open boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), revision integer NOT NULL DEFAULT 0,
  CHECK (ends_at > starts_at), CHECK (closes_at > opens_at)
);

CREATE TABLE club.staff (
  id uuid PRIMARY KEY, email text UNIQUE NOT NULL, role text NOT NULL CHECK (role IN ('admin','organizer')),
  active boolean NOT NULL DEFAULT true, local_password text
);
CREATE TABLE club.sessions (
  token_hash text PRIMARY KEY, staff_id uuid NOT NULL REFERENCES club.staff,
  expires_at timestamptz NOT NULL
);
CREATE TABLE club.assignments (
  event_id uuid REFERENCES club.events, staff_id uuid REFERENCES club.staff,
  PRIMARY KEY (event_id,staff_id)
);
CREATE TABLE club.registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid NOT NULL REFERENCES club.events,
  name text NOT NULL, student_id text NOT NULL, email text NOT NULL,
  lang text NOT NULL CHECK (lang IN ('ar','en')),
  verified_at timestamptz NOT NULL DEFAULT now(), cancelled_at timestamptz,
  qr_hash text UNIQUE NOT NULL, qr_cipher text NOT NULL, UNIQUE (id,event_id)
);
CREATE UNIQUE INDEX one_email_per_event ON club.registrations(event_id,email) WHERE cancelled_at IS NULL;
CREATE UNIQUE INDEX one_id_per_event ON club.registrations(event_id,student_id) WHERE cancelled_at IS NULL;
CREATE TABLE club.challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid NOT NULL REFERENCES club.events,
  purpose text NOT NULL CHECK (purpose IN ('register','recover','change')),
  email text NOT NULL, lang text NOT NULL CHECK (lang IN ('ar','en')), name text, student_id text,
  registration_id uuid REFERENCES club.registrations, expected_email text,
  code_hash text NOT NULL, expires_at timestamptz NOT NULL, used_at timestamptz,
  attempts integer NOT NULL DEFAULT 0
);
CREATE INDEX challenge_mail ON club.challenges(event_id,email,purpose,expires_at);
CREATE TABLE club.ticket_grants (
  token_hash text PRIMARY KEY, registration_id uuid NOT NULL REFERENCES club.registrations,
  expires_at timestamptz NOT NULL
);
CREATE TABLE club.rate_limits (
  key text NOT NULL, window_id bigint NOT NULL, count integer NOT NULL DEFAULT 1,
  PRIMARY KEY (key,window_id)
);
CREATE TABLE club.conflicts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid NOT NULL REFERENCES club.events,
  existing_id uuid NOT NULL REFERENCES club.registrations, name text NOT NULL,
  student_id text NOT NULL, email text NOT NULL, lang text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz, resolution text
);
CREATE TABLE club.attendance (
  event_id uuid NOT NULL REFERENCES club.events, registration_id uuid NOT NULL,
  checkpoint text NOT NULL CHECK (checkpoint IN ('entry','exit')),
  organizer_id uuid NOT NULL REFERENCES club.staff, confirmed_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  PRIMARY KEY (registration_id,checkpoint), FOREIGN KEY (registration_id,event_id) REFERENCES club.registrations(id,event_id)
);
CREATE TABLE club.audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, event_id uuid REFERENCES club.events,
  actor_id uuid REFERENCES club.staff, action text NOT NULL, detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE club.templates (
  event_id uuid PRIMARY KEY REFERENCES club.events, object_key text NOT NULL,
  width integer NOT NULL, height integer NOT NULL, layout jsonb NOT NULL
);
CREATE TABLE club.batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid NOT NULL REFERENCES club.events,
  actor_id uuid NOT NULL REFERENCES club.staff, recipient_count integer NOT NULL CHECK (recipient_count > 0),
  review_key text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(event_id,review_key)
);
CREATE TABLE club.certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid NOT NULL REFERENCES club.events,
  registration_id uuid NOT NULL UNIQUE, batch_id uuid NOT NULL REFERENCES club.batches,
  revision integer NOT NULL DEFAULT 1, pdf_key text, issued_at timestamptz,
  FOREIGN KEY (registration_id,event_id) REFERENCES club.registrations(id,event_id)
);
CREATE TABLE club.imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid NOT NULL REFERENCES club.events,
  name text NOT NULL, student_id text NOT NULL, email text NOT NULL, lang text NOT NULL DEFAULT 'ar',
  added_at timestamptz NOT NULL DEFAULT now(), invited_at timestamptz,
  UNIQUE(event_id,student_id), UNIQUE(event_id,email)
);
CREATE TABLE club.jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid REFERENCES club.events,
  certificate_id uuid REFERENCES club.certificates, kind text NOT NULL,
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','accepted','delivered','bounced','failed')),
  payload text NOT NULL, attempts integer NOT NULL DEFAULT 0, error text,
  available_at timestamptz NOT NULL DEFAULT now(), lease_until timestamptz,
  first_send_at timestamptz, provider_id text UNIQUE, provider_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX queued_mail ON club.jobs(available_at) WHERE state='queued';
CREATE TABLE club.provider_events (
  id text PRIMARY KEY, provider_id text NOT NULL, kind text NOT NULL, occurred_at timestamptz NOT NULL
);
CREATE INDEX provider_lookup ON club.provider_events(provider_id,occurred_at);
CREATE TABLE club.local_mail (
  job_id uuid PRIMARY KEY REFERENCES club.jobs, message text NOT NULL
);
CREATE TABLE club.local_objects (key text PRIMARY KEY, bytes bytea NOT NULL);

DO $$
DECLARE entry record;
BEGIN
  FOR entry IN SELECT tablename FROM pg_tables WHERE schemaname='club' LOOP
    EXECUTE format('ALTER TABLE club.%I ENABLE ROW LEVEL SECURITY', entry.tablename);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    REVOKE ALL ON SCHEMA club FROM anon, authenticated;
  END IF;
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
      VALUES ('club-private','club-private',false,12582912,ARRAY['image/jpeg','application/pdf'])
      ON CONFLICT (id) DO UPDATE SET public=false, file_size_limit=EXCLUDED.file_size_limit,
        allowed_mime_types=EXCLUDED.allowed_mime_types;
    EXECUTE $policy$CREATE POLICY club_private_no_client_access ON storage.objects AS RESTRICTIVE FOR ALL TO anon, authenticated USING (bucket_id <> 'club-private') WITH CHECK (bucket_id <> 'club-private')$policy$;
  END IF;
END $$;

INSERT INTO club.events(slug,event_day,planned_open_day)
VALUES ('sample-event',CURRENT_DATE+14,CURRENT_DATE+7);
