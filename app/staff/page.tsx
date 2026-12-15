import { redirect } from 'next/navigation';
import { staffAuthReady, staffSession } from '@/lib/server';
import { Login } from '@/components/login';
import { Notice, Shell } from '@/components/shared';
import { asLocale, href, tr } from '@/components/ui';

export const dynamic='force-dynamic';
export default async function StaffPage({searchParams}:{searchParams:Promise<{lang?:string}>}) {
  const l=asLocale((await searchParams).lang);
  if(!staffAuthReady())return <Shell l={l} path="/staff"><div className="narrow card stack"><h2>{tr(l,'دخول فريق التنظيم','Staff sign-in')}</h2><Notice>{tr(l,'سيُتاح دخول فريق التنظيم بعد اكتمال إعداد الحسابات.','Staff sign-in will become available once account setup is complete.')}</Notice></div></Shell>;
  const staff=await staffSession();
  if(staff) redirect(href(staff.role==='admin'?'/admin':'/desk',l));
  return <Shell l={l} path="/staff"><Login l={l}/></Shell>;
}
