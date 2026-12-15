import { z } from 'zod';
import { audit, db, ensure, eventAccess, local, tx, type DB, type Lang, type Staff } from './server';

export type Event = {
  id:string; slug:string; title_ar:string; title_en:string; speaker_ar:string; speaker_en:string;
  description_ar:string; description_en:string; campus:string; room:string; event_day:string; planned_open_day:string|null;
  starts_at:Date|null; ends_at:Date|null; opens_at:Date|null; closes_at:Date|null;
  state:'draft'|'scheduled'|'open'|'closed'|'completed'; domains:string[]; id_pattern:string; capacity:number|null;
  policy:'entry'|'exit'|'both'; entry_open:boolean; exit_open:boolean; revision:number; confirmed:number;
};
export const title = (event: Event, language: Lang) => (language === 'ar' ? event.title_ar || event.title_en : event.title_en || event.title_ar);
export const eventColumns = `e.*,e.event_day::text AS event_day,e.planned_open_day::text AS planned_open_day,
  (SELECT count(*)::int FROM club.registrations r WHERE r.event_id=e.id AND r.cancelled_at IS NULL) AS confirmed`;
export async function eventBy(conn:DB, key:string, id=false, lock=false):Promise<Event|undefined> {
  if (lock) await conn.query(`SELECT id FROM club.events WHERE ${id ? 'id' : 'slug'}=$1 FOR UPDATE`,[key]);
  const {rows} = await conn.query(`SELECT ${eventColumns} FROM club.events e WHERE e.${id ? 'id' : 'slug'}=$1`,[key]);
  return rows[0];
}
export function state(event:Event, now = Date.now()) {
  if (event.state === 'draft' || event.state === 'closed' || event.state === 'completed') return event.state;
  if (event.closes_at && new Date(event.closes_at).getTime() <= now) return 'closed';
  if (event.state === 'scheduled' && (!event.opens_at || new Date(event.opens_at).getTime() > now)) return 'scheduled';
  return event.capacity !== null && event.confirmed >= event.capacity ? 'full' : 'open';
}
export function missing(event:Event) {
  return [!event.title_ar && !event.title_en && 'event_title', !event.campus && 'campus', !event.room && 'room',
    !event.starts_at && 'start_time', !event.domains.length && 'domain'].filter(Boolean) as string[];
}
export function mailReady() {
  return process.env.MAIL_PROVIDER==='brevo'?!!(process.env.BREVO_API_KEY && process.env.BREVO_FROM):!!(process.env.RESEND_API_KEY && process.env.RESEND_FROM);
}
export function publicEvent(event:Event) {
  const {slug,title_ar,title_en,speaker_ar,speaker_en,description_ar,description_en,campus,room,event_day,starts_at,ends_at,opens_at,closes_at,policy} = event;
  return {slug,title_ar,title_en,speaker_ar,speaker_en,description_ar,description_en,campus,room,event_day,starts_at,ends_at,opens_at,closes_at,policy,state:state(event)};
}
export async function publicEvents() {
  const {rows} = await db().query(`SELECT ${eventColumns} FROM club.events e WHERE e.state<>'draft' ORDER BY e.event_day DESC LIMIT 60`);
  return rows.map(publicEvent);
}
const domain = z.string().max(253).regex(/^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/);
const kuwaitDate = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/).transform(value => `${value}:00+03:00`).pipe(z.iso.datetime({offset:true})).nullable();
const text = z.string().trim().max(240);
const eventForm = z.object({
  slug:z.string().min(3).max(90).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  title_ar:text,title_en:text,speaker_ar:text,speaker_en:text,description_ar:z.string().trim().max(4000),description_en:z.string().trim().max(4000),
  campus:text,room:text,event_day:z.iso.date(),planned_open_day:z.iso.date().nullable(),starts_at:kuwaitDate,ends_at:kuwaitDate,
  opens_at:kuwaitDate,closes_at:kuwaitDate,domains:z.array(domain).max(20).transform(values=>[...new Set(values)]),
  id_pattern:z.string().min(1).max(120),capacity:z.number().int().positive().max(100000).nullable(),policy:z.enum(['entry','exit','both']),
});
// A deliberately bounded format grammar keeps matching fast, even on untrusted input.
const format = /^(?:(?:\[A-Z\]|\[a-z\]|\[0-9\]|\[A-Za-z\]|\[A-Za-z0-9\]|[A-Z0-9-])(?:\{(?:[1-9]|[1-3][0-9]|40)(?:,(?:[1-9]|[1-3][0-9]|40))?\})?){1,24}$/;
export function idMatches(value:string, pattern:string) {
  return value.length <= 48 && /^[A-Za-z0-9-]+$/.test(value) && new RegExp(`^(?:${pattern})$`).test(value);
}
export const allowedEmail = (address:string,event:Event) => event.domains.includes(address.split('@').at(-1) || '');

export async function saveEvent(staff:Staff, id:string|null, body:unknown) {
  const fields = eventForm.parse(body);
  ensure(format.test(fields.id_pattern) && !/(?:\{\d+,\d+\}).*(?:\{\d+,\d+\})/.test(fields.id_pattern), 'id_format');
  try { new RegExp(fields.id_pattern); } catch { ensure(false,'id_format'); }
  ensure(!fields.starts_at || fields.starts_at.slice(0,10) === fields.event_day,'event_date');
  ensure(!fields.ends_at || !fields.starts_at || fields.ends_at > fields.starts_at,'end_time');
  ensure(!fields.closes_at || !fields.opens_at || fields.closes_at > fields.opens_at,'close_time');
  return tx(async conn=>{
    const previous = id ? await eventBy(conn,id,true,true) : null;
    if(id) ensure(previous,'not_found',404);
    if(previous && previous.state !== 'draft') ensure(previous.slug===fields.slug,'slug_locked');
    if(previous?.policy !== fields.policy && previous) {
      const {rowCount} = await conn.query('SELECT 1 FROM club.attendance WHERE event_id=$1 LIMIT 1',[id]);
      ensure(!rowCount,'policy_locked',409);
    }
    const duplicate = await conn.query('SELECT 1 FROM club.events WHERE slug=$1 AND id IS DISTINCT FROM $2::uuid',[fields.slug,id]);
    ensure(!duplicate.rowCount,'slug_taken',409);
    if(previous && ['scheduled','open'].includes(previous.state)) ensure(!missing({...previous,...fields} as unknown as Event).length,'launch_missing');
    if(previous && fields.capacity) ensure(fields.capacity >= previous.confirmed,'capacity_low');
    const keys = Object.keys(fields);
    const vals = Object.values(fields);
    const result = id ? await conn.query(`UPDATE club.events SET ${keys.map((key,i)=>`${key}=$${i+1}`).join(',')},revision=revision+1 WHERE id=$${keys.length+1} RETURNING id`,[...vals,id]) :
      await conn.query(`INSERT INTO club.events(${keys.join(',')}) VALUES(${keys.map((_,i)=>`$${i+1}`).join(',')}) RETURNING id`,vals);
    const saved = result.rows[0].id;
    await audit(conn,saved,staff.id,id?'event.edited':'event.created');
    return {id:saved};
  });
}
export async function eventAction(staff:Staff,id:string,body:unknown) {
  const {action,slug,open} = z.object({action:z.enum(['duplicate','schedule','open','close','complete','entry','exit']), slug:z.string().min(3).max(90).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).optional(),open:z.boolean().optional()}).parse(body);
  return tx(async conn=>{
    const event = await eventBy(conn,id,true,true);
    ensure(event,'not_found',404);
    if(action==='duplicate') {
      ensure(slug,'validation');
      ensure(!(await eventBy(conn,slug)),'slug_taken',409);
      const {rows} = await conn.query(`INSERT INTO club.events(slug,title_ar,title_en,speaker_ar,speaker_en,description_ar,description_en,campus,room,event_day,domains,id_pattern,capacity,policy)
        SELECT $1,title_ar,title_en,speaker_ar,speaker_en,description_ar,description_en,campus,room,event_day,domains,id_pattern,capacity,policy FROM club.events WHERE id=$2 RETURNING id`,[slug,id]);
      await audit(conn,rows[0].id,staff.id,'event.duplicated',{source:id});
      return {id:rows[0].id};
    }
    if(action==='entry' || action==='exit') {
      ensure(event.state!=='draft' && event.state!=='completed' && (event.policy===action || event.policy==='both') && typeof open==='boolean','checkpoint_closed',409);
      await conn.query(`UPDATE club.events SET ${action}_open=$2 WHERE id=$1`,[id,open]);
    } else {
      if(action==='open'||action==='schedule') {
        ensure(event.state!=='completed','event_closed',409);
        const blockers = missing(event);
        if(!mailReady() && !local()) blockers.push('email_sender');
        if(action==='schedule' && !event.opens_at) blockers.push('open_time');
        if(event.closes_at && new Date(event.closes_at).getTime()<=Date.now()) blockers.push('future_close');
        ensure(!blockers.length,'launch_missing',409,blockers);
      } else ensure(event.state!=='draft','event_draft',409);
      if(action==='complete') {
        const cutoff=event.ends_at || event.starts_at;
        ensure(!!cutoff && new Date(cutoff).getTime()<=Date.now(),'event_in_progress',409);
      }
      const next = {schedule:'scheduled',open:'open',close:'closed',complete:'completed'}[action];
      await conn.query(`UPDATE club.events SET state=$2,entry_open=entry_open AND $2<>'completed',exit_open=exit_open AND $2<>'completed' WHERE id=$1`,[id,next]);
    }
    await audit(conn,id,staff.id,`event.${action}`,{open});
    return {id};
  });
}

export async function deskEvents(staff:Staff) {
  const {rows} = await db().query(`SELECT e.id,e.slug,e.title_ar,e.title_en,e.event_day,e.policy,e.entry_open,e.exit_open,
    ($1='admin' OR coalesce(a.can_walk_in,false)) AS can_walk_in FROM club.events e
    LEFT JOIN club.assignments a ON a.event_id=e.id AND a.staff_id=$2
    WHERE e.state NOT IN ('draft','completed') AND ($1='admin' OR a.staff_id IS NOT NULL) ORDER BY e.event_day DESC`,[staff.role,staff.id]);
  return rows;
}
export async function assignedEvent(conn:DB,staff:Staff,id:string,lock=false) {
  const event = await eventBy(conn,id,true,lock);
  await eventAccess(conn,staff,id);
  ensure(event && event.state!=='draft' && event.state!=='completed','not_found',404);
  return event;
}
