import Link from 'next/link';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import { CalendarDays, Clock, Download, IdCard, MapPin, Ticket, UserRound } from 'lucide-react';
import { eventBy, state, title } from '@/lib/events';
import { db } from '@/lib/server';
import { readTicket } from '@/lib/students';
import { Badge, Notice, Shell } from '@/components/shared';
import { StudentForm } from '@/components/student';
import { asLocale, formatWhen, href, tr } from '@/components/ui';

export const dynamic='force-dynamic';
export default async function EventPage({params,searchParams}:{params:Promise<{slug:string}>;searchParams:Promise<{lang?:string;mode?:string}>}) {
  const [{slug},{lang,mode}]=await Promise.all([params,searchParams]);
  const l=asLocale(lang), path=`/events/${slug}`;
  if(!process.env.DATABASE_URL) notFound();
  const event=await eventBy(db(),slug);
  if(!event||event.state==='draft') notFound();
  const status=state(event),available=status==='open';
  const ticket=mode==='ticket'?await readTicket(slug):null;
  const speaker=tr(l,event.speaker_ar||event.speaker_en,event.speaker_en||event.speaker_ar);
  const description=tr(l,event.description_ar||event.description_en,event.description_en||event.description_ar);
  const start=formatWhen(l,event.starts_at||event.event_day,!!event.starts_at);
  const end=event.ends_at?new Intl.DateTimeFormat(l==='ar'?'ar-KW':'en-GB',{timeZone:'Asia/Kuwait',timeStyle:'short'}).format(new Date(event.ends_at)):'';
  const notice=event.policy==='entry'?tr(l,'التسجيل المسبق يحجز لك مقعدًا بعد تأكيد بريدك الجامعي. لاستلام شهادة الحضور، يُرجى الحضور شخصيًا وإبراز بطاقتك الجامعية عند طاولة التسجيل. لا يُقبل تأكيد الحضور بالنيابة عن شخص آخر.','Your seat is reserved after you verify your university email. For a certificate, attend in person and show your university ID at the registration desk. Attendance cannot be confirmed on someone else’s behalf.'):
    event.policy==='exit'?tr(l,'التسجيل المسبق يحجز لك مقعدًا بعد تأكيد بريدك الجامعي. لاستلام شهادة الحضور، يجب إبراز بطاقتك الجامعية شخصيًا عند الخروج. يؤكد الإجراء وجودك عند الخروج فقط. لا يُقبل التحقق بالنيابة عن شخص آخر.','Your seat is reserved after email verification. For a certificate, show your university ID in person at exit. The exit check confirms presence at exit only. No one else can check out on your behalf.'):
      tr(l,'التسجيل المسبق يحجز لك مقعدًا بعد تأكيد بريدك الجامعي. لاستلام شهادة الحضور، أبرز بطاقتك الجامعية شخصيًا عند الدخول ثم عند الخروج. لا يُقبل التحقق بالنيابة عن شخص آخر.','Your seat is reserved after email verification. For a certificate, show your university ID in person at entry and then at exit. No one else can check in or out on your behalf.');
  return <Shell l={l} path={mode?`${path}?mode=${encodeURIComponent(mode)}`:path}>
    <Link className="breadcrumbs" href={href('/',l)}>{tr(l,'جميع الفعاليات','All events')}</Link>
    <section className="hero" style={{minHeight:250}}><div className="motif" aria-hidden/><div className="hero-content stack"><Badge l={l} status={status}/><h1>{title(event,l)}</h1><div className="meta-item"><CalendarDays size={19}/><span>{start}</span></div>
      {available&&!ticket&&mode!=='register'&&mode!=='recover'&&<div className="actions"><Link className="btn primary" href={`${href(`${path}?mode=register`,l)}#registration`}><Ticket size={18}/>{tr(l,'اضغط للتسجيل','Click to register')}</Link></div>}
    </div></section>
    <section className="section cols"><div className="flow">
      {ticket?<article className="card stack ticket"><Notice tone="success">{tr(l,'تذكرتك الشخصية جاهزة','Your personal ticket is ready')}</Notice><h2><bdi>{ticket.name}</bdi></h2><img className="ticket-qr" width="275" height="275" src={await QRCode.toDataURL(ticket.qr,{width:460,margin:4,errorCorrectionLevel:'M'})} alt={tr(l,'رمز تذكرتك الشخصية','Personal ticket QR code')}/>
        <p>{title(event,l)} · {start} · {event.campus} · {event.room}</p><p>{tr(l,'أبرز بطاقتك الجامعية عند طاولة التسجيل. يمكنك حفظ صورة لتذكرتك.','Bring your university ID to the registration desk. You can save a screenshot of this ticket.')}</p>
        <a className="btn primary" href={href(`/api/student/ticket/${event.slug}`,l)} download><Download size={18}/>{tr(l,'تنزيل التذكرة','Download ticket')}</a></article>:
        mode==='recover'||(mode==='register'&&available)?<StudentForm key={`${slug}-${mode}`} l={l} slug={slug} mode={mode}/>:
        <article className="card stack"><h2>{tr(l,'التسجيل والتذاكر','Registration and tickets')}</h2>{mode==='ticket'&&<Notice>{tr(l,'انتهت صلاحية عرض التذكرة. يمكنك استعادتها عبر بريدك الجامعي.','Ticket access has expired. You can recover it with your university email.')}</Notice>}
          {status==='scheduled'&&event.opens_at&&<p>{tr(l,'موعد فتح التسجيل','Registration opens')} · {formatWhen(l,event.opens_at)}</p>}
          <Link className="btn" href={href(`${path}?mode=recover`,l)}>{tr(l,'استعادة تذكرتي','Recover my ticket')}</Link></article>}
      <article className="card stack"><h2>{tr(l,'الحضور والشهادة','Attendance and certificate')}</h2><div className="meta-item"><IdCard size={21}/><p>{notice}</p></div></article>
    </div><article className="card stack"><h2>{tr(l,'تفاصيل الفعالية','Event details')}</h2><div className="meta-item"><Clock size={18}/><span>{start}{end?` – ${end}`:''}<br/><small>{tr(l,'بتوقيت الكويت','Kuwait time')}</small></span></div><div className="meta-item"><MapPin size={18}/><span>{event.campus}<br/>{event.room}</span></div>{speaker&&<div className="meta-item"><UserRound size={18}/><span>{speaker}</span></div>}{description&&<p style={{whiteSpace:'pre-wrap'}}>{description}</p>}</article></section>
  </Shell>;
}
