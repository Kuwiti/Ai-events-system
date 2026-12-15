import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';
import { migrate } from './migrate.mjs';
import { localStaff } from './staff.mjs';
import { localOwnerEmail } from '../lib/owner.mjs';

const test=process.argv.includes('--test');
const startBuilt=process.argv.includes('--built');
async function availablePort() {
  const probe=createServer();
  return new Promise((resolve,reject)=>{
    probe.once('error',reject);
    probe.listen(0,'127.0.0.1',()=>{const {port}=probe.address();probe.close(error=>error?reject(error):resolve(port));});
  });
}
const appPort=process.env.LOCAL_PORT?Number(process.env.LOCAL_PORT):test?await availablePort():3000;
const postgresPort=process.env.LOCAL_DB_PORT?Number(process.env.LOCAL_DB_PORT):test?await availablePort():55436;
if(![appPort,postgresPort].every(port=>Number.isInteger(port)&&port>1023&&port<65536)) throw new Error('Use valid local ports greater than 1023.');
const origin=`http://127.0.0.1:${appPort}`;
const main=resolve('.local',test?`test-${Date.now()}-${process.pid}`:'preview');
await mkdir(main,{recursive:true});
const settings=resolve(main,'keys.json');
const fresh=!existsSync(settings);
const secret=()=>randomBytes(32).toString('hex');
const key=fresh?{database:secret(),app:secret(),cron:secret(),webhook:`whsec_${randomBytes(32).toString('base64')}`,admin:randomBytes(18).toString('base64url')}:JSON.parse(await readFile(settings,'utf8'));
if(fresh)await writeFile(settings,JSON.stringify(key),{mode:0o600});
const directory=resolve(main,'pg');
const database=`postgresql://postgres:${key.database}@127.0.0.1:${postgresPort}/postgres`;
const postgres=new EmbeddedPostgres({databaseDir:directory,password:key.database,port:postgresPort,autoRehydrateSymlinks:true,
  initdbFlags:['--encoding=UTF8'],onLog:()=>{},onError:message=>console.error('Local PostgreSQL',String(message).trim())});
const platform=process.platform==='win32'?'windows':process.platform;
const requireFromPostgres=createRequire(import.meta.resolve('embedded-postgres'));
const native=pathToFileURL(requireFromPostgres.resolve(`@embedded-postgres/${platform}-${process.arch}`));
const {pg_ctl:pgControl}=await import(native.href);
const control=promisify(execFile);
const pgOptions={windowsHide:true,timeout:22000};
let app,client,timer,closed=false,postgresStarted=false;
const abort=new AbortController();
async function close() {
  if(closed)return;closed=true;abort.abort();clearInterval(timer);app?.kill();
  await client?.end().catch(()=>{});
  if(postgresStarted) await control(pgControl,['stop','-D',directory,'-m','fast','-w','-t','15'],pgOptions);
}
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>void close().catch(error=>{console.error(error.message);process.exitCode=1;}));
try {
  if(!existsSync(resolve(directory,'PG_VERSION')))await postgres.initialise();
  await control(pgControl,['start','-D',directory,'-l',resolve(main,'postgres.log'),'-o',`-p ${postgresPort} -h 127.0.0.1 -c unix_socket_directories=''`,'-w','-t','15'],pgOptions);
  postgresStarted=true;
  await migrate(database);
  client=new pg.Client({connectionString:database});await client.connect();
  const admin=localOwnerEmail;
  const adminId=await localStaff(client,admin,key.admin,'admin');
  if(test) {
    await localStaff(client,'desk-one@example.test',key.admin,'organizer');
    await localStaff(client,'desk-two@example.test',key.admin,'organizer');
  }
  const chromiumPath=process.env.CHROMIUM_PATH||[
    'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/chromium','/usr/bin/google-chrome',
  ].find(existsSync);
  app=spawn(process.execPath,[resolve('node_modules/next/dist/bin/next'),startBuilt?'start':'dev','--hostname','127.0.0.1','--port',String(appPort)],{stdio:['ignore','inherit','inherit'],env:{...process.env,
    NEXT_TELEMETRY_DISABLED:'1',CLUB_LOCAL:'1',DATABASE_URL:database,APP_ORIGIN:origin,APP_SECRET:key.app,CRON_SECRET:key.cron,
    BREVO_API_KEY:"",BREVO_FROM:"",SUPABASE_SERVICE_ROLE_KEY:"",SUPABASE_URL:"",MIGRATION_DATABASE_URL:"",RESEND_API_KEY:'',RESEND_FROM:'',RESEND_WEBHOOK_SECRET:key.webhook,CHROMIUM_PATH:chromiumPath||'',
  }});
  let running=false;
  for(let tries=0;tries<60&&!running;tries++) {
    if(app.exitCode!==null)throw new Error('Next.js exited before startup.');
    running=await fetch(origin,{signal:AbortSignal.timeout(3500)}).then(r=>r.ok).catch(()=>false);
    if(!running)await new Promise(resolve=>setTimeout(resolve,750));
  }
  if(!running)throw new Error('Local application did not become ready.');
  const worker=()=>fetch(`${origin}/api/worker`,{headers:{Authorization:`Bearer ${key.cron}`},signal:AbortSignal.any([abort.signal,AbortSignal.timeout(55000)])}).catch(()=>{});
  if(test) {
    const {acceptance}=await import('../tests/acceptance.mjs');
    await acceptance({origin,client,key,admin,adminId,chromiumPath,worker});
    await close();
  } else {
    console.log(`\nLocal application: ${origin}\nStaff email: ${admin}\nLocal staff password: ${key.admin}\nLocal mailbox (admin only): ${origin}/local-mail\n`);
    timer=setInterval(worker,12000);
    await new Promise(res=>app.once('exit',res));
    await close();
  }
} catch(error) {await close();throw error;}
