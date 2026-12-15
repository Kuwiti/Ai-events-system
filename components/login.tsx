'use client';
import { useEffect, useState } from 'react';
import { LockKeyhole } from 'lucide-react';
import { api, errorText, href, tr, type Locale } from './ui';
import { Notice } from './shared';
export function Login({l}:{l:Locale}) {
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  return <form className="narrow card stack" onSubmit={async event=>{
    event.preventDefault();if(busy)return;
    setBusy(true);setMessage('');
    const data=new FormData(event.currentTarget);
    try { const result=await api<{role:string}>('/api/staff/login',{email:data.get('email'),password:data.get('password')});location.assign(href(result.role==='admin'?'/admin':'/desk',l)); }
    catch(error){setMessage(errorText(l,error));setBusy(false);}
  }}><div className="tile-icon" style={{width:46}}><LockKeyhole size={23}/></div><h2>{tr(l,'دخول فريق التنظيم','Staff sign-in')}</h2><p>{tr(l,'استخدم حساب فريق التنظيم المدعو.','Use your invited staff account.')}</p>
    <label className="field">{tr(l,'البريد الإلكتروني','Email')}<input name="email" dir="ltr" type="email" autoComplete="username" required/></label>
    <label className="field">{tr(l,'كلمة المرور','Password')}<input name="password" dir="ltr" type="password" autoComplete="current-password" required/></label>
    {message&&<Notice tone="error">{message}</Notice>}<button className="btn primary" disabled={busy}>{busy?tr(l,'جارٍ الدخول…','Signing in…'):tr(l,'دخول','Sign in')}</button>
  </form>;
}

export function StaffActivation({l}:{l:Locale}) {
  const [access,setAccess]=useState(''),[tokenHash,setTokenHash]=useState(''),[type,setType]=useState(''),[ready,setReady]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false),[done,setDone]=useState(false);
  useEffect(()=>{
    const params=new URLSearchParams(location.hash.slice(1));
    const flow=params.get('type')||new URLSearchParams(location.search).get('flow');
    if(flow==='invite'||flow==='recovery') {
      setType(flow);
      if(params.has('access_token'))setAccess(params.get('access_token')||'');
      if(params.has('token_hash'))setTokenHash(params.get('token_hash')||'');
    }
    if(params.has('error')||params.has('error_code'))setError(tr(l,'انتهت صلاحية الرابط أو استُخدم. اطلب رابط إعداد جديدًا من مسؤول الفعالية.','This link expired or was already used. Ask the event owner for a new setup email.'));
    if(location.hash)history.replaceState(null,'',`${location.pathname}${location.search}`);
    setReady(true);
  },[l]);
  const useCode=!!type&&!access&&!tokenHash;
  return <div className="narrow card stack"><h2>{tr(l,'تعيين كلمة مرور فريق التنظيم','Set your staff password')}</h2>
    {error&&<Notice tone="error">{error}</Notice>}
    {done?<><Notice tone="success">{tr(l,'تم تعيين كلمة المرور. تابع إلى تسجيل الدخول.','Password set. Continue to staff sign-in.')}</Notice><a className="btn primary" href={href('/staff',l)}>{tr(l,'دخول فريق التنظيم','Staff sign-in')}</a></>:
      ready&&(!access&&!type?<Notice tone="warn">{tr(l,'افتح رابط الدعوة أو استعادة كلمة المرور من بريدك.','Open the invitation or password recovery link from your email.')}</Notice>:<form className="stack" onSubmit={async e=>{
        e.preventDefault();if(busy)return;setBusy(true);setError('');const form=new FormData(e.currentTarget);
        if(form.get('password')!==form.get('again')){setError(tr(l,'كلمتا المرور غير متطابقتين.','Passwords do not match.'));setBusy(false);return;}
        const proof=access?{access}:tokenHash?{tokenHash,type}:{email:form.get('email'),code:form.get('code'),type};
        try {await api('/api/staff/activate',{...proof,password:form.get('password')});setDone(true);setAccess('');setTokenHash('');}
        catch(error){setError(errorText(l,error));}finally{setBusy(false);}
      }}>
      {useCode&&<><label className="field">{tr(l,'البريد المدعو','Invited email')}<input name="email" type="email" autoComplete="email" dir="ltr" required/></label><label className="field">{tr(l,'الرمز من رسالة البريد','Code from your email')}<input name="code" inputMode="numeric" autoComplete="one-time-code" dir="ltr" minLength={6} maxLength={10} required/></label></>}
      <label className="field">{tr(l,'كلمة مرور جديدة (14 حرفًا على الأقل)','New password (at least 14 characters)')}<input name="password" type="password" dir="ltr" autoComplete="new-password" minLength={14} maxLength={72} required/></label>
      <label className="field">{tr(l,'أعد كتابة كلمة المرور','Repeat password')}<input name="again" type="password" dir="ltr" autoComplete="new-password" minLength={14} maxLength={72} required/></label>
      <button className="btn primary" disabled={busy}>{tr(l,'حفظ كلمة المرور','Set password')}</button>
      {tokenHash&&<button type="button" className="btn" disabled={busy} onClick={()=>{setTokenHash('');setError('');}}>{tr(l,'استخدم رمز البريد','Use the email code')}</button>}
    </form>)}
  </div>;
}
