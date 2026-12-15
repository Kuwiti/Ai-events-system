import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { Pool, type PoolClient } from 'pg';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { localOwnerEmail, ownerEmail } from './owner.mjs';

export type DB = Pick<PoolClient, 'query'>;
export type Staff = { id: string; email: string; role: 'admin' | 'organizer' };
export type Lang = 'ar' | 'en';
export type Checkpoint = 'entry' | 'exit';
export const lang = z.enum(['ar','en']);
export const uuid = z.uuid();
export const emailInput = z.string().trim().toLowerCase().max(254).email();
export const nameInput = z.string().trim().min(2).max(160).regex(/^(?=.*[\p{L}\p{N}])[^\p{Cc}\p{Bidi_Control}]+$/u);
export const checkpoint = z.enum(['entry','exit']);
export const reason = z.string().trim().min(3).max(500);
export const local = () => process.env.CLUB_LOCAL === '1' && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.APP_ORIGIN || '') && !process.env.VERCEL;
export function appOrigin() {
  const productionHost=process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const configured=process.env.APP_ORIGIN || (productionHost?`https://${productionHost}`:undefined);
  return configured?new URL(configured).origin:undefined;
}
export const staffAuthReady=()=>!!(process.env.DATABASE_URL && process.env.APP_SECRET && (local() || (process.env.SUPABASE_URL && process.env.SUPABASE_PUBLISHABLE_KEY)));

const globalDB = globalThis as typeof globalThis & { clubPool?: Pool };
export function db() {
  if (globalDB.clubPool) return globalDB.clubPool;
  const configuredUrl = process.env.DATABASE_URL;
  if (!configuredUrl) throw new Error('Database configuration missing');

  const ca = process.env.DATABASE_CA_CERT?.trim();
  let connectionString = configuredUrl;
  if (ca) {
    // node-postgres uses URL SSL parameters in place of explicit TLS options.
    const url = new URL(configuredUrl);
    for (const parameter of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'ssl']) {
      url.searchParams.delete(parameter);
    }
    connectionString = url.toString();
  }

  return globalDB.clubPool = new Pool({
    connectionString,
    ssl: ca ? { ca, rejectUnauthorized: true } : undefined,
    max: 6,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 15000,
  });
}
export async function tx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

export class Issue extends Error {
  constructor(public code: string, public status = 400, public detail?: unknown) { super(code); }
}
export function ensure(value: unknown, code: string, status = 400, detail?: unknown): asserts value {
  if (!value) throw new Issue(code, status, detail);
}
const key = () => {
  const value = process.env.APP_SECRET;
  if (!value || !/^[a-f0-9]{64}$/i.test(value)) throw new Error('APP_SECRET must be 32 random bytes encoded as hex');
  return Buffer.from(value, 'hex');
};
export const token = () => randomBytes(32).toString('base64url');
export const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export const sign = (value: string) => createHmac('sha256', key()).update(value).digest('hex');
export function equal(a: string, b: string) {
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
export function encrypt(value: unknown) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}
export function decrypt<T>(value: string): T {
  const bytes = Buffer.from(value, 'base64url');
  const cipher = createDecipheriv('aes-256-gcm', key(), bytes.subarray(0,12));
  cipher.setAuthTag(bytes.subarray(12,28));
  return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString());
}
export const normalizeId = (value: string) => value.trim().replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15));
export const cookieOpts = { httpOnly: true, secure: process.env.APP_ORIGIN?.startsWith('https:') ?? true, sameSite: 'lax' as const, path: '/' };
export async function rate(key: string, limit: number, seconds: number) {
  const {rows} = await db().query(`INSERT INTO club.rate_limits(key,window_id) VALUES($1,floor(extract(epoch FROM now())/$2::integer))
    ON CONFLICT(key,window_id) DO UPDATE SET count=club.rate_limits.count+1 RETURNING count`, [sign(key),seconds]);
  ensure(rows[0].count <= limit, 'rate', 429);
}
export const clientKey = (req: Request) => (req.headers.get('x-vercel-forwarded-for') || 'local').split(',')[0].trim().slice(0,80);

export async function audit(conn: DB, event: string | null, staff: string | null, action: string, detail: unknown = {}) {
  await conn.query('INSERT INTO club.audit(event_id,actor_id,action,detail) VALUES($1,$2,$3,$4)', [event,staff,action,JSON.stringify(detail)]);
}
function staffPermissions(staff: Staff): Staff {
  const canManageEvents=staff.role==='admin' && staff.email===(local()?localOwnerEmail:ownerEmail);
  return {id:staff.id,email:staff.email,role:canManageEvents?'admin':'organizer'};
}
export async function staffSession(): Promise<Staff | null> {
  const raw = (await cookies()).get('club_staff')?.value;
  if (!raw) return null;
  const {rows} = await db().query<Staff>(`SELECT a.id,a.email,a.role FROM club.sessions s JOIN club.staff a ON a.id=s.staff_id
    WHERE s.token_hash=$1 AND s.expires_at>now() AND a.active`,[hash(raw)]);
  return rows[0]?staffPermissions(rows[0]):null;
}
export async function requireStaff(admin = false) {
  const staff = await staffSession();
  ensure(staff, 'login_required', 401);
  ensure(!admin || staff.role === 'admin', 'forbidden', 403);
  return staff;
}
export async function eventAccess(conn: DB, staff: Staff, event: string) {
  if (staff.role === 'admin') return;
  const {rowCount} = await conn.query('SELECT 1 FROM club.assignments WHERE event_id=$1 AND staff_id=$2 FOR SHARE', [event,staff.id]);
  ensure(rowCount, 'forbidden', 403);
}

export async function login(req: Request, body: unknown) {
  const {email,password} = z.object({email:emailInput, password:z.string().min(1).max(256)}).parse(body);
  await rate(`staff-ip:${clientKey(req)}`,30,900);
  await rate(`staff-mail:${email}`,10,900);
  const {rows} = await db().query('SELECT id,email,role,local_password FROM club.staff WHERE email=$1 AND active',[email]);
  const person = rows[0];
  let valid = false;
  if (local()) {
    const [salt, digest] = (person?.local_password || 'placeholder:'.padEnd(76,'0')).split(':');
    valid = equal(scryptSync(password,salt,64).toString('hex'),digest);
  } else {
    const response = await fetch(`${process.env.SUPABASE_URL}/auth/v1/token?grant_type=password`, { method:'POST', headers:{apikey:process.env.SUPABASE_PUBLISHABLE_KEY || '', 'Content-Type':'application/json'}, body:JSON.stringify({email,password}), signal:AbortSignal.timeout(10000) });
    if (response.ok) {
      const {user} = await response.json();
      valid = !!user?.email_confirmed_at && user.id === person?.id && user.email?.toLowerCase() === email;
    }
  }
  ensure(person && valid, 'bad_login', 401);
  const raw = token();
  const jar = await cookies();
  const previous = jar.get('club_staff')?.value;
  const role=await tx(async conn => {
    const {rows}=await conn.query<Staff>('SELECT id,email,role FROM club.staff WHERE id=$1 AND email=$2 AND active FOR SHARE',[person.id,email]);
    ensure(rows[0],'bad_login',401);
    if (previous) await conn.query('DELETE FROM club.sessions WHERE token_hash=$1',[hash(previous)]);
    await conn.query(`INSERT INTO club.sessions VALUES($1,$2,now()+interval '12 hours')`,[hash(raw),person.id]);
    return staffPermissions(rows[0]).role;
  });
  jar.set('club_staff',raw,{...cookieOpts, maxAge:43200});
  return { role };
}
export async function logout() {
  const jar = await cookies();
  const raw = jar.get('club_staff')?.value;
  if (raw) await db().query('DELETE FROM club.sessions WHERE token_hash=$1',[hash(raw)]);
  jar.delete('club_staff');
}

export async function activate(req:Request,body:unknown) {
  ensure(!local()&&process.env.SUPABASE_URL&&process.env.SUPABASE_PUBLISHABLE_KEY,'not_found',404);
  await rate(`staff-activate-ip:${clientKey(req)}`,40,900);
  const password=z.string().min(14).max(72);
  const type=z.enum(['invite','recovery']);
  const input=z.union([
    z.object({access:z.string().min(30).max(6000),password}),
    z.object({tokenHash:z.string().regex(/^[\w-]{32,128}$/),type,password}),
    z.object({email:emailInput,code:z.string().transform(normalizeId).pipe(z.string().regex(/^\d{6,10}$/)),type,password}),
  ]).parse(body);
  const headers={apikey:process.env.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'};
  let access:string;
  if('access' in input)access=input.access;
  else {
    if('email' in input)await rate(`staff-activate-mail:${input.email}`,8,900);
    const proof='tokenHash' in input?{token_hash:input.tokenHash}:{email:input.email,token:input.code};
    const verification=await fetch(`${process.env.SUPABASE_URL}/auth/v1/verify`,{method:'POST',headers,body:JSON.stringify({...proof,type:input.type}),signal:AbortSignal.timeout(10000)});
    ensure(verification.ok,'staff_invite_invalid',400);
    const session=z.object({access_token:z.string().min(30).max(6000)}).safeParse(await verification.json());
    ensure(session.success,'activate_failed',400);
    access=session.data.access_token;
  }
  const response=await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`,{method:'PUT',headers:{...headers,Authorization:`Bearer ${access}`},body:JSON.stringify({password:input.password}),signal:AbortSignal.timeout(10000)});
  ensure(response.ok,'activate_failed',400);
  return {};
}
