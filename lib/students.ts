import { randomInt, randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { type Event, allowedEmail, eventBy, idMatches, publicEvent, state, title } from './events';
import { enqueue, type Mail } from './mail';
import { appOrigin, audit, clientKey, cookieOpts, db, decrypt, emailInput, encrypt, ensure, equal, hash, lang, type Lang, nameInput, normalizeId, rate, sign, token, tx, uuid, type DB } from './server';

export type Registration = { id:string; event_id:string; name:string; student_id:string; email:string; lang:Lang; qr_hash:string; qr_cipher:string; cancelled_at:Date|null; verified_at:Date|null };
export const QR_PREFIX = 'aasu1.';
export const newQR = () => { const raw=QR_PREFIX+token(); return { raw, digest:hash(raw), cipher:encrypt(raw) }; };
export const challengeCode = (id:string,code:string) => sign(`verification:${id}:${code}`);

export function ticketMail(reg:Registration,event:Event):Mail {
  const ar = reg.lang==='ar';
  const time = event.starts_at ? new Intl.DateTimeFormat(ar?'ar-KW':'en-GB',{timeZone:'Asia/Kuwait',dateStyle:'full',timeStyle:'short'}).format(new Date(event.starts_at)) : event.event_day;
  return {to:reg.email,subject:ar?'تذكرة فعاليات نادي الذكاء الاصطناعي':'Your AI Club event ticket',
    text:[title(event,reg.lang),time,`${event.campus} · ${event.room}`,reg.name,ar?'أبرز بطاقتك الجامعية الأصلية أو البطاقة الرقمية المباشرة عند التسجيل.':'Bring your original university card or live university app card to the registration desk.'].join('\n'),
    qr:decrypt<string>(reg.qr_cipher),registrationId:reg.id};
}
type Challenge = {purpose:'register'|'recover'|'change'; email:string; lang:Lang; name?:string; studentId?:string; registration?:string; expectedEmail?:string};
export async function createChallenge(conn:DB,event:Event,data:Challenge,send=true) {
  const id = randomUUID();
  const code = String(randomInt(1000000)).padStart(6,'0');
  await conn.query(`UPDATE club.challenges SET used_at=now() WHERE event_id=$1 AND email=$2 AND purpose=$3 AND used_at IS NULL`,[event.id,data.email,data.purpose]);
  await conn.query(`INSERT INTO club.challenges(id,event_id,purpose,email,lang,name,student_id,registration_id,expected_email,code_hash,expires_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now()+interval '10 minutes')`,[id,event.id,data.purpose,data.email,data.lang,data.name||null,data.studentId||null,data.registration||null,data.expectedEmail||null,challengeCode(id,code)]);
  if(send) {
    const ar=data.lang==='ar';
    const url = new URL(data.purpose==='change'?'/verify-email-change':`/events/${event.slug}`,appOrigin());
    url.searchParams.set('lang',data.lang);
    if(data.purpose==='change') url.searchParams.set('request',id);
    await enqueue(conn,event.id,'code',{to:data.email,subject:ar?'رمز تأكيد البريد الجامعي':'University email verification code',
      text:ar?`رمز التأكيد: ${code}\nالرمز صالح لمدة 10 دقائق.\n${url}`:`Verification code: ${code}\nThe code expires in 10 minutes.\n${url}`,challengeId:id});
  }
  return {challenge:id};
}
const startInput = z.discriminatedUnion('purpose',[
  z.object({purpose:z.literal('register'),slug:z.string().max(90),email:emailInput,lang,name:nameInput,studentId:z.string().min(1).max(48)}),
  z.object({purpose:z.literal('recover'),slug:z.string().max(90),email:emailInput,lang}),
]);
export async function begin(req:Request,body:unknown) {
  const input = startInput.parse(body);
  await rate(`start-ip:${clientKey(req)}`,600,900);
  await rate(`start:${input.slug}:${input.email}:${input.purpose}`,4,600);
  return tx(async conn=>{
    const event = await eventBy(conn,input.slug,false,true);
    ensure(event && event.state!=='draft','not_found',404);
    if(input.purpose==='recover') {
      const {rows} = await conn.query('SELECT id FROM club.registrations WHERE event_id=$1 AND email=$2 AND cancelled_at IS NULL',[event.id,input.email]);
      return createChallenge(conn,event,{...input,registration:rows[0]?.id},!!rows[0]);
    }
    ensure(['open','full'].includes(state(event)),'registration_closed',409);
    ensure(allowedEmail(input.email,event),'bad_domain');
    const studentId=normalizeId(input.studentId);
    ensure(idMatches(studentId,event.id_pattern),'bad_student_id');
    return createChallenge(conn,event,{...input,studentId});
  });
}

export async function verify(req:Request,body:unknown) {
  const {challenge,code} = z.object({challenge:uuid,code:z.string().transform(normalizeId).pipe(z.string().regex(/^\d{6}$/))}).parse(body);
  await rate(`verify-ip:${clientKey(req)}`,1200,900);
  const grant=token();
  const result=await tx(async conn=>{
    const pointer = (await conn.query('SELECT event_id FROM club.challenges WHERE id=$1',[challenge])).rows[0];
    if(!pointer) return {error:'invalid_code'};
    const event=await eventBy(conn,pointer.event_id,true,true);
    if(!event || event.state==='draft') return {error:'invalid_code'};
    const {rows} = await conn.query(`SELECT * FROM club.challenges WHERE id=$1 AND used_at IS NULL AND expires_at>now() AND attempts<5 FOR UPDATE`,[challenge]);
    const attempt=rows[0];
    if(!attempt) return {error:'invalid_code'};
    await conn.query('UPDATE club.challenges SET attempts=attempts+1 WHERE id=$1',[challenge]);
    if(!equal(attempt.code_hash,challengeCode(challenge,code))) return {error:'invalid_code'};
    await conn.query('UPDATE club.challenges SET used_at=now() WHERE id=$1',[challenge]);
    let reg:Registration|undefined;
    if(attempt.purpose==='change' || attempt.purpose==='recover') {
      reg=(await conn.query('SELECT * FROM club.registrations WHERE id=$1 AND event_id=$2 AND cancelled_at IS NULL FOR UPDATE',[attempt.registration_id,event.id])).rows[0];
      if(!reg) return {error:'invalid_code'};
      if(attempt.purpose==='change') {
        if(reg.email!==attempt.expected_email || !allowedEmail(attempt.email,event)) return {error:'invalid_code'};
        const conflict=await conn.query('SELECT 1 FROM club.registrations WHERE event_id=$1 AND email=$2 AND cancelled_at IS NULL AND id<>$3',[event.id,attempt.email,reg.id]);
        if(conflict.rowCount) return {error:'registration_conflict'};
        const qr=newQR();
        reg=(await conn.query('UPDATE club.registrations SET email=$2,verified_at=now(),qr_hash=$3,qr_cipher=$4 WHERE id=$1 RETURNING *',[reg.id,attempt.email,qr.digest,qr.cipher])).rows[0] as Registration;
        await conn.query('DELETE FROM club.ticket_grants WHERE registration_id=$1',[reg.id]);
        await audit(conn,event.id,null,'registration.email_verified',{registration:reg.id});
        await enqueue(conn,event.id,'ticket',ticketMail(reg,event));
      } else {
        if(reg.email!==attempt.email) return {error:'invalid_code'};
        if(!reg.verified_at) {
          await conn.query('UPDATE club.registrations SET verified_at=now() WHERE id=$1',[reg.id]);
          await audit(conn,event.id,null,'registration.email_verified',{registration:reg.id});
        }
        await enqueue(conn,event.id,'ticket',ticketMail({...reg,lang:attempt.lang},event));
      }
    } else {
      const duplicates:Registration[]=(await conn.query(`SELECT * FROM club.registrations WHERE event_id=$1 AND cancelled_at IS NULL AND (student_id=$2 OR email=$3)`,[event.id,attempt.student_id,attempt.email])).rows;
      const duplicate=duplicates.find(item=>item.student_id===attempt.student_id && item.email!==attempt.email);
      if(duplicate) {
        await conn.query(`INSERT INTO club.conflicts(event_id,existing_id,name,student_id,email,lang)
          SELECT $1,$2,$3,$4,$5,$6 WHERE NOT EXISTS(SELECT 1 FROM club.conflicts WHERE existing_id=$2 AND email=$5 AND resolved_at IS NULL)`,[event.id,duplicate.id,attempt.name,attempt.student_id,attempt.email,attempt.lang]);
      }
      if(duplicates.length) return {error:'registration_conflict'};
      const current=state(event);
      if(current!=='open') return {error:current==='full'?'full':'registration_closed'};
      if(!allowedEmail(attempt.email,event) || !idMatches(attempt.student_id,event.id_pattern)) return {error:'registration_closed'};
      const qr=newQR();
      reg=(await conn.query(`INSERT INTO club.registrations(event_id,name,student_id,email,lang,qr_hash,qr_cipher)
        VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,[event.id,attempt.name,attempt.student_id,attempt.email,attempt.lang,qr.digest,qr.cipher])).rows[0] as Registration;
      await enqueue(conn,event.id,'ticket',ticketMail(reg,event));
    }
    await conn.query(`INSERT INTO club.ticket_grants VALUES($1,$2,now()+interval '30 minutes')`,[hash(grant),reg.id]);
    return {slug:event.slug,lang:attempt.lang};
  });
  ensure(!result.error,result.error||'invalid_code',result.error==='invalid_code'?400:409);
  (await cookies()).set('club_ticket',grant,{...cookieOpts,maxAge:1800});
  return {slug:result.slug,lang:result.lang};
}

export async function readTicket(slug:string) {
  const raw=(await cookies()).get('club_ticket')?.value;
  if(!raw) return null;
  const {rows}=await db().query(`SELECT r.* FROM club.ticket_grants g JOIN club.registrations r ON r.id=g.registration_id
    JOIN club.events e ON e.id=r.event_id WHERE g.token_hash=$1 AND g.expires_at>now() AND r.cancelled_at IS NULL AND r.verified_at IS NOT NULL AND e.slug=$2 AND e.state<>'draft'`,[hash(raw),slug]);
  if(!rows[0]) return null;
  const reg=rows[0] as Registration;
  const event=await eventBy(db(),slug);
  return event ? {name:reg.name,lang:reg.lang,qr:decrypt<string>(reg.qr_cipher),event:publicEvent(event)} : null;
}
