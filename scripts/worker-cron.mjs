import pg from 'pg';

const {MIGRATION_DATABASE_URL, APP_ORIGIN, CRON_SECRET}=process.env;
if(!MIGRATION_DATABASE_URL || !APP_ORIGIN || !/^[a-f0-9]{64}$/i.test(CRON_SECRET||'')){
  throw new Error('Set the Supabase owner connection, HTTPS APP_ORIGIN, and the 64-character CRON_SECRET used by Vercel.');
}
const origin=new URL(APP_ORIGIN);
if(origin.protocol!=='https:' || origin.username || origin.password) throw new Error('APP_ORIGIN must be an HTTPS origin.');
const connection=new pg.Client({connectionString:MIGRATION_DATABASE_URL});
await connection.connect();

async function saveSecret(name,value) {
  const {rows:[known]}=await connection.query('SELECT id FROM vault.secrets WHERE name=$1',[name]);
  if(known)await connection.query('SELECT vault.update_secret($1,$2)',[known.id,value]);
  else await connection.query('SELECT vault.create_secret($1,$2)',[value,name]);
}

try {
  await connection.query('BEGIN');
  await connection.query('CREATE EXTENSION IF NOT EXISTS pg_cron');
  await connection.query('CREATE EXTENSION IF NOT EXISTS http WITH SCHEMA extensions');
  await saveSecret('ai_club_worker_url',new URL('/api/worker',origin).href);
  await saveSecret('ai_club_worker_secret',CRON_SECRET);
  // Keep the bearer credential out of pg_net's shared request queue.
  await connection.query('SELECT cron.schedule($1,$2,$3)',['ai-club-mail-worker','* * * * *',`DO $queue$
    DECLARE http_status integer;
    BEGIN
      IF EXISTS (SELECT 1 FROM club.jobs WHERE
        (state='queued' AND available_at<=now() AND (lease_until IS NULL OR lease_until<now()))
        OR (transport='brevo' AND state='accepted' AND first_send_at>now()-interval '3 days'
          AND (status_checked_at IS NULL OR status_checked_at<now()-interval '5 minutes')))
      THEN
        PERFORM set_config('http.curlopt_timeout_ms','55000',true);
        SELECT (extensions.http(('GET',
          (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='ai_club_worker_url'),
          ARRAY[extensions.http_header('Authorization','Bearer ' ||
            (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='ai_club_worker_secret'))],
          NULL,NULL)::extensions.http_request)).status INTO http_status;
        IF http_status <> 200 THEN RAISE EXCEPTION 'AI CLUB worker HTTP status %',http_status; END IF;
      END IF;
    END $queue$;`]);
  await connection.query('COMMIT');
  console.log('Supabase worker schedule configured. Check Cron runs and send a test before opening registration.');
} catch(error) {
  await connection.query('ROLLBACK');
  throw error;
} finally {await connection.end();}
