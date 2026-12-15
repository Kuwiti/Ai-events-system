ALTER TABLE club.jobs ADD COLUMN transport text NOT NULL DEFAULT 'resend'
  CHECK (transport IN ('resend','brevo'));
ALTER TABLE club.jobs ADD COLUMN status_checked_at timestamptz;
CREATE INDEX mail_status_pending ON club.jobs (status_checked_at)
  WHERE transport='brevo' AND state='accepted';
