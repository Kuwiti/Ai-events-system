import Link from 'next/link';
import { CalendarDays, MapPin } from 'lucide-react';
import { publicEvents } from '@/lib/events';
import { Badge, Notice, Shell } from '@/components/shared';
import { asLocale, formatWhen, href, tr } from '@/components/ui';

export const dynamic='force-dynamic';
export default async function Home({searchParams}:{searchParams:Promise<{lang?:string}>}) {
  const l=asLocale((await searchParams).lang);
  const events=process.env.DATABASE_URL ? await publicEvents().catch(()=>null) : [];
  return <Shell l={l} path="/"><section className="home-hero"><div className="hero-content">
    <div className="kicker"><span className="club-dot"/>{tr(l,'فعاليات الطلبة','Student Events')}</div>
    <h1>{tr(l,'فعاليات نادي','AI CLUB')}<br/><span>{tr(l,'الذكاء الاصطناعي','Events')}</span></h1>
    <p>{tr(l,'سجّل في فعاليات النادي ببريدك الجامعي واستلم تذكرتك قبل الحضور.','Register for club events with your university email and get your ticket before you arrive.')}</p>
    <a className="btn primary" href="#events"><CalendarDays size={18}/>{tr(l,'عرض الفعاليات','Browse events')}</a>
  </div><div className="club-art" aria-hidden="true"><div className="club-orbit"><i/><i/><i/><i/></div><img src="/brand/event.svg" width="356" height="311" alt=""/></div></section><section className="section" id="events" aria-labelledby="events-title"><div className="section-head"><h2 id="events-title">{tr(l,'فعاليات النادي','Club events')}</h2></div>
    {events===null?<Notice tone="error">{tr(l,'تعذّر تحميل الفعاليات. حدّث الصفحة للمحاولة مجددًا.','Couldn’t load events. Refresh to try again.')}</Notice>:events.length?<div className="event-grid">{events.map(event=>{
      const path=`/events/${event.slug}`;
      return <article className="card event-card" key={event.slug}>
        <Link className="event-card-details" href={href(path,l)}><Badge l={l} status={event.state}/><h3>{tr(l,event.title_ar||event.title_en,event.title_en||event.title_ar)}</h3><div className="meta-item"><CalendarDays size={18}/><span>{formatWhen(l,event.starts_at||event.event_day,!!event.starts_at)}</span></div><div className="meta-item"><MapPin size={18}/><span>{event.campus} · {event.room}</span></div></Link>
        {event.state==='open'&&<Link className="btn primary" href={`${href(`${path}?mode=register`,l)}#registration`}>{tr(l,'اضغط للتسجيل','Click to register')}</Link>}
      </article>;
    })}</div>:<div className="card empty"><span className="tile-icon"><CalendarDays size={24}/></span><div><h3>{tr(l,'لا توجد فعاليات منشورة حاليًا','No events are published yet')}</h3><p>{tr(l,'ستظهر الفعاليات هنا عند نشرها.','Published events will appear here.')}</p></div></div>}
  </section></Shell>;
}
