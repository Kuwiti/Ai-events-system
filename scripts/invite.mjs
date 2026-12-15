import pg from 'pg';
import { ownerEmail } from '../lib/owner.mjs';
if (!ownerEmail) throw new Error("Set CLUB_OWNER_EMAIL before managing staff");

const [role,idOrRevoke]=process.argv.slice(2);
if (!['admin','organizer','revoke'].includes(role)||!/^[0-9a-f-]{36}$/i.test(idOrRevoke||'')) {
  throw new Error('Usage: npm run staff:invite -- <admin|organizer|revoke> <Supabase Auth user UUID>');
}
if(!process.env.SUPABASE_URL||!process.env.SUPABASE_SERVICE_ROLE_KEY||!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL and the server Supabase environment first.');
const conn=new pg.Client({connectionString:process.env.DATABASE_URL});
await conn.connect();
try {
  await conn.query('BEGIN');
  await conn.query('SELECT pg_advisory_xact_lock(539285560149)');
  if(role==='revoke') {
    const target=(await conn.query('SELECT email FROM club.staff WHERE id=$1 AND active',[idOrRevoke])).rows[0];
    if(!target)throw new Error('Active staff account not found.');
    if(target.email===ownerEmail) throw new Error('The website owner cannot be revoked by this command.');
    await conn.query('UPDATE club.staff SET active=false WHERE id=$1',[idOrRevoke]);
    await conn.query('DELETE FROM club.sessions WHERE staff_id=$1',[idOrRevoke]);
    await conn.query('DELETE FROM club.assignments WHERE staff_id=$1',[idOrRevoke]);
  } else {
    const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
    const response=await fetch(`${process.env.SUPABASE_URL}/auth/v1/admin/users/${idOrRevoke}`,{headers:{apikey:key,Authorization:`Bearer ${key}`},signal:AbortSignal.timeout(12000)});
    if(!response.ok) throw new Error('Unable to read that Supabase Auth user.');
    const user=await response.json();
    if(!user.email_confirmed_at||!user.email||user.id!==idOrRevoke) throw new Error('The invitee must confirm their email in Supabase Auth first.');
    const email=user.email.trim().toLowerCase();
    if((role==='admin')!==(email===ownerEmail)) throw new Error('Only the website owner may hold the administrator role.');
    const existing=(await conn.query('SELECT role FROM club.staff WHERE id=$1',[user.id])).rows[0];
    if(existing&&existing.role!==role)throw new Error('Use a separate verified account for the new role.');
    await conn.query('INSERT INTO club.staff(id,email,role) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET email=EXCLUDED.email,active=true',[user.id,email,role]);
    await conn.query('DELETE FROM club.sessions WHERE staff_id=$1',[user.id]);
  }
  await conn.query("INSERT INTO club.audit(action,detail) VALUES($1,jsonb_build_object('staff',$2::text,'role',$3::text,'source','operator CLI'))",[`role.${role==='revoke'?'deactivated':'provisioned'}`,idOrRevoke,role]);
  await conn.query('COMMIT');
  console.log('Staff access updated.');
} catch(error) { await conn.query('ROLLBACK');throw error; }
finally {await conn.end();}
