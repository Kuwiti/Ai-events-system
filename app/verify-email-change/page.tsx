import { Shell } from '@/components/shared';
import { EmailChangeForm } from '@/components/student';
import { asLocale } from '@/components/ui';
export default async function VerifyEmailChange({searchParams}:{searchParams:Promise<{lang?:string;request?:string}>}) {
  const {lang,request}=await searchParams,l=asLocale(lang);
  return <Shell l={l} path={`/verify-email-change?request=${encodeURIComponent(request||'')}`}><EmailChangeForm l={l} challenge={request||''}/></Shell>;
}
