import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Desk } from '@/components/desk';
import { Notice, Shell } from '@/components/shared';
import { asLocale, href, tr } from '@/components/ui';
import { deskEvents } from '@/lib/events';
import { staffSession } from '@/lib/server';
export const dynamic='force-dynamic';
export default async function DeskPage({searchParams}:{searchParams:Promise<{lang?:string;notice?:string}>}) {
  const {lang,notice}=await searchParams,l=asLocale(lang),staff=await staffSession();
  if(!staff)redirect(href('/staff',l));
  return <Shell l={l} path="/desk" staff={{email:staff.email,role:staff.role}}>
    {staff.role==='admin'&&<Link className="breadcrumbs" href={href('/admin',l)}>{tr(l,'إدارة الفعاليات','Event management')}</Link>}
    {staff.role==='organizer'&&notice==='desk-only'&&<div className="narrow"><Notice tone="warn">{tr(l,'يتيح لك حساب المنظّم استخدام طاولة التسجيل للفعاليات المسندة إليك فقط.','Your organizer account can use the registration desk for assigned events only.')}</Notice></div>}
    <Desk l={l} events={await deskEvents(staff)}/>
  </Shell>;
}
