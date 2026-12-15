'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { MailCheck, Ticket } from 'lucide-react';
import { Notice } from './shared';
import { api, errorText, href, tr, type Locale } from './ui';

export function StudentForm({l,slug,mode}:{l:Locale;slug:string;mode:'register'|'recover'}) {
  const router=useRouter();
  const [name,setName]=useState(''),[studentId,setStudentId]=useState(''),[email,setEmail]=useState(''),[code,setCode]=useState('');
  const [challenge,setChallenge]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[sent,setSent]=useState(false);
  const recovering=mode==='recover';
  async function send() {
    const response=await api<{challenge:string}>('/api/student/begin',{purpose:mode,slug,name,studentId,email,lang:l});
    setChallenge(response.challenge);setCode('');setSent(true);
  }
  async function act(e:FormEvent) {
    e.preventDefault();if(busy)return;setBusy(true);setError('');
    try {
      if(!challenge) await send();
      else {
        const verified=await api<{slug:string;lang:Locale}>('/api/student/verify',{challenge,code});
        router.replace(href(`/events/${verified.slug}?mode=ticket`,verified.lang));router.refresh();
      }
    } catch(error){setError(errorText(l,error));}
    finally{setBusy(false);}
  }
  return <form id={recovering?undefined:'registration'} className="card stack" onSubmit={act}>
    <div className="compact-stack"><span className="tile-icon" style={{width:44}}>{challenge?<MailCheck size={23}/>:<Ticket size={23}/>}</span><h2>{challenge?tr(l,'أكد بريدك الجامعي','Verify your university email'):recovering?tr(l,'استعادة تذكرتي','Recover my ticket'):tr(l,'التسجيل في الفعالية','Register for the event')}</h2></div>
    {!challenge?<>
      {!recovering&&<><label className="field">{tr(l,'الاسم الكامل كما سيظهر في الشهادة','Full name as it should appear on the certificate')}<input name="name" autoComplete="name" dir="auto" minLength={2} maxLength={160} value={name} onChange={e=>setName(e.target.value)} required/></label>
        <div className="preview-name" aria-live="polite"><small>{tr(l,'معاينة الاسم على الشهادة','Certificate name preview')}</small><p><bdi>{name||tr(l,'اسمك الكامل','Your full name')}</bdi></p></div>
        <label className="field">{tr(l,'الرقم الجامعي','University student ID')}<input name="studentId" dir="ltr" autoCapitalize="none" autoComplete="off" maxLength={48} value={studentId} onChange={e=>setStudentId(e.target.value)} required/></label></>}
      <label className="field">{tr(l,'البريد الجامعي','University email')}<input name="email" dir="ltr" type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label>
    </>:<>
      <Notice>{recovering?tr(l,'إذا كان البريد مرتبطًا بتسجيل مؤكد، فسيصلك رمز الاستعادة.','If the address belongs to a confirmed registration, you’ll receive a recovery code.'):tr(l,'تحقق من بريدك الجامعي للعثور على الرمز. الرمز صالح لمدة 10 دقائق.','Check your university email for a code. It expires in 10 minutes.')}</Notice>
      <label className="field">{tr(l,'رمز من 6 أرقام','Six-digit code')}<input name="code" dir="ltr" autoComplete="one-time-code" inputMode="numeric" minLength={6} maxLength={6} value={code} onChange={e=>{setCode(e.target.value);setSent(false);}} required/></label>
    </>}
    {error&&<Notice tone="error">{error}</Notice>}
    <button type="submit" className="btn primary" disabled={busy}>{busy?tr(l,'جارٍ المعالجة…','Please wait…'):challenge?tr(l,'تأكيد الرمز','Verify code'):tr(l,'إرسال رمز التأكيد','Send verification code')}</button>
    {challenge&&<div className="actions"><button className="btn" type="button" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{await send();}catch(error){setError(errorText(l,error));}finally{setBusy(false);}}}>{tr(l,'إعادة إرسال الرمز','Resend code')}</button>
      <button className="btn" type="button" disabled={busy} onClick={()=>{setChallenge('');setError('');setCode('');setSent(false);}}>{tr(l,'تعديل البريد','Edit email')}</button></div>}
    {challenge&&sent&&<span className="small muted" aria-live="polite">{tr(l,'تحقق أيضًا من مجلد الرسائل غير المرغوب فيها.','Check your spam folder as well.')}</span>}
  </form>;
}

export function EmailChangeForm({l,challenge}:{l:Locale;challenge:string}) {
  const router=useRouter();
  const [code,setCode]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  return <form className="card narrow stack" onSubmit={async e=>{
    e.preventDefault();if(busy)return;setBusy(true);setError('');
    try {const result=await api<{slug:string;lang:Locale}>('/api/student/verify',{challenge,code});router.replace(href(`/events/${result.slug}?mode=ticket`,result.lang));router.refresh();}
    catch(error){setError(errorText(l,error));}finally{setBusy(false);}
  }}><h2>{tr(l,'تأكيد البريد الجامعي الجديد','Verify your new university email')}</h2>
    <label className="field">{tr(l,'الرمز المرسل إلى بريدك الجديد','Code sent to your new email')}<input dir="ltr" inputMode="numeric" autoComplete="one-time-code" minLength={6} maxLength={6} required value={code} onChange={e=>setCode(e.target.value)}/></label>
    {error&&<Notice tone="error">{error}</Notice>}<button className="btn primary" disabled={busy||!challenge}>{tr(l,'تأكيد البريد','Verify email')}</button>
  </form>;
}
