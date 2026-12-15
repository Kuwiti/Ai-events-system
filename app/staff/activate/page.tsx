import { StaffActivation } from '@/components/login';
import { Shell } from '@/components/shared';
import { asLocale } from '@/components/ui';
export default async function ActivatePage({searchParams}:{searchParams:Promise<{lang?:string;flow?:string}>}) {
  const {lang,flow}=await searchParams;
  const l=asLocale(lang);
  const path=flow==='invite'||flow==='recovery'?`/staff/activate?flow=${flow}`:'/staff/activate';
  return <Shell l={l} path={path}><StaffActivation l={l}/></Shell>;
}
