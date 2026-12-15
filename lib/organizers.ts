import { z } from 'zod';
import { appOrigin, audit, db, emailInput, ensure, Issue, local, rate, tx, uuid, type Staff } from './server';

const authUser = z.object({ id:uuid, email:emailInput });
type AuthUser = z.infer<typeof authUser>;

async function sendInvite(email:string):Promise<{user:AuthUser;sent:boolean}> {
  const {SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY:key}=process.env;
  const origin=appOrigin();
  ensure(SUPABASE_URL && key && origin && !local(),'staff_invite_unavailable',503);
  const headers={apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json'};
  const endpoint=new URL('/auth/v1/invite',SUPABASE_URL);
  endpoint.searchParams.set('redirect_to',new URL('/staff/activate',origin).href);
  const response=await fetch(endpoint,{method:'POST',headers,body:JSON.stringify({email}),signal:AbortSignal.timeout(10000)});
  const result=await response.json().catch(()=>null);
  if(response.ok){
    const user=authUser.safeParse(result);
    ensure(user.success && user.data.email===email,'staff_invite_failed',502);
    return {user:user.data,sent:true};
  }
  if(response.status===429) throw new Issue('rate',429);
  ensure(result?.error_code==='email_exists' || result?.code==='email_exists','staff_invite_failed',502);

  const users=new URL('/auth/v1/admin/users',SUPABASE_URL);
  users.searchParams.set('filter',email);
  const lookup=await fetch(users,{headers,signal:AbortSignal.timeout(6000)});
  const records=z.object({users:z.array(z.unknown())}).safeParse(await lookup.json().catch(()=>null));
  ensure(lookup.ok && records.success,'staff_invite_failed',502);
  const matches=records.data.users.flatMap(record=>{
    const user=authUser.safeParse(record);
    return user.success && user.data.email===email?[user.data]:[];
  });
  ensure(matches.length===1,'staff_invite_failed',502);
  return {user:matches[0],sent:false};
}

export async function inviteOrganizer(staff:Staff,eventId:string,body:unknown) {
  const {email}=z.object({email:emailInput}).parse(body);
  await rate(`organizer-invites:${staff.id}`,20,600);
  return tx(async conn=>{
    await conn.query('SELECT pg_advisory_xact_lock(539285560149)');
    const event=await conn.query('SELECT 1 FROM club.events WHERE id=$1',[eventId]);
    ensure(event.rowCount,'not_found',404);
    const existing=(await conn.query('SELECT id,role FROM club.staff WHERE email=$1',[email])).rows[0];
    ensure(existing?.role!=='admin','staff_is_admin',409);
    const {user,sent}=await sendInvite(email);
    ensure(!existing || existing.id===user.id,'staff_invite_failed',409);
    const provisioned=await conn.query(`INSERT INTO club.staff(id,email,role,active) VALUES($1,$2,'organizer',true)
      ON CONFLICT (id) DO UPDATE SET active=true WHERE club.staff.role='organizer' AND club.staff.email=EXCLUDED.email`,[user.id,email]);
    ensure(provisioned.rowCount,'staff_invite_failed',409);
    await conn.query('INSERT INTO club.assignments(event_id,staff_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[eventId,user.id]);
    await audit(conn,eventId,staff.id,sent?'role.invited':'role.assigned',{staff:user.id});
    return {sent};
  });
}

export async function resendOrganizerSetup(staff:Staff,eventId:string,body:unknown) {
  const {id}=z.object({id:uuid}).parse(body);
  const {SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY:key,SUPABASE_PUBLISHABLE_KEY:publicKey}=process.env;
  const origin=appOrigin();
  ensure(SUPABASE_URL && key && publicKey && origin && !local(),'staff_invite_unavailable',503);
  await rate(`organizer-setup:${staff.id}:${id}`,3,600);
  const {rows:[organizer]}=await db().query(`SELECT s.email FROM club.staff s JOIN club.assignments a ON a.staff_id=s.id
    WHERE a.event_id=$1 AND s.id=$2 AND s.active AND s.role='organizer'`,[eventId,id]);
  ensure(organizer,'not_found',404);
  const identity=await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${id}`,{headers:{apikey:key,Authorization:`Bearer ${key}`},signal:AbortSignal.timeout(8000)});
  ensure(identity.ok,'staff_invite_failed',502);
  const user=z.object({id:uuid,email:emailInput,email_confirmed_at:z.string().nullish()}).safeParse(await identity.json());
  ensure(user.success && user.data.id===id && user.data.email===organizer.email,'staff_invite_failed',502);
  const sentInvite=!user.data.email_confirmed_at && (await sendInvite(organizer.email)).sent;
  if(!sentInvite) {
    const recovery=new URL('/auth/v1/recover',SUPABASE_URL);
    recovery.searchParams.set('redirect_to',new URL('/staff/activate',origin).href);
    const response=await fetch(recovery,{method:'POST',headers:{apikey:publicKey,'Content-Type':'application/json'},body:JSON.stringify({email:organizer.email}),signal:AbortSignal.timeout(10000)});
    if(response.status===429)throw new Issue('rate',429);
    ensure(response.ok,'staff_invite_failed',502);
  }
  await audit(db(),eventId,staff.id,'role.setup_resent',{staff:id});
  return {setupSent:true};
}

export async function deactivateOrganizer(staff:Staff,eventId:string,body:unknown) {
  const {id}=z.object({id:uuid}).parse(body);
  return tx(async conn=>{
    await conn.query('SELECT pg_advisory_xact_lock(539285560149)');
    const updated=await conn.query(`UPDATE club.staff SET active=false WHERE id=$1 AND role='organizer' AND active`,[id]);
    ensure(updated.rowCount,'not_found',404);
    await conn.query('DELETE FROM club.sessions WHERE staff_id=$1',[id]);
    await conn.query('DELETE FROM club.assignments WHERE staff_id=$1',[id]);
    await audit(conn,eventId,staff.id,'role.deactivated',{staff:id});
    return {};
  });
}
