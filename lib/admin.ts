import { parse } from 'csv-parse/sync';
import { z } from 'zod';
import { eligibleSQL } from './desk';
import { allowedEmail, eventBy, eventColumns, idMatches, mailReady, missing, state, type Event } from './events';
import { enqueue, type Mail } from './mail';
import { appOrigin, audit, db, decrypt, emailInput, ensure, hash, lang, local, nameInput, normalizeId, reason, tx, uuid, type DB, type Staff } from './server';
import { createChallenge, newQR, ticketMail, type Registration } from './students';

export async function eventsAdmin() {
  return (await db().query(`SELECT ${eventColumns} FROM club.events e ORDER BY created_at DESC`)).rows.map(event=>({...event,status:state(event),missing:missing(event)}));
}
export async function adminData(eventId:string) {
  const event=await eventBy(db(),eventId,true);
  ensure(event,'not_found',404);
  const [counts,registrations,organizers,conflicts,jobs,audits,importCount]=await Promise.all([
    db().query(`SELECT
      (SELECT count(*)::int FROM club.attendance WHERE event_id=$1 AND checkpoint='entry' AND voided_at IS NULL) entries,
      (SELECT count(*)::int FROM club.attendance WHERE event_id=$1 AND checkpoint='exit' AND voided_at IS NULL) exits,
      (SELECT count(*)::int FROM club.registrations r WHERE r.event_id=$1 AND r.cancelled_at IS NULL AND r.verified_at IS NOT NULL AND ${eligibleSQL(event.policy)}) eligible,
      (SELECT count(*)::int FROM club.certificates WHERE event_id=$1 AND issued_at IS NOT NULL) issued,
      (SELECT count(*)::int FROM club.jobs WHERE event_id=$1 AND state IN ('failed','bounced')) failures`,[eventId]),
    db().query(`SELECT r.id,r.name,r.email,r.student_id,r.lang,r.verified_at,r.cancelled_at, a.entry,a.exit,(${eligibleSQL(event.policy)}) AND r.cancelled_at IS NULL AND r.verified_at IS NOT NULL AS eligible,c.id AS certificate,c.issued_at
      FROM club.registrations r LEFT JOIN club.certificates c ON c.registration_id=r.id LEFT JOIN LATERAL
      (SELECT max(confirmed_at) FILTER (WHERE checkpoint='entry') AS entry,max(confirmed_at) FILTER (WHERE checkpoint='exit') AS exit FROM club.attendance WHERE registration_id=r.id AND voided_at IS NULL) a ON true
      WHERE r.event_id=$1 ORDER BY r.registered_at DESC LIMIT 1000`,[eventId]),
    db().query(`SELECT s.id,s.email,(a.event_id IS NOT NULL) AS assigned,coalesce(a.can_walk_in,false) AS can_walk_in FROM club.staff s LEFT JOIN club.assignments a ON a.staff_id=s.id AND a.event_id=$1 WHERE s.role='organizer' AND s.active ORDER BY s.email`,[eventId]),
    db().query(`SELECT c.id,c.name,c.student_id,c.email,c.resolved_at,c.resolution,c.created_at,r.name AS existing_name,r.email AS existing_email FROM club.conflicts c JOIN club.registrations r ON r.id=c.existing_id WHERE c.event_id=$1 ORDER BY c.created_at DESC LIMIT 300`,[eventId]),
    db().query(`SELECT id,kind,state,error,created_at,provider_at,payload FROM club.jobs WHERE event_id=$1 ORDER BY created_at DESC LIMIT 500`,[eventId]),
    db().query(`SELECT a.action,a.detail,a.created_at,s.email FROM club.audit a LEFT JOIN club.staff s ON s.id=a.actor_id WHERE a.event_id=$1 ORDER BY a.id DESC LIMIT 250`,[eventId]),
    db().query(`SELECT count(*)::int AS total,count(*) FILTER(WHERE invited_at IS NULL AND NOT EXISTS(SELECT 1 FROM club.registrations r WHERE r.event_id=i.event_id AND r.cancelled_at IS NULL AND (r.email=i.email OR r.student_id=i.student_id)))::int AS pending FROM club.imports i WHERE i.event_id=$1`,[eventId]),
  ]);
  return {event:{...event,status:state(event),missing:missing(event)},counts:{confirmed:event.confirmed,...counts.rows[0]},registrations:registrations.rows,
    organizers:organizers.rows,conflicts:conflicts.rows,jobs:jobs.rows.map(({payload,...row})=>({...row,to:decrypt<Mail>(payload).to})),audit:audits.rows,imports:importCount.rows[0],mailReady:mailReady(),local:local()};
}
export async function walkIn(staff:Staff,eventId:string,body:unknown) {
  const input=z.object({name:nameInput,studentId:z.string().min(1).max(48).transform(normalizeId),email:emailInput,lang,ack:z.literal(true)}).parse(body);
  return tx(async conn=>{
    const event=await eventBy(conn,eventId,true,true);
    if(staff.role!=='admin') {
      const permission=await conn.query(`SELECT 1 FROM club.assignments WHERE event_id=$1 AND staff_id=$2 AND can_walk_in FOR SHARE`,[eventId,staff.id]);
      ensure(permission.rowCount,'forbidden',403);
    }
    ensure(event && event.state!=='draft' && event.state!=='completed','not_found',404);
    ensure(event.policy!=='exit' && event.entry_open,'walk_in_checkpoint',409);
    ensure(allowedEmail(input.email,event),'bad_domain');
    ensure(idMatches(input.studentId,event.id_pattern),'bad_student_id');
    const duplicate=await conn.query(`SELECT 1 FROM club.registrations WHERE event_id=$1 AND cancelled_at IS NULL AND (student_id=$2 OR email=$3)`,[eventId,input.studentId,input.email]);
    ensure(!duplicate.rowCount,'walk_in_existing',409);
    ensure(event.capacity===null || event.confirmed<event.capacity,'full',409);
    const qr=newQR();
    const {rows:[registration]}=await conn.query(`INSERT INTO club.registrations(event_id,name,student_id,email,lang,qr_hash,qr_cipher,verified_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,NULL) RETURNING id`,[eventId,input.name,input.studentId,input.email,input.lang,qr.digest,qr.cipher]);
    const {rows:[entry]}=await conn.query(`INSERT INTO club.attendance(event_id,registration_id,checkpoint,organizer_id) VALUES($1,$2,'entry',$3) RETURNING confirmed_at`,[eventId,registration.id,staff.id]);
    await audit(conn,eventId,staff.id,'registration.walk_in',{registration:registration.id,checkpoint:'entry',identityChecked:true});
    return {id:registration.id,name:input.name,time:entry.confirmed_at as Date};
  });
}

export async function assignment(staff:Staff,eventId:string,body:unknown) {
  const input=z.object({staff:uuid,assigned:z.boolean()}).parse(body);
  return tx(async conn=>{
    const event=await conn.query('SELECT 1 FROM club.events WHERE id=$1',[eventId]);
    ensure(event.rowCount,'not_found',404);
    const {rowCount}=await conn.query(`SELECT 1 FROM club.staff WHERE id=$1 AND active AND role='organizer' FOR SHARE`,[input.staff]);
    ensure(rowCount,'not_found',404);
    if(input.assigned) await conn.query('INSERT INTO club.assignments(event_id,staff_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[eventId,input.staff]);
    else await conn.query('DELETE FROM club.assignments WHERE event_id=$1 AND staff_id=$2',[eventId,input.staff]);
    await audit(conn,eventId,staff.id,input.assigned?'role.assigned':'role.revoked',{staff:input.staff});
    return {};
  });
}

export async function walkInAccess(staff:Staff,eventId:string,body:unknown) {
  const input=z.object({staff:uuid,allowed:z.boolean()}).parse(body);
  return tx(async conn=>{
    const organizer=await conn.query(`SELECT 1 FROM club.staff WHERE id=$1 AND active AND role='organizer' FOR SHARE`,[input.staff]);
    ensure(organizer.rowCount,'not_found',404);
    const updated=await conn.query(`UPDATE club.assignments SET can_walk_in=$3 WHERE event_id=$1 AND staff_id=$2 RETURNING staff_id`,[eventId,input.staff,input.allowed]);
    ensure(updated.rowCount,'not_found',404);
    await audit(conn,eventId,staff.id,input.allowed?'role.walk_in_granted':'role.walk_in_revoked',{staff:input.staff});
    return {};
  });
}
async function cancel(conn:DB,reg:Registration) {
  const {rows:[references]}=await conn.query(`SELECT
    EXISTS(SELECT 1 FROM club.attendance WHERE registration_id=$1 AND voided_at IS NULL) AS attendance,
    EXISTS(SELECT 1 FROM club.certificates WHERE registration_id=$1) AS certificate`,[reg.id]);
  ensure(!references.certificate,'cancel_has_certificate',409);
  ensure(!references.attendance,'cancel_has_attendance',409);
  const qr=newQR();
  await conn.query('UPDATE club.registrations SET cancelled_at=now(),qr_hash=$2,qr_cipher=$3 WHERE id=$1',[reg.id,qr.digest,qr.cipher]);
  await conn.query('DELETE FROM club.ticket_grants WHERE registration_id=$1',[reg.id]);
}
export async function manageRegistration(staff:Staff,eventId:string,body:unknown) {
  const common={registration:uuid,reason};
  const input=z.discriminatedUnion('operation',[
    z.object({...common,operation:z.literal('email'),email:emailInput}),z.object({...common,operation:z.literal('name'),name:nameInput}),
    z.object({...common,operation:z.literal('replace')}),z.object({...common,operation:z.literal('cancel')}),
  ]).parse(body);
  return tx(async conn=>{
    const event=await eventBy(conn,eventId,true,true);
    ensure(event && event.state!=='draft','not_found',404);
    const reg:Registration=(await conn.query('SELECT * FROM club.registrations WHERE id=$1 AND event_id=$2 AND cancelled_at IS NULL',[input.registration,eventId])).rows[0];
    ensure(reg,'not_found',404);
    if(input.operation==='email') {
      ensure(input.email!==reg.email && allowedEmail(input.email,event),'bad_domain');
      ensure(!(await conn.query('SELECT 1 FROM club.registrations WHERE event_id=$1 AND email=$2 AND cancelled_at IS NULL',[eventId,input.email])).rowCount,'registration_conflict',409);
      await createChallenge(conn,event,{purpose:'change',email:input.email,lang:reg.lang,registration:reg.id,expectedEmail:reg.email});
    } else if(input.operation==='name') {
      await conn.query('UPDATE club.registrations SET name=$2 WHERE id=$1',[reg.id,input.name]);
    } else if(input.operation==='replace') {
      ensure(reg.verified_at,'walk_in_unverified',409);
      const qr=newQR();
      const {rows} = await conn.query('UPDATE club.registrations SET qr_hash=$2,qr_cipher=$3 WHERE id=$1 RETURNING *',[reg.id,qr.digest,qr.cipher]);
      await conn.query('DELETE FROM club.ticket_grants WHERE registration_id=$1',[reg.id]);
      await enqueue(conn,eventId,'ticket',ticketMail(rows[0],event));
    } else await cancel(conn,reg);
    await audit(conn,eventId,staff.id,`registration.${input.operation}`,{registration:reg.id,reason:input.reason,...(input.operation==='name'?{oldName:reg.name,newName:input.name}:{}),...(input.operation==='email'?{oldEmail:reg.email,requestedEmail:input.email}:{})});
    return {};
  });
}
export async function resolveConflict(staff:Staff,eventId:string,body:unknown) {
  const input=z.object({id:uuid,resolution:z.enum(['keep','replace']),reason}).parse(body);
  return tx(async conn=>{
    const event=await eventBy(conn,eventId,true,true);
    ensure(event,'not_found',404);
    const {rows:[conflict]}=await conn.query('SELECT * FROM club.conflicts WHERE id=$1 AND event_id=$2 AND resolved_at IS NULL',[input.id,eventId]);
    ensure(conflict,'not_found',404);
    if(input.resolution==='replace') {
      const {rows:[existing]}=await conn.query('SELECT * FROM club.registrations WHERE id=$1 AND cancelled_at IS NULL',[conflict.existing_id]);
      ensure(existing,'review_changed',409);
      ensure(allowedEmail(conflict.email,event) && idMatches(conflict.student_id,event.id_pattern),'validation');
      const match=await conn.query('SELECT 1 FROM club.registrations WHERE event_id=$1 AND email=$2 AND cancelled_at IS NULL',[eventId,conflict.email]);
      ensure(!match.rowCount,'registration_conflict',409);
      await cancel(conn,existing);
      const qr=newQR();
      const {rows:[reg]}=await conn.query(`INSERT INTO club.registrations(event_id,name,student_id,email,lang,qr_hash,qr_cipher)
        VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,[eventId,conflict.name,conflict.student_id,conflict.email,conflict.lang,qr.digest,qr.cipher]);
      await enqueue(conn,eventId,'ticket',ticketMail(reg,event));
    }
    await conn.query('UPDATE club.conflicts SET resolved_at=now(),resolution=$2 WHERE id=$1',[input.id,input.resolution]);
    await audit(conn,eventId,staff.id,'registration.conflict_resolved',input);
    return {};
  });
}
const importInput=z.object({csv:z.string().min(1).max(1500000),mapping:z.object({name:z.number().int().nonnegative(),studentId:z.number().int().nonnegative(),email:z.number().int().nonnegative()}).optional(),reviewKey:z.string().optional()});
function importRows(csv:string):string[][] {
  try {
    const rows=parse(csv,{bom:true,skip_empty_lines:true,relax_column_count:true,max_record_size:13000,to:2502}) as string[][];
    ensure(rows.length>=1 && rows.length<=2501,'bad_csv');
    return rows;
  } catch { throw new Error('bad_csv'); }
}
export async function importCSV(staff:Staff,eventId:string,body:unknown,apply=false) {
  const input=importInput.parse(body);
  let parsed:string[][];
  try { parsed=importRows(input.csv); } catch { ensure(false,'bad_csv'); }
  const [headers,...records]=parsed;
  if(!input.mapping) return {headers};
  const mapping=input.mapping;
  ensure(new Set(Object.values(mapping)).size===3 && Math.max(...Object.values(mapping))<headers.length,'validation');
  return tx(async conn=>{
    const event=await eventBy(conn,eventId,true,apply);
    ensure(event,'not_found',404);
    const {rows:known}=await conn.query(`SELECT student_id,email FROM club.registrations WHERE event_id=$1 AND cancelled_at IS NULL UNION ALL SELECT student_id,email FROM club.imports WHERE event_id=$1`,[eventId]);
    const ids=new Set(known.map(row=>row.student_id)), emails=new Set(known.map(row=>row.email));
    const rows=records.map((row,index)=>{
      const studentId=normalizeId(row[mapping.studentId]||''), email=(row[mapping.email]||'').trim().toLowerCase(), name=(row[mapping.name]||'').trim();
      const valid=nameInput.safeParse(name).success && emailInput.safeParse(email).success && allowedEmail(email,event) && idMatches(studentId,event.id_pattern);
      const status=!valid?'invalid':ids.has(studentId)||emails.has(email)?'duplicate':'valid';
      if(status==='valid') { ids.add(studentId); emails.add(email); }
      return {row:index+2,studentId,email,name,status};
    });
    const selected=rows.filter(row=>row.status==='valid');
    const reviewKey=hash(JSON.stringify([eventId,rows]));
    if(apply) {
      ensure(reviewKey===input.reviewKey,'review_changed',409);
      for(const row of selected) await conn.query('INSERT INTO club.imports(event_id,name,student_id,email) VALUES($1,$2,$3,$4)',[eventId,row.name,row.studentId,row.email]);
      await audit(conn,eventId,staff.id,'tally.imported',{count:selected.length});
    }
    return {rows,reviewKey,valid:selected.length,duplicates:rows.filter(row=>row.status==='duplicate').length,errors:rows.filter(row=>row.status==='invalid').length};
  });
}
export async function inviteImported(staff:Staff,eventId:string,body:unknown) {
  const {count}=z.object({count:z.number().int().positive()}).parse(body);
  return tx(async conn=>{
    const event=await eventBy(conn,eventId,true,true);
    ensure(event && state(event)==='open','registration_closed',409);
    ensure(local()||mailReady(),'email_sender',503);
    const {rows}=await conn.query(`SELECT i.id,i.email FROM club.imports i WHERE i.event_id=$1 AND i.invited_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM club.registrations r WHERE r.event_id=i.event_id AND r.cancelled_at IS NULL AND (r.email=i.email OR r.student_id=i.student_id))`,[eventId]);
    ensure(rows.length===count,'review_changed',409);
    for(const row of rows) {
      const url=new URL(`/events/${event.slug}?mode=register`,appOrigin());
      await enqueue(conn,eventId,'tally-invitation',{to:row.email,subject:'أكد تسجيلك في فعالية نادي الذكاء الاصطناعي',text:`أكمل تسجيلك وأكد بريدك الجامعي لاستلام تذكرتك.\nComplete registration and verify your university email to receive your ticket.\n${url}`});
      await conn.query('UPDATE club.imports SET invited_at=now() WHERE id=$1',[row.id]);
    }
    await audit(conn,eventId,staff.id,'tally.invitations_approved',{count});
    return {count};
  });
}

export async function retryJob(staff:Staff,event:string,job:string) {
  return tx(async conn=>{
    ensure(await eventBy(conn,event,true,true),'not_found',404);
    const {rows:[old]}=await conn.query(`SELECT *,first_send_at>now()-CASE WHEN transport='brevo' THEN interval '27 minutes' ELSE interval '23 hours' END AS key_valid FROM club.jobs WHERE id=$1 AND event_id=$2 AND state='failed' FOR UPDATE`,[job,event]);
    ensure(old,'not_retryable',409);
    const prior=(await conn.query('SELECT id FROM club.jobs WHERE retry_of=$1',[job])).rows[0];
    if(prior)return {id:prior.id};
    if(old.certificate_id) {
      const newer=await conn.query(`SELECT 1 FROM club.jobs WHERE certificate_id=$1 AND created_at>$2 AND state IN ('queued','accepted','delivered') LIMIT 1`,[old.certificate_id,old.created_at]);
      ensure(!newer.rowCount,'not_retryable',409);
    }
    let id=job;
    if(old.provider_id) {
      ensure(old.error==='email.failed','not_retryable',409);
      const {rows:[next]}=await conn.query(`INSERT INTO club.jobs(event_id,certificate_id,kind,payload,retry_of,transport) VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[event,old.certificate_id,old.kind,old.payload,job,old.transport]);
      id=next.id;
    } else {
      ensure((!old.first_send_at||old.key_valid)&&!['recipient_changed','reconcile_provider','expired_message','outdated_ticket','name_does_not_fit','provider_status_changed'].includes(old.error),'not_retryable',409);
      await conn.query(`UPDATE club.jobs SET state='queued',attempts=0,available_at=now(),lease_until=NULL WHERE id=$1`,[job]);
    }
    await audit(conn,event,staff.id,'email.retry',{job,id});
    return {id};
  });
}
const cell=(value:unknown)=>{
  let text=value instanceof Date?value.toISOString():String(value??'');
  if(/^[\s\p{Cf}]*[=+\-@]|^[\t\r\n]/u.test(text)) text=`'${text}`;
  return `"${text.replaceAll('"','""')}"`;
};
export async function exportCSV(event:string) {
  const {rows}=await db().query(`SELECT r.name,r.student_id,r.email,r.lang,r.verified_at,r.cancelled_at,
    (SELECT confirmed_at FROM club.attendance WHERE registration_id=r.id AND checkpoint='entry' AND voided_at IS NULL) entry_utc,
    (SELECT confirmed_at FROM club.attendance WHERE registration_id=r.id AND checkpoint='exit' AND voided_at IS NULL) exit_utc
    FROM club.registrations r WHERE event_id=$1 ORDER BY r.registered_at`,[event]);
  return '\uFEFF'+[['name','student_id','university_email','language','verified_utc','cancelled_utc','entry_utc','exit_utc'].map(cell).join(','),...rows.map(row=>Object.values(row).map(cell).join(','))].join('\r\n');
}
