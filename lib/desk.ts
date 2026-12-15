import { z } from 'zod';
import { assignedEvent, eventBy, type Event } from './events';
import { audit, checkpoint, ensure, hash, normalizeId, reason, sign, equal, tx, uuid, type Checkpoint, type DB, type Staff } from './server';
import { type Registration } from './students';

const lookupInput=z.object({event:uuid,checkpoint,kind:z.enum(['qr','id']),value:z.string().min(1).max(100)});
const confirmInput=lookupInput.extend({registration:uuid,proof:z.string().max(120),ack:z.literal(true)});
const proofFor=(staff:Staff,input:z.infer<typeof lookupInput>,reg:Registration,expires:number)=>sign(`desk:${staff.id}:${input.event}:${input.checkpoint}:${input.kind}:${input.value}:${reg.id}:${reg.qr_hash}:${expires}`);

async function find(conn:DB,input:z.infer<typeof lookupInput>) {
  const byQR=input.kind==='qr';
  const value=input.value.trim();
  ensure(!byQR || /^aasu1\.[A-Za-z0-9_-]{43}$/.test(value),'invalid_ticket',404);
  const {rows}=await conn.query(`SELECT * FROM club.registrations WHERE event_id=$1 AND ${byQR?'qr_hash':'student_id'}=$2 AND cancelled_at IS NULL`,[input.event,byQR?hash(value):normalizeId(value)]);
  ensure(rows[0],byQR?'invalid_ticket':'student_missing',404);
  return rows[0] as Registration;
}
async function attendance(conn:DB,id:string) {
  const {rows}=await conn.query('SELECT checkpoint,confirmed_at FROM club.attendance WHERE registration_id=$1 AND voided_at IS NULL',[id]);
  return Object.fromEntries(rows.map(row=>[row.checkpoint,row.confirmed_at])) as Partial<Record<Checkpoint,Date>>;
}
export async function deskLookup(staff:Staff,body:unknown) {
  const input=lookupInput.parse(body);
  return tx(async conn=>{
    const event=await assignedEvent(conn,staff,input.event);
    const reg=await find(conn,input);
    ensure(event.policy===input.checkpoint || event.policy==='both','checkpoint_closed',409);
    const dates=await attendance(conn,reg.id);
    const expires=Date.now()+180000;
    return {registration:reg.id,name:reg.name,studentId:reg.student_id,event:{title_ar:event.title_ar,title_en:event.title_en},dates,
      checkpointOpen:input.checkpoint==='entry'?event.entry_open:event.exit_open,proof:`${expires}.${proofFor(staff,input,reg,expires)}`};
  });
}
export async function deskConfirm(staff:Staff,body:unknown) {
  const input=confirmInput.parse(body);
  return tx(async conn=>{
    const event=await assignedEvent(conn,staff,input.event,true);
    const reg=await find(conn,input);
    const [expiry,signature]=input.proof.split('.');
    const expires=Number(expiry);
    ensure(reg.id===input.registration && expires>=Date.now() && expires<=Date.now()+180000 && signature && equal(signature,proofFor(staff,input,reg,expires)),'stale_check',409);
    const dates=await attendance(conn,reg.id);
    if(dates[input.checkpoint]) return {result:'already',time:dates[input.checkpoint]};
    ensure((event.policy===input.checkpoint || event.policy==='both') && (input.checkpoint==='entry'?event.entry_open:event.exit_open),'checkpoint_closed',409);
    ensure(event.policy!=='both' || input.checkpoint==='entry' || dates.entry,'entry_required',409);
    const {rows}=await conn.query(`INSERT INTO club.attendance(event_id,registration_id,checkpoint,organizer_id)
      VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING confirmed_at`,[event.id,reg.id,input.checkpoint,staff.id]);
    ensure(rows[0],'correction_required',409);
    return {result:'confirmed',time:rows[0].confirmed_at};
  });
}

export async function correctAttendance(staff:Staff,eventId:string,body:unknown) {
  const input=z.object({registration:uuid,checkpoint,operation:z.enum(['record','void']),reason}).parse(body);
  return tx(async conn=>{
    const event=await eventBy(conn,eventId,true,true);
    ensure(event && event.state!=='draft','not_found',404);
    const {rowCount}=await conn.query('SELECT 1 FROM club.registrations WHERE id=$1 AND event_id=$2 AND cancelled_at IS NULL',[input.registration,event.id]);
    ensure(rowCount,'not_found',404);
    ensure(event.policy===input.checkpoint || event.policy==='both','checkpoint_closed');
    const dates=await attendance(conn,input.registration);
    if(input.operation==='record') {
      ensure(!dates[input.checkpoint],'already',409);
      ensure(event.policy!=='both'||input.checkpoint==='entry'||dates.entry,'entry_required',409);
      await conn.query(`INSERT INTO club.attendance(event_id,registration_id,checkpoint,organizer_id) VALUES($1,$2,$3,$4)
        ON CONFLICT(registration_id,checkpoint) DO UPDATE SET voided_at=NULL,confirmed_at=now(),organizer_id=EXCLUDED.organizer_id`,[event.id,input.registration,input.checkpoint,staff.id]);
    } else {
      ensure(dates[input.checkpoint],'not_found',404);
      ensure(event.policy!=='both'||input.checkpoint!=='entry'||!dates.exit,'void_exit_first',409);
      const prior=(await conn.query('SELECT organizer_id FROM club.attendance WHERE registration_id=$1 AND checkpoint=$2',[input.registration,input.checkpoint])).rows[0];
      await conn.query('UPDATE club.attendance SET voided_at=now() WHERE registration_id=$1 AND checkpoint=$2',[input.registration,input.checkpoint]);
      await audit(conn,event.id,staff.id,'attendance.void',{...input,originalTime:dates[input.checkpoint],originalOrganizer:prior.organizer_id});
      return {};
    }
    await audit(conn,event.id,staff.id,'attendance.record',input);
    return {};
  });
}

export const eligibleSQL=(policy:Event['policy'],regAlias='r')=>{
  const check=(point:Checkpoint)=>`EXISTS(SELECT 1 FROM club.attendance a WHERE a.registration_id=${regAlias}.id AND a.checkpoint='${point}' AND a.voided_at IS NULL)`;
  return policy==='both'?`${check('entry')} AND ${check('exit')} AND EXISTS(SELECT 1 FROM club.attendance en JOIN club.attendance ex ON ex.registration_id=en.registration_id WHERE en.registration_id=${regAlias}.id AND en.checkpoint='entry' AND ex.checkpoint='exit' AND en.confirmed_at<=ex.confirmed_at)`:check(policy);
};
