import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { z } from 'zod';
import { eligibleSQL } from './desk';
import { eventBy, mailReady, title, type Event } from './events';
import { enqueue } from './mail';
import { layoutSchema, renderPDF, type Personalization, type Template } from './pdf';
import { audit, db, ensure, hash, local, reason, tx, uuid, type DB, type Staff } from './server';
import { load, store } from './storage';
import type { Registration } from './students';

async function getTemplate(conn:DB,event:string):Promise<Template|undefined> {
  return (await conn.query('SELECT object_key,width,height,layout FROM club.templates WHERE event_id=$1',[event])).rows[0];
}
export async function templateFor(event:string) {
  const template=await getTemplate(db(),event);
  return template ? {width:template.width,height:template.height,layout:template.layout} : null;
}
export async function artwork(event:string) {
  const template=await getTemplate(db(),event);
  ensure(template,'template_missing',404);
  return load(template.object_key);
}
export async function saveTemplate(staff:Staff,event:string,form:FormData) {
  ensure(await eventBy(db(),event,true),'not_found',404);
  const raw=form.get('layout');
  ensure(typeof raw==='string' && raw.length<4000,'validation');
  const layout=layoutSchema.parse(JSON.parse(raw));
  const image=form.get('image');
  let next:Template|undefined;
  if(image instanceof File && image.size) {
    ensure(image.size<=3*1024*1024 && ['image/png','image/jpeg'].includes(image.type),'bad_artwork');
    const input=sharp(Buffer.from(await image.arrayBuffer()),{limitInputPixels:16000000,failOn:'error'});
    try {
      const metadata=await input.metadata();
      ensure(['jpeg','png'].includes(metadata.format||''),'bad_artwork');
      const {data,info}=await input.autoOrient().flatten({background:'#ffffff'}).resize({width:2200,withoutEnlargement:true}).jpeg({quality:90}).toBuffer({resolveWithObject:true});
      ensure(info.width>=600 && info.width>info.height && info.width/info.height<=3,'bad_artwork');
      const object_key=`artwork/${event}/${randomUUID()}.jpg`;
      await store(object_key,data,'image/jpeg');
      next={object_key,width:info.width,height:info.height,layout};
    } catch(error) {
      if(error instanceof Error && ['storage_write','storage_config'].includes(error.message)) throw error;
      ensure(false,'bad_artwork');
    }
  }
  return tx(async conn=>{
    await eventBy(conn,event,true,true);
    const template=next||await getTemplate(conn,event);
    ensure(template,'template_missing');
    await conn.query(`INSERT INTO club.templates(event_id,object_key,width,height,layout) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT(event_id) DO UPDATE SET object_key=EXCLUDED.object_key,width=EXCLUDED.width,height=EXCLUDED.height,layout=EXCLUDED.layout`,[event,template.object_key,template.width,template.height,JSON.stringify(layout)]);
    await audit(conn,event,staff.id,'certificate.template_saved',{artworkChanged:!!next});
    return {};
  });
}
function person(event:Event,reg:Pick<Registration,'name'|'lang'>,number:string):Personalization {
  return {name:reg.name,title:title(event,reg.lang),date:new Intl.DateTimeFormat(reg.lang==='ar'?'ar-KW':'en-GB',{timeZone:'Asia/Kuwait',dateStyle:'long'}).format(new Date(`${event.event_day}T12:00:00+03:00`)),number};
}

type Recipient=Pick<Registration,'id'|'name'|'lang'|'email'|'student_id'>;
async function recipients(conn:DB,event:Event):Promise<Recipient[]> {
  return (await conn.query(`SELECT r.id,r.name,r.lang,r.email,r.student_id FROM club.registrations r WHERE r.event_id=$1 AND r.cancelled_at IS NULL AND r.verified_at IS NOT NULL AND ${eligibleSQL(event.policy)}
    AND NOT EXISTS(SELECT 1 FROM club.certificates c WHERE c.registration_id=r.id) ORDER BY r.id`,[event.id])).rows;
}
const snapshot=(event:Event,art:Template|undefined,rows:Recipient[])=>hash(JSON.stringify([event.revision,art,rows]));
export async function review(eventId:string) {
  const event=await eventBy(db(),eventId,true);
  ensure(event,'not_found',404);
  const [template,rows]=await Promise.all([getTemplate(db(),eventId),recipients(db(),event)]);
  const longest=rows.reduce<Recipient|undefined>((result,row)=>!result || Array.from(row.name).length>Array.from(result.name).length?row:result,undefined);
  return {recipients:rows,longest:longest?.id,reviewKey:snapshot(event,template,rows),count:rows.length,canSend:!!template && event.state==='completed' && (local()||mailReady())};
}
export async function preview(eventId:string,regId?:string,locale:'ar'|'en'='ar') {
  const event=await eventBy(db(),eventId,true);
  const template=await getTemplate(db(),eventId);
  ensure(event && template,'template_missing',404);
  let reg={name:locale==='ar'?'اسم الطالب':'Student name',lang:locale};
  if(regId) {
    uuid.parse(regId);
    reg=(await db().query('SELECT name,lang FROM club.registrations WHERE id=$1 AND event_id=$2 AND cancelled_at IS NULL',[regId,eventId])).rows[0];
    ensure(reg,'not_found',404);
  }
  return renderPDF(template,person(event,reg,'00000000-0000-0000-0000-000000000000'));
}
function certificateEmail(reg:Pick<Registration,'lang'|'email'>,template:Template,personalized:Personalization,revision:number) {
  return {to:reg.email,subject:reg.lang==='ar'?'شهادة حضور فعالية نادي الذكاء الاصطناعي':'Your AI Club event certificate',
    text:reg.lang==='ar'?'شهادة حضورك مرفقة بهذه الرسالة.':'Your attendance certificate is attached.',pdf:{template,person:personalized,revision}};
}
export async function testMail(staff:Staff,eventId:string,body:unknown) {
  const {registration,locale}=z.object({registration:uuid.optional(),locale:z.enum(['ar','en'])}).parse(body);
  const event=await eventBy(db(),eventId,true);
  const template=await getTemplate(db(),eventId);
  ensure(event && template,'template_missing',404);
  ensure(local()||mailReady(),'email_sender',503);
  const reg=registration?(await db().query('SELECT name,lang FROM club.registrations WHERE event_id=$1 AND id=$2 AND cancelled_at IS NULL',[eventId,registration])).rows[0]:{name:locale==='ar'?'اسم الطالب':'Student name',lang:locale};
  ensure(reg,'not_found',404);
  const pdf=person(event,reg,'00000000-0000-0000-0000-000000000000');
  await renderPDF(template,pdf);
  return tx(async conn=>{
    const id=await enqueue(conn,eventId,'certificate-test',{...certificateEmail({...reg,email:staff.email},template,pdf,1),subject:locale==='ar'?'اختبار شهادة الحضور':'Test attendance certificate'});
    await audit(conn,eventId,staff.id,'certificate.test',{job:id});
    return {id};
  });
}
export async function approve(staff:Staff,eventId:string,body:unknown) {
  const {count,reviewKey}=z.object({count:z.number().int().min(1).max(100000),reviewKey:z.string().regex(/^[a-f0-9]{64}$/)}).parse(body);
  return tx(async conn=>{
    const event=await eventBy(conn,eventId,true,true);
    ensure(event && event.state==='completed','event_in_progress',409);
    ensure(local()||mailReady(),'email_sender',503);
    const prior=(await conn.query('SELECT id,recipient_count FROM club.batches WHERE event_id=$1 AND review_key=$2',[eventId,reviewKey])).rows[0];
    if(prior) return {id:prior.id,count:prior.recipient_count};
    const template=await getTemplate(conn,eventId);
    ensure(template,'template_missing');
    const rows=await recipients(conn,event);
    ensure(count===rows.length && snapshot(event,template,rows)===reviewKey,'review_changed',409);
    const {rows:[batch]}=await conn.query(`INSERT INTO club.batches(event_id,actor_id,recipient_count,review_key) VALUES($1,$2,$3,$4) RETURNING id`,[eventId,staff.id,count,reviewKey]);
    for(const reg of rows) {
      const {rows:[cert]}=await conn.query('INSERT INTO club.certificates(event_id,registration_id,batch_id) VALUES($1,$2,$3) RETURNING id',[eventId,reg.id,batch.id]);
      await enqueue(conn,eventId,'certificate',certificateEmail(reg,template,person(event,reg,cert.id),1),cert.id);
    }
    await audit(conn,eventId,staff.id,'certificate.batch_approved',{batch:batch.id,count});
    return {id:batch.id,count};
  });
}
export async function reviseCertificate(staff:Staff,eventId:string,body:unknown) {
  const input=z.object({registration:uuid,reason,operation:z.enum(['correct','resend']),confirm:z.literal(true)}).parse(body);
  return tx(async conn=>{
    const event=await eventBy(conn,eventId,true,true);
    ensure(event?.state==='completed','event_in_progress',409);
    ensure(local()||mailReady(),'email_sender',503);
    const template=await getTemplate(conn,eventId);
    ensure(template,'template_missing');
    const {rows:[row]}=await conn.query(`SELECT c.id AS certificate,c.revision,c.issued_at,r.* FROM club.certificates c JOIN club.registrations r ON r.id=c.registration_id
      WHERE r.id=$1 AND r.event_id=$2 AND r.cancelled_at IS NULL AND ${eligibleSQL(event.policy)}`,[input.registration,eventId]);
    ensure(row,'recipient_changed',409);
    const {rows:[prior]}=await conn.query('SELECT payload,state,error FROM club.jobs WHERE certificate_id=$1 ORDER BY created_at DESC LIMIT 1',[row.certificate]);
    ensure(prior && prior.state!=='queued','already_queued',409);
    ensure(prior.error!=='reconcile_provider' && prior.error!=='send_interrupted','reconcile_provider',409);
    const {decrypt}=await import('./server');
    const mail=decrypt<ReturnType<typeof certificateEmail>>(prior.payload);
    const revision=input.operation==='correct'?row.revision+1:row.revision;
    if(input.operation==='resend') ensure(mail.pdf.person.name===row.name && !!row.issued_at,'correction_required',409);
    else await conn.query('UPDATE club.certificates SET revision=$2,pdf_key=NULL,issued_at=NULL WHERE id=$1',[row.certificate,revision]);
    const job=await enqueue(conn,eventId,`certificate-${input.operation}`,input.operation==='resend'?{...mail,to:row.email}:certificateEmail(row,template,person(event,row,row.certificate),revision),row.certificate);
    await audit(conn,eventId,staff.id,`certificate.${input.operation}`,{registration:row.id,reason:input.reason,certificate:row.certificate,revision,job});
    return {id:job};
  });
}
export async function certificateFile(event:string,certificate:string) {
  const {rows}=await db().query('SELECT pdf_key FROM club.certificates WHERE event_id=$1 AND id=$2',[event,certificate]);
  ensure(rows[0]?.pdf_key,'not_found',404);
  return load(rows[0].pdf_key);
}
