ALTER TABLE club.jobs ADD COLUMN retry_of uuid REFERENCES club.jobs;
CREATE UNIQUE INDEX one_provider_retry_per_job ON club.jobs(retry_of) WHERE retry_of IS NOT NULL;
