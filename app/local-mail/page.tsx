import { notFound, redirect } from 'next/navigation';
import { Badge, Shell } from '@/components/shared';
import { asLocale, href, tr } from '@/components/ui';
import { db, decrypt, local, staffSession } from '@/lib/server';
import type { Mail } from '@/lib/mail';
export const dynamic='force-dynamic';
export default async function LocalMailbox({searchParams}:{searchParams:Promise<{lang?:string}>}) {
  if(!local()) notFound();
  const l=asLocale((await searchParams).lang),staff=await staffSession();
  if(!staff)redirect(href('/staff',l));
  if(staff.role!=='admin')notFound();
  const {rows}=await db().query(`SELECT m.message,j.kind,j.state,j.created_at FROM club.local_mail m JOIN club.jobs j ON j.id=m.job_id ORDER BY j.created_at DESC LIMIT 40`);
  return <Shell l={l} path="/local-mail" staff={{email:staff.email,role:staff.role}}><div className="flow narrow"><h1>{tr(l,'بريد الاختبار المحلي','Local test mailbox')}</h1><p>{tr(l,'الرسائل ملتقطة داخل قاعدة الاختبار المحلية.','Messages are captured inside the local test database.')}</p>
    {rows.map((row,index)=>{const mail=decrypt<Mail>(row.message);return <article className="card stack" key={index}><Badge l={l} status={row.state}/><h3>{mail.subject}</h3><p><bdi>{mail.to}</bdi> · {row.kind}</p><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}} dir="auto">{mail.text}</p></article>;})}</div></Shell>;
}
