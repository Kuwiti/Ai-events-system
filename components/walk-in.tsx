'use client';

import { useState } from 'react';
import { Notice } from './shared';
import { display, tr, type Locale } from './ui';

export type WalkInFeedback={text:string;tone:'error'|'success'|'warn'};
type WalkInInput={name:string;studentId:string;email:string;lang:Locale;ack:boolean};

export function WalkInForm({l,allowed,busy,submit}:{l:Locale;allowed:boolean;busy:boolean;
  submit:(input:WalkInInput,report:(feedback:WalkInFeedback|null)=>void)=>Promise<boolean>}) {
  const [feedback,setFeedback]=useState<WalkInFeedback|null>(null);
  const success=tr(l,'تم تسجيل الطالب وتأكيد دخوله.','Student registered and entry confirmed.');
  return <details className="card"><summary>{tr(l,'إضافة طالب وتأكيد دخوله','Add walk-in and confirm entry')}</summary>
    {!allowed?<Notice tone="warn">{display(l,'walk_in_checkpoint')}</Notice>:<form className="stack" onSubmit={async submission=>{
      submission.preventDefault();
      if(busy)return;
      const form=submission.currentTarget,fields=new FormData(form);
      const input={name:String(fields.get('name')??''),studentId:String(fields.get('studentId')??''),email:String(fields.get('email')??''),lang:l,ack:fields.has('ack')};
      if(await submit(input,result=>setFeedback(result?.tone==='success'?{tone:'success',text:success}:result)))form.reset();
    }}>
      <p>{tr(l,'لا يُرسل رمز أو تذكرة عند الدخول اليدوي. يمكن للطالب تأكيد بريده لاحقًا من صفحة استعادة التذكرة.','Walk-ins need no code or ticket at the door. Students can verify their email later through Recover my ticket.')}</p>
      <div className="fields">
        <label className="field">{tr(l,'الاسم الكامل','Full name')}<input name="name" dir="auto" minLength={2} maxLength={160} required/></label>
        <label className="field">{tr(l,'الرقم الجامعي','University student ID')}<input name="studentId" dir="ltr" maxLength={48} required/></label>
        <label className="field">{tr(l,'البريد الجامعي','University email')}<input name="email" dir="ltr" type="email" maxLength={254} required/></label>
      </div>
      <label className="check"><input type="checkbox" name="ack" required/>{tr(l,'طابقت الرقم والصورة على البطاقة الجامعية مع الطالب أمامي.','I checked the university ID number and photo against the student in front of me.')}</label>
      <button className="btn primary" disabled={busy}>{tr(l,'تسجيل الطالب وتأكيد الدخول','Register and confirm entry')}</button>
      {feedback&&<Notice tone={feedback.tone}>{feedback.text}</Notice>}
    </form>}
  </details>;
}
