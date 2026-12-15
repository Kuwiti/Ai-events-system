ALTER TABLE club.registrations
  ADD COLUMN registered_at timestamptz NOT NULL DEFAULT now(),
  ALTER COLUMN verified_at DROP NOT NULL;

UPDATE club.registrations SET registered_at=verified_at;
