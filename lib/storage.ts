import { db, ensure, local } from './server';

function endpoint(key:string) {
  ensure(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY,'storage_config',503);
  return `${process.env.SUPABASE_URL}/storage/v1/object/club-private/${key.split('/').map(encodeURIComponent).join('/')}`;
}
const headers=()=>({Authorization:`Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,apikey:process.env.SUPABASE_SERVICE_ROLE_KEY||''});
export async function store(key:string,bytes:Buffer,mime:string) {
  if(local()) {
    await db().query('INSERT INTO club.local_objects VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET bytes=EXCLUDED.bytes',[key,bytes]);
    return;
  }
  const response=await fetch(endpoint(key),{method:'POST',headers:{...headers(),'Content-Type':mime,'x-upsert':'true'},body:new Uint8Array(bytes),signal:AbortSignal.timeout(15000)});
  ensure(response.ok,'storage_write',502);
}
export async function load(key:string):Promise<Buffer> {
  if(local()) {
    const {rows}=await db().query('SELECT bytes FROM club.local_objects WHERE key=$1',[key]);
    ensure(rows[0],'storage_read',404);
    return rows[0].bytes;
  }
  const response=await fetch(endpoint(key),{headers:headers(),cache:'no-store',signal:AbortSignal.timeout(12000)});
  ensure(response.ok,'storage_read',502);
  return Buffer.from(await response.arrayBuffer());
}
