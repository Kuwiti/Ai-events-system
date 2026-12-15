import { after, NextResponse } from 'next/server';
import { ZodError } from 'zod';
import QRCode from 'qrcode';
import * as admin from '@/lib/admin';
import * as cert from '@/lib/certificates';
import { correctAttendance, deskConfirm, deskLookup } from '@/lib/desk';
import { deskEvents, eventAction, saveEvent } from '@/lib/events';
import { checkCron, refreshBrevoStatuses, runQueue, webhook } from '@/lib/mail';
import { deactivateOrganizer, inviteOrganizer, resendOrganizerSetup } from '@/lib/organizers';
import { activate, appOrigin, ensure, Issue, login, logout, rate, requireStaff, staffAuthReady, uuid } from '@/lib/server';
import { begin, readTicket, verify } from '@/lib/students';

export const runtime='nodejs';
export const maxDuration=60;
export const dynamic='force-dynamic';
const noStore={'Cache-Control':'private, no-store'};
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:noStore});
const download=(data:Buffer|string,mime:string,name?:string)=>new Response(typeof data==='string'?data:new Uint8Array(data),{headers:{...noStore,'Content-Type':mime,...(name?{'Content-Disposition':`attachment; filename="${name}"`}:{})}});
const fillQueue=()=>after(async()=>{ try { await runQueue(2); } catch { console.error('Mail queue processing unavailable'); } });

const xml=(value:string)=>value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[char]||char));
async function ticketFile(slug:string,preferred:string|null) {
  const ticket=await readTicket(slug);
  ensure(ticket,'not_found',404);
  const {event,name,qr}=ticket;
  const ar=(preferred==='en'||preferred==='ar'?preferred:ticket.lang)==='ar';
  const {renderTicket}=await import('@/lib/pdf');
  const eventTitle=ar?event.title_ar||event.title_en:event.title_en||event.title_ar;
  const when=event.starts_at?new Intl.DateTimeFormat(ar?'ar-KW':'en-GB',{timeZone:'Asia/Kuwait',dateStyle:'full',timeStyle:'short'}).format(new Date(event.starts_at)):event.event_day;
  const encoded=(await QRCode.toBuffer(qr,{width:510,margin:4,errorCorrectionLevel:'M'})).toString('base64');
  return download(await renderTicket({ar,heading:xml(eventTitle),name:xml(name),when:xml(when),where:xml(`${event.campus} · ${event.room}`),encoded}),'application/pdf','event-ticket.pdf');
}

type Context={params:Promise<{path:string[]}>};
async function handle(req:Request,{params}:Context) {
  try {
    const [section,action,event,extra,last,...rest]=(await params).path;
    const url=new URL(req.url);
    const get=req.method==='GET';
    if(!rest.length && section==='mail-webhook' && !action && !get) return json(await webhook(req));
    if(!rest.length && section==='worker' && !action) {
      checkCron(req);
      const statusUpdates=await refreshBrevoStatuses().catch(()=>null);
      return json({...await runQueue(6),statusUpdates});
    }
    if(!get) {
      const expectedOrigin=appOrigin();
      ensure(expectedOrigin && req.headers.get('origin')===expectedOrigin,'forbidden',403);
      ensure(Number(req.headers.get('content-length')||'0')<=4*1024*1024,'too_large',413);
    }
    const body=()=>req.json();
    if(section==='student') {
      if(!get && action==='begin' && !event) { const result=await begin(req,await body()); fillQueue(); return json(result); }
      if(!get && action==='verify' && !event) { const result=await verify(req,await body()); fillQueue(); return json(result); }
      if(get && action==='ticket' && event && !extra) return await ticketFile(event,url.searchParams.get('lang'));
    }
    if(section==='staff' && !get && !event) {
      if(action==='login') { ensure(staffAuthReady(),'unavailable',503); return json(await login(req,await body())); }
      if(action==='logout') { await logout(); return json({}); }
      if(action==='activate') return json(await activate(req,await body()));
    }
    if(section==='desk' && !event) {
      const staff=await requireStaff();
      if(get && action==='events') return json(await deskEvents(staff));
      if(!get && action==='lookup') { await rate(`lookup:${staff.id}`,600,900); return json(await deskLookup(staff,await body())); }
      if(!get && action==='confirm') return json(await deskConfirm(staff,await body()));
    }
    if(section==='desk' && action==='walk-in' && event && !extra && !get) {
      return json(await admin.walkIn(await requireStaff(),uuid.parse(event),await body()));
    }
    if(section==='admin') {
      const staff=await requireStaff(true);
      if(get && action==='events' && !event) return json(await admin.eventsAdmin());
      if(!get && action==='create' && !event) return json(await saveEvent(staff,null,await body()));
      if(!event || extra && action!=='certificate-file' && action!=='retry' || last) throw new Issue('not_found',404);
      const id=uuid.parse(event);
      if(get) {
        if(action==='event') return json(await admin.adminData(id));
        if(action==='export') return download(await admin.exportCSV(id),'text/csv; charset=utf-8','registrations-and-attendance.csv');
        if(action==='template') return json(await cert.templateFor(id));
        if(action==='artwork') return download(await cert.artwork(id),'image/jpeg');
        if(action==='review') return json(await cert.review(id));
        if(action==='preview') return download(await cert.preview(id,url.searchParams.get('registration')||undefined,url.searchParams.get('lang')==='en'?'en':'ar'),'application/pdf');
        if(action==='certificate-file' && extra) return download(await cert.certificateFile(id,uuid.parse(extra)),'application/pdf','certificate.pdf');
      } else {
        if(action==='save') return json(await saveEvent(staff,id,await body()));
        if(action==='action') return json(await eventAction(staff,id,await body()));
        if(action==='assign') return json(await admin.assignment(staff,id,await body()));
        if(action==='organizer-invite') return json(await inviteOrganizer(staff,id,await body()));
        if(action==='organizer-setup') return json(await resendOrganizerSetup(staff,id,await body()));
        if(action==='organizer-deactivate') return json(await deactivateOrganizer(staff,id,await body()));
        if(action==='attendance') return json(await correctAttendance(staff,id,await body()));
        if(action==='walk-in') return json(await admin.walkIn(staff,id,await body()));
        if(action==='walk-in-access') return json(await admin.walkInAccess(staff,id,await body()));
        if(action==='registration') { const input=await body();const result=await admin.manageRegistration(staff,id,input);if(input.operation==='replace'||input.operation==='email')fillQueue();return json(result); }
        if(action==='conflict') { const input=await body();const result=await admin.resolveConflict(staff,id,input);if(input.resolution==='replace')fillQueue();return json(result); }
        if(action==='template') return json(await cert.saveTemplate(staff,id,await req.formData()));
        if(action==='test-mail') { const result=await cert.testMail(staff,id,await body()); fillQueue(); return json(result); }
        if(action==='approve') { const result=await cert.approve(staff,id,await body()); if(process.env.VERCEL&&process.env.CRON_SECRET) fillQueue(); return json(result); }
        if(action==='revise') { const result=await cert.reviseCertificate(staff,id,await body()); fillQueue(); return json(result); }
        if(action==='import-preview') return json(await admin.importCSV(staff,id,await body()));
        if(action==='import') return json(await admin.importCSV(staff,id,await body(),true));
        if(action==='invite-imported') { const result=await admin.inviteImported(staff,id,await body()); fillQueue(); return json(result); }
        if(action==='retry' && extra) return json(await admin.retryJob(staff,id,uuid.parse(extra)));
      }
    }
    return json({error:'not_found'},404);
  } catch(error) {
    if(error instanceof Issue) return json({error:error.code,detail:error.detail},error.status);
    if(error instanceof ZodError || error instanceof SyntaxError) return json({error:'validation'},400);
    if(typeof error==='object' && error && 'code' in error && error.code==='23505') return json({error:'already'},409);
    console.error('Request failed',error instanceof Error?error.name:'Unknown');
    return json({error:'unavailable'},503);
  }
}

export const GET=handle;
export const POST=handle;
