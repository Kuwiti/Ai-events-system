import { redirect } from 'next/navigation';
import { Admin } from '@/components/admin';
import { Shell } from '@/components/shared';
import { asLocale, href } from '@/components/ui';
import { staffSession } from '@/lib/server';
export const dynamic='force-dynamic';
export default async function AdminPage({searchParams}:{searchParams:Promise<{lang?:string}>}) {
  const l=asLocale((await searchParams).lang),staff=await staffSession();
  if(!staff)redirect(href('/staff',l));
  if(staff.role!=='admin')redirect(href('/desk?notice=desk-only',l));
  return <Shell l={l} path="/admin" staff={{email:staff.email,role:staff.role}}><Admin l={l}/></Shell>;
}
