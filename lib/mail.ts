import QRCode from 'qrcode';
import { Webhook } from 'svix';
import { z } from 'zod';
import { db, decrypt, encrypt, ensure, equal, hash, Issue, local, tx, type DB } from './server';
import { load, store } from './storage';
import type { Personalization, Template } from './pdf';
import { brevoEvents, brevoMessageId, brevoOutcome, brevoSend } from './brevo';

export type Mail={to:string;subject:string;text:string;qr?:string;registrationId?:string;challengeId?:string; pdf?:{template:Template;person:Personalization;revision?:number};};
type Job={id:string;event_id:string|null;certificate_id:string|null;kind:string;state:string;payload:string;attempts:number;first_send_at:Date|null;provider_id:string|null;retry_of:string|null;transport:'brevo'|'resend'};
export async function enqueue(conn:DB,event:string|null,kind:string,mail:Mail,certificate?:string) {
  const transport=process.env.MAIL_PROVIDER==='brevo'?'brevo':'resend';
  const {rows}=await conn.query('INSERT INTO club.jobs(event_id,kind,payload,certificate_id,transport) VALUES($1,$2,$3,$4,$5) RETURNING id',[event,kind,encrypt(mail),certificate||null,transport]);
  return rows[0].id as string;
}
function canTry(job:Job) { return !job.first_send_at || Date.now()-new Date(job.first_send_at).getTime()<(job.transport==='brevo'?27*60000:23*3600000); }

async function claim(id?:string):Promise<Job|undefined> {
  const {rows}=await db().query(`WITH next AS (SELECT id FROM club.jobs WHERE state='queued' AND available_at<=now()
    AND (lease_until IS NULL OR lease_until<now()) AND ($1::uuid IS NULL OR id=$1)
    ORDER BY (kind='code') DESC,(kind='ticket') DESC,available_at,created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
    UPDATE club.jobs j SET lease_until=now()+interval '3 minutes', attempts=attempts+1, first_send_at=coalesce(first_send_at,now()) FROM next WHERE j.id=next.id RETURNING j.*`,[id||null]);
  return rows[0];
}

async function verifyMail(conn:DB,job:Job,mail:Mail) {
  if(mail.challengeId) {
    const {rowCount}=await conn.query('SELECT 1 FROM club.challenges WHERE id=$1 AND expires_at>now() AND used_at IS NULL',[mail.challengeId]);
    ensure(rowCount,'expired_message');
  }
  if(mail.qr && mail.registrationId) {
    const {rowCount}=await conn.query(`SELECT 1 FROM club.registrations WHERE id=$1 AND email=$2 AND qr_hash=$3 AND cancelled_at IS NULL`,[mail.registrationId,mail.to,hash(mail.qr)]);
    ensure(rowCount,'outdated_ticket');
  }
  if(job.certificate_id) {
    const {eligibleSQL}=await import('./desk');
    const {eventBy}=await import('./events');
    const event=await eventBy(conn,job.event_id!,true,true);
    ensure(event && event.state==='completed','event_in_progress');
    const {rowCount}=await conn.query(`SELECT 1 FROM club.certificates c JOIN club.registrations r ON r.id=c.registration_id
      WHERE c.id=$1 AND c.revision=$2 AND r.cancelled_at IS NULL AND r.email=$3 AND r.name=$4 AND ${eligibleSQL(event.policy)}`,[job.certificate_id,mail.pdf?.revision,mail.to,mail.pdf?.person.name]);
    ensure(rowCount,'recipient_changed');
  }
  if(job.retry_of) {
    const {rowCount}=await conn.query(`SELECT 1 FROM club.jobs WHERE id=$1 AND state='failed' AND error='email.failed' FOR SHARE`,[job.retry_of]);
    ensure(rowCount,'provider_status_changed');
  }
}
async function provider(conn:DB,job:Job,mail:Mail,attachments:{filename:string;content:string}[]) {
  if(local()) {
    await conn.query('INSERT INTO club.local_mail VALUES($1,$2) ON CONFLICT DO NOTHING',[job.id,encrypt({...mail,attachments})]);
    return `local-${job.id}`;
  }
  if(job.transport==='brevo') {
    ensure(process.env.BREVO_API_KEY && process.env.BREVO_FROM,'email_sender',503);
    const result=await brevoSend(process.env.BREVO_API_KEY,process.env.BREVO_FROM,job.id,mail,attachments);
    if('error' in result)throw new Issue(result.error,result.transient?503:422);
    ensure(result.id.length>5 && result.id.length<=220,'unknown_provider_status',503);
    return `brevo:${result.id}`;
  }
  ensure(process.env.RESEND_API_KEY && process.env.RESEND_FROM,'email_sender',503);
  const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json','Idempotency-Key':`club-mail/${job.id}`},
    body:JSON.stringify({from:process.env.RESEND_FROM,to:[mail.to],subject:mail.subject,text:mail.text,attachments}),signal:AbortSignal.timeout(12000)});
  if(!response.ok) {
    const transient=response.status===429||response.status>=500||response.status===409;
    throw new Issue(`provider_${response.status}`,transient?503:422);
  }
  const {id}=await response.json();
  ensure(typeof id==='string' && id.length>5,'unknown_provider_status',503);
  return id as string;
}
const reconciliation=`UPDATE club.jobs j SET state=p.state,provider_at=p.occurred_at,error=CASE WHEN p.state='failed' THEN p.kind ELSE NULL END FROM (
  SELECT DISTINCT ON(provider_id) provider_id,occurred_at,kind,CASE kind WHEN 'email.delivered' THEN 'delivered' WHEN 'email.bounced' THEN 'bounced' ELSE 'failed' END AS state
  FROM club.provider_events WHERE provider_id=ANY($1::text[]) ORDER BY provider_id,occurred_at DESC,id DESC
) p WHERE j.provider_id=p.provider_id AND (j.provider_at IS NULL OR j.provider_at<=p.occurred_at)`;

async function perform(job:Job) {
  try {
    ensure(canTry(job),'reconcile_provider');
    const mail=decrypt<Mail>(job.payload);
    if(job.certificate_id) await tx(conn=>verifyMail(conn,job,mail));
    const attachments:{filename:string;content:string}[]=[];
    let pdfKey:string|undefined;
    if(mail.pdf) {
      const {renderPDF}=await import('./pdf');
      let bytes:Buffer;
      if(job.certificate_id) {
        pdfKey=`certificates/${job.event_id}/${job.certificate_id}-r${mail.pdf.revision}.pdf`;
        const prior=await db().query('SELECT pdf_key FROM club.certificates WHERE id=$1 AND revision=$2',[job.certificate_id,mail.pdf.revision]);
        if(prior.rows[0]?.pdf_key===pdfKey) bytes=await load(pdfKey);
        else {
          bytes=await renderPDF(mail.pdf.template,mail.pdf.person);
          await store(pdfKey,bytes,'application/pdf');
        }
      } else bytes=await renderPDF(mail.pdf.template,mail.pdf.person);
      attachments.push({filename:'certificate.pdf',content:bytes.toString('base64')});
    }
    if(mail.qr) attachments.push({filename:'ticket-qr.png',content:(await QRCode.toBuffer(mail.qr,{width:600,margin:4,errorCorrectionLevel:'M'})).toString('base64')});
    if(pdfKey) await tx(async conn=>{
      await verifyMail(conn,job,mail);
      await conn.query('UPDATE club.certificates SET pdf_key=$2,issued_at=coalesce(issued_at,now()) WHERE id=$1 AND revision=$3',[job.certificate_id,pdfKey,mail.pdf?.revision]);
    });
    await tx(async conn=>{
      await verifyMail(conn,job,mail);
      const {rowCount}=await conn.query(`SELECT 1 FROM club.jobs WHERE id=$1 AND attempts=$2 AND state='queued' FOR UPDATE`,[job.id,job.attempts]);
      if(!rowCount) return;
      const providerId=await provider(conn,job,mail,attachments);
      await conn.query('SELECT pg_advisory_xact_lock(hashtext($1))',[providerId]);
      await conn.query(`UPDATE club.jobs SET state='accepted',provider_id=$2,error=NULL,lease_until=NULL WHERE id=$1`,[job.id,providerId]);
      await conn.query(reconciliation,[[providerId]]);
    });
  } catch(error) {
    const message=error instanceof Issue?error.code:'send_interrupted';
    const transient=!(error instanceof Issue)||error.status>=500;
    const retry=transient && job.attempts<5 && canTry(job);
    await db().query(`UPDATE club.jobs SET state=$3,error=$4,lease_until=NULL,available_at=now()+($5::int*interval '1 second')
      WHERE id=$1 AND attempts=$2 AND state='queued'`,[job.id,job.attempts,retry?'queued':'failed',message,Math.min(600,30*2**job.attempts)]);
  }
}

export async function runQueue(limit=5,id?:string) {
  let processed=0;
  const until=Date.now()+38000;
  while(processed<limit && Date.now()<until) {
    const job=await claim(id);
    if(!job) break;
    await perform(job);
    processed++;
  }
  return {processed};
}

export async function refreshBrevoStatuses() {
  const key=process.env.BREVO_API_KEY;
  if(local()||!key)return 0;
  const {rows}=await db().query(`WITH due AS (
    SELECT id FROM club.jobs WHERE transport='brevo' AND state='accepted' AND provider_id LIKE 'brevo:%'
      AND first_send_at>now()-interval '3 days' AND (status_checked_at IS NULL OR status_checked_at<now()-interval '5 minutes')
    ORDER BY status_checked_at NULLS FIRST,created_at LIMIT 250 FOR UPDATE SKIP LOCKED
  ) UPDATE club.jobs j SET status_checked_at=now() FROM due WHERE j.id=due.id RETURNING j.provider_id`);
  if(!rows.length)return 0;
  // The event report may omit the angle brackets returned by the send API.
  // Match exact message IDs because the report can include mail from other senders.
  const ids=new Map<string,string>(rows.map(({provider_id})=>[brevoMessageId(provider_id.slice(6)),provider_id]));
  const latest=new Map<string,{kind:string;when:string}>();
  for(const item of await brevoEvents(key)) {
    const id=ids.get(brevoMessageId(item.messageId)),kind=brevoOutcome(item.event);
    if(id&&kind&&(!latest.has(id)||Date.parse(item.date)>Date.parse(latest.get(id)!.when)))latest.set(id,{kind,when:item.date});
  }
  if(latest.size) await tx(async conn=>{
    const entries=Array.from(latest,([id,{kind,when}])=>({id:`brevo-${hash(`${id}:${kind}:${when}`)}`,provider_id:id,kind,occurred_at:when}));
    await conn.query(`INSERT INTO club.provider_events(id,provider_id,kind,occurred_at)
      SELECT id,provider_id,kind,occurred_at FROM jsonb_to_recordset($1) AS item(id text,provider_id text,kind text,occurred_at timestamptz) ON CONFLICT DO NOTHING`,[JSON.stringify(entries)]);
    await conn.query(reconciliation,[Array.from(latest.keys())]);
  });
  return latest.size;
}

export async function webhook(req:Request) {
  const secret=process.env.RESEND_WEBHOOK_SECRET;
  ensure(secret,'webhook_config',503);
  const payload=await req.text();
  ensure(payload.length<131072,'too_large',413);
  let value;
  try { value=new Webhook(secret).verify(payload,{'svix-id':req.headers.get('svix-id')||'', 'svix-timestamp':req.headers.get('svix-timestamp')||'', 'svix-signature':req.headers.get('svix-signature')||''}); }
  catch { throw new Issue('invalid_signature',400); }
  const parsed=z.object({type:z.string(),created_at:z.iso.datetime({offset:true}),data:z.object({email_id:z.string().max(100)})}).safeParse(value);
  if(!parsed.success || !['email.delivered','email.bounced','email.failed','email.suppressed'].includes(parsed.data.type)) return {};
  const {type,created_at,data}=parsed.data;
  await tx(async conn=>{
    // The shared lock closes the gap between an early webhook and provider acceptance.
    await conn.query('SELECT pg_advisory_xact_lock(hashtext($1))',[data.email_id]);
    await conn.query('INSERT INTO club.provider_events VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[req.headers.get('svix-id'),data.email_id,type,created_at]);
    await conn.query(reconciliation,[[data.email_id]]);
  });
  return {};
}

export function checkCron(req:Request) {
  const secret=process.env.CRON_SECRET;
  ensure(secret && equal(req.headers.get('authorization')||'',`Bearer ${secret}`),'forbidden',403);
}
