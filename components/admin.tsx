'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { CalendarDays, Download, FileBadge2, Plus, ScanLine } from 'lucide-react';
import { Badge, Notice } from './shared';
import { api, display, errorText, formatWhen, href, tr, type Locale } from './ui';
import { WalkInForm, type WalkInFeedback } from './walk-in';
import type { adminData } from '@/lib/admin';
import type { Event } from '@/lib/events';
import type { Layout } from '@/lib/pdf';

type Data=Awaited<ReturnType<typeof adminData>>;
type Summary=Event&{status:string;missing:string[]};
type Tab='setup'|'organizers'|'people'|'certificates'|'import'|'activity';
type Feedback=WalkInFeedback;
type Action=(endpoint:string,payload:unknown,report?:(feedback:Feedback|null)=>void)=>Promise<boolean>;
const localToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuwait',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const utcToInput=(raw:string|Date|null|undefined)=>raw?new Date(new Date(raw).getTime()+3*3600000).toISOString().slice(0,16):'';
const defaults:Layout={x:.5,y:.52,size:58,align:'center',font:'sans',color:'#132a41',eventTitle:false,date:false,number:false};
const pathFor=(key:string,id:string)=>`/api/admin/${key}/${id}`;
const titleFor=(l:Locale,e:Pick<Event,'title_ar'|'title_en'|'slug'>)=>tr(l,e.title_ar||e.title_en,e.title_en||e.title_ar)||e.slug;

function Field({label,children,className=''}:{label:string;children:ReactNode;className?:string}) {return <label className={`field ${className}`}>{label}{children}</label>;}
function Table({heads,rows,empty}:{heads:string[];rows:ReactNode[][];empty:string}) {
  return rows.length?<div className="table-wrap" tabIndex={0}><table><thead><tr>{heads.map((head,i)=><th key={i} scope="col">{head}</th>)}</tr></thead><tbody>{rows.map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j}>{cell}</td>)}</tr>)}</tbody></table></div>:<p>{empty}</p>;
}

function EventSettings({l,data,busy,act}:{l:Locale;data:Data|null;busy:boolean;act:Action}) {
  const e=data?.event;
  const [duplicate,setDuplicate]=useState('');
  const [editing,setEditing]=useState(false);
  const textFields=[['slug','رابط الفعالية','Event slug'],['title_ar','العنوان بالعربية','Title in Arabic'],['title_en','العنوان بالإنجليزية','Title in English'],['speaker_ar','المتحدث بالعربية','Speaker in Arabic'],['speaker_en','المتحدث بالإنجليزية','Speaker in English'],['campus','الحرم الجامعي','Campus'],['room','القاعة','Room']] as const;
  const times=[['starts_at','بداية الفعالية','Event starts'],['ends_at','نهاية الفعالية','Event ends'],['opens_at','فتح التسجيل تلقائيًا','Scheduled registration opens'],['closes_at','إغلاق التسجيل تلقائيًا','Scheduled registration closes']] as const;
  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();const form=new FormData(event.currentTarget);
    const values=Object.fromEntries([...form].map(([key,value])=>[key,String(value)]));
    const payload={...values,...Object.fromEntries(times.map(([key])=>[key,values[key]||null])),slug:values.slug||e?.slug,planned_open_day:values.planned_open_day||null,domains:values.domains.toLowerCase().split(/[\s,،]+/).filter(Boolean),capacity:values.capacity?Number(values.capacity):null};
    if(await act(e?pathFor('save',e.id):'/api/admin/create',payload))setEditing(false);
  }
  return <div className="flow">
    {e&&<div className="card stack"><div className="row-between"><h2>{tr(l,'حالة الفعالية','Event status')}</h2><Badge l={l} status={e.status}/></div>
      {(e.missing.length>0||(!data!.mailReady&&!data!.local))&&<Notice tone="warn"><b>{tr(l,'مطلوب قبل فتح التسجيل','Required before registration opens')}</b><p>{[...e.missing,...(!data!.mailReady&&!data!.local?['email_sender']:[])].map(key=>display(l,key)).join(' · ')}</p></Notice>}
      {e.planned_open_day&&<p>{tr(l,'اليوم المخطط لفتح التسجيل','Planned registration opening day')} · {formatWhen(l,e.planned_open_day,false)}</p>}
      {(!e.speaker_ar&&!e.speaker_en)&&<p className="small">{tr(l,'لم يُضف اسم المتحدث. هذا الحقل اختياري.','Speaker details are empty. This field is optional.')}</p>}
      <div className="actions">{e.state!=='completed'&&<><button className="btn primary" disabled={busy||editing} onClick={()=>act(pathFor('action',e.id),{action:'open'})}>{tr(l,'فتح التسجيل الآن','Open registration now')}</button><button className="btn" disabled={busy||editing||!e.opens_at} onClick={()=>act(pathFor('action',e.id),{action:'schedule'})}>{tr(l,'جدولة الفتح','Schedule opening')}</button></>}
        {e.state!=='draft'&&e.state!=='completed'&&<><button className="btn" disabled={busy} onClick={()=>act(pathFor('action',e.id),{action:'close'})}>{tr(l,'إغلاق التسجيل','Close registration')}</button><button className="btn" disabled={busy} onClick={()=>{if(confirm(tr(l,'هل انتهت المحاضرة ويمكن إغلاق نقاط التحقق؟','Has the lecture finished so all checkpoints can close?')))void act(pathFor('action',e.id),{action:'complete'});}}>{tr(l,'إكمال الفعالية','Complete event')}</button></>}
        {e.state!=='draft'&&<Link className="btn" href={href(`/events/${e.slug}`,l)}>{tr(l,'الصفحة العامة','Public event page')}</Link>}
      </div>
      {e.state!=='draft'&&e.state!=='completed'&&<div className="actions">{(['entry','exit'] as const).filter(point=>e.policy===point||e.policy==='both').map(point=>{const open=point==='entry'?e.entry_open:e.exit_open;return <button key={point} className="btn" disabled={busy} onClick={()=>act(pathFor('action',e.id),{action:point,open:!open})}>{open?tr(l,'إغلاق','Close'):tr(l,'فتح','Open')} · {display(l,point)}</button>;})}</div>}
      <details><summary>{tr(l,'نسخ الفعالية كمسودة','Duplicate as draft')}</summary><form className="actions" onSubmit={event=>{event.preventDefault();void act(pathFor('action',e.id),{action:'duplicate',slug:duplicate});}}><Field label={tr(l,'رابط المسودة الجديدة','New draft slug')}><input dir="ltr" value={duplicate} onChange={event=>setDuplicate(event.target.value)} pattern="[a-z0-9]+(-[a-z0-9]+)*" minLength={3} required/></Field><button className="btn" disabled={busy}>{tr(l,'نسخ','Duplicate')}</button></form></details>
    </div>}
    <form className="card stack" onSubmit={save} onChange={()=>setEditing(true)}><h2>{e?tr(l,'إعدادات الفعالية','Event settings'):tr(l,'فعالية جديدة','New event')}</h2><p>{tr(l,'جميع الأوقات بتوقيت الكويت. اترك وقت الفتح فارغًا إذا أردت فتح التسجيل يدويًا.','All times are Kuwait time. Leave the opening time blank to open registration manually.')}</p>
      <div className="fields">{textFields.map(([key,ar,en])=><Field key={key} label={tr(l,ar,en)}><input name={key} dir={key==='slug'?'ltr':'auto'} readOnly={key==='slug'&&!!e&&e.state!=='draft'} required={key==='slug'} maxLength={key==='slug'?90:240} defaultValue={e?.[key]||''}/></Field>)}
        <Field label={tr(l,'تاريخ الفعالية','Event date')}><input name="event_day" dir="ltr" type="date" required defaultValue={e?.event_day||localToday()}/></Field>
        <Field label={tr(l,'اليوم المخطط لفتح التسجيل','Planned registration opening day')}><input name="planned_open_day" dir="ltr" type="date" defaultValue={e?.planned_open_day||''}/></Field>
        {times.map(([key,ar,en])=><Field key={key} label={tr(l,ar,en)}><input name={key} dir="ltr" type="datetime-local" defaultValue={utcToInput(e?.[key])}/></Field>)}
        <Field label={tr(l,'نطاقات البريد الجامعي المسموح بها','Allowed university email domains')}><input name="domains" dir="ltr" placeholder={tr(l,'افصل النطاقات بفواصل','Separate domains with commas')} defaultValue={e?.domains.join(', ')||''}/></Field>
        <Field label={tr(l,'صيغة الرقم الجامعي','Student ID format')}><input name="id_pattern" dir="ltr" required defaultValue={e?.id_pattern||'[0-9]{1,24}'}/><small className="muted" dir="ltr">[0-9]&#123;8&#125; · [A-Z]&#123;2&#125;-[0-9]&#123;6&#125;</small></Field>
        <Field label={tr(l,'سعة الفعالية (اختياري)','Capacity (optional)')}><input name="capacity" dir="ltr" type="number" min={1} max={100000} defaultValue={e?.capacity??''}/></Field>
        <Field label={tr(l,'سياسة الحضور','Attendance policy')}><select name="policy" defaultValue={e?.policy||'entry'}>{['entry','exit','both'].map(point=><option key={point} value={point}>{display(l,point)}</option>)}</select></Field>
        <Field label={tr(l,'الوصف بالعربية','Description in Arabic')}><textarea name="description_ar" dir="rtl" maxLength={4000} defaultValue={e?.description_ar||''}/></Field><Field label={tr(l,'الوصف بالإنجليزية','Description in English')}><textarea name="description_en" dir="ltr" maxLength={4000} defaultValue={e?.description_en||''}/></Field>
      </div><button className="btn primary" disabled={busy}>{e?tr(l,'حفظ الإعدادات','Save settings'):tr(l,'إنشاء مسودة','Create draft')}</button>
    </form>
  </div>;
}

function Organizers({l,data,busy,act}:{l:Locale;data:Data;busy:boolean;act:Action}) {
  const {event,organizers}=data;
  async function invite(submission:FormEvent<HTMLFormElement>) {
    submission.preventDefault();
    const form=submission.currentTarget;
    const email=new FormData(form).get('email');
    if(await act(pathFor('organizer-invite',event.id),{email})) form.reset();
  }
  return <section className="card stack">
    <h2>{tr(l,'فريق التنظيم','Organizers')}</h2>
    <p>{tr(l,'يمكن للمنظمين العمل على طاولة التسجيل للفعاليات المسندة إليهم.','Organizers can run the registration desk for their assigned events.')}</p>
    <form className="actions" onSubmit={invite}>
      <Field label={tr(l,'بريد المنظم','Organizer email')}><input name="email" type="email" dir="ltr" maxLength={254} required/></Field>
      <button className="btn primary" disabled={busy||data.local}>{tr(l,'دعوة وإسناد الفعالية','Invite and assign')}</button>
    </form>
    <Table heads={[tr(l,'البريد','Email'),tr(l,'الوصول','Access')]} empty={tr(l,'لا توجد حسابات تنظيم بعد.','No organizer accounts yet.')} rows={organizers.map(person=>[
      <bdi key="mail">{person.email}</bdi>,
      <div key="access" className="actions">
        <button className="btn" disabled={busy} onClick={()=>act(pathFor('assign',event.id),{staff:person.id,assigned:!person.assigned})}>{person.assigned?tr(l,'إلغاء الإسناد','Revoke assignment'):tr(l,'إسناد الفعالية','Assign event')}</button>
        {person.assigned&&<button className="btn" disabled={busy} onClick={()=>act(pathFor('walk-in-access',event.id),{staff:person.id,allowed:!person.can_walk_in})}>{person.can_walk_in?tr(l,'إلغاء صلاحية Walk-in','Revoke walk-in access'):tr(l,'السماح بإضافة Walk-in','Allow walk-ins')}</button>}
        {person.assigned&&<button className="btn" disabled={busy||data.local} onClick={()=>act(pathFor('organizer-setup',event.id),{id:person.id})}>{tr(l,'إرسال رابط إعداد جديد','Send new setup email')}</button>}
        <button className="btn" disabled={busy} onClick={()=>{
          if(confirm(tr(l,`إلغاء وصول ${person.email} إلى جميع الفعاليات؟`,`Revoke ${person.email}’s access to all events?`))) void act(pathFor('organizer-deactivate',event.id),{id:person.id});
        }}>{tr(l,'إلغاء الوصول بالكامل','Revoke all access')}</button>
      </div>,
    ])}/>
  </section>;
}

function People({l,data,busy,act}:{l:Locale;data:Data;busy:boolean;act:Action}) {
  const [selected,setSelected]=useState(''),[search,setSearch]=useState('');
  const e=data.event;
  const student=data.registrations.find(row=>row.id===selected);
  const matches=data.registrations.filter(row=>`${row.name} ${row.student_id} ${row.email}`.toLowerCase().includes(search.trim().toLowerCase()));
  const canAddWalkIn=e.state!=='draft'&&e.state!=='completed'&&e.policy!=='exit'&&e.entry_open;
  return <div className="flow"><WalkInForm l={l} allowed={canAddWalkIn} busy={busy} submit={(input,report)=>act(pathFor('walk-in',e.id),input,report)}/><section className="card stack"><div className="row-between"><h2>{tr(l,'التسجيلات والحضور','Registrations and attendance')}</h2><a className="btn" href={pathFor('export',e.id)}><Download size={17}/>CSV</a></div>
    <Field label={tr(l,'بحث في التسجيلات الأخيرة','Search recent registrations')}><input value={search} onChange={event=>setSearch(event.target.value)}/></Field>
    <Table heads={[tr(l,'الطالب','Student'),tr(l,'الرقم','ID'),tr(l,'الحضور','Attendance'),tr(l,'الإدارة','Manage')]} empty={tr(l,'لا توجد تسجيلات مطابقة.','No matching registrations.')} rows={matches.map(row=>[<div key="student"><bdi>{row.name}</bdi><br/><bdi>{row.email}</bdi>{!row.verified_at&&<div className="small">{tr(l,'البريد غير مؤكّد','Email unverified')}</div>}</div>,<bdi key="id">{row.student_id}</bdi>,row.cancelled_at?tr(l,'ملغى','Cancelled'):<div key="attendance">{row.entry&&<div>{display(l,'entry')} · {formatWhen(l,row.entry)}</div>}{row.exit&&<div>{display(l,'exit')} · {formatWhen(l,row.exit)}</div>}{!row.entry&&!row.exit&&tr(l,'بانتظار التأكيد','Pending')}<div>{row.eligible&&tr(l,'مؤهل للشهادة','Certificate eligible')}</div></div>,row.cancelled_at?null:<button className="btn" key="manage" onClick={()=>setSelected(row.id)}>{tr(l,'إدارة','Manage')}</button>])}/>
  </section>
  {student&&<section className="card stack" aria-label={tr(l,'إدارة التسجيل','Manage registration')}><div className="row-between"><h2><bdi>{student.name}</bdi></h2><button className="btn" onClick={()=>setSelected('')}>{tr(l,'إغلاق','Close')}</button></div>
    <StudentActions key={student.id} l={l} student={student} busy={busy} act={act} event={e}/>
  </section>}
  <section className="card stack"><h2>{tr(l,'تعارضات الهوية الخاصة','Private identity conflicts')}</h2>{!data.conflicts.length&&<p>{tr(l,'لا توجد تعارضات.','No conflicts.')}</p>}
    {data.conflicts.map(row=><details key={row.id}><summary><bdi>{row.student_id}</bdi> · {row.resolved_at?tr(l,'تمت المراجعة','Resolved'):tr(l,'بانتظار المراجعة','Awaiting review')}</summary><p>{tr(l,'صاحب الطلب','Claimant')} · <bdi>{row.name} · {row.email}</bdi></p><p>{tr(l,'صاحب التسجيل الحالي','Current registrant')} · <bdi>{row.existing_name} · {row.existing_email}</bdi></p>
      {!row.resolved_at&&<form className="stack" onSubmit={event=>{event.preventDefault();const form=new FormData(event.currentTarget);void act(pathFor('conflict',e.id),{...Object.fromEntries(form),id:row.id});}}><div className="fields"><Field label={tr(l,'القرار بعد التحقق الخاص','Decision after private identity review')}><select name="resolution"><option value="keep">{tr(l,'الإبقاء على التسجيل الحالي','Keep current registration')}</option><option value="replace">{tr(l,'قبول صاحب الطلب وإلغاء التسجيل السابق','Approve claimant and cancel prior registration')}</option></select></Field><Field label={tr(l,'السبب','Reason')}><input name="reason" minLength={3} maxLength={500} required/></Field></div><button className="btn" disabled={busy}>{tr(l,'حفظ قرار المراجعة','Save review decision')}</button></form>}
    </details>)}
  </section></div>;
}

function StudentActions({l,student,busy,act,event}:{l:Locale;student:Data['registrations'][number];busy:boolean;act:Action;event:Event}) {
  const [feedback,setFeedback]=useState<Feedback|null>(null);
  const [checkpoint,setCheckpoint]=useState<'entry'|'exit'>(event.policy==='exit'?'exit':'entry');
  const operation=student[checkpoint]?'void':'record';
  const exitFirst=checkpoint==='entry'&&event.policy==='both'&&!!student.entry&&!!student.exit;
  const entryFirst=checkpoint==='exit'&&event.policy==='both'&&!student.entry&&!student.exit;
  const action:Action=(url,payload)=>act(url,payload,setFeedback);
  return <>
    {student.cancelled_at?<Notice tone="success">{tr(l,'أُلغي التسجيل وأصبحت التذكرة غير صالحة.','Registration cancelled and the ticket revoked.')}</Notice>:<>
      <details><summary>{tr(l,'تصحيح الحضور','Correct attendance')}</summary><form className="stack" onSubmit={async submission=>{
        submission.preventDefault();const form=submission.currentTarget;
        if(await action(pathFor('attendance',event.id),{checkpoint,operation,reason:new FormData(form).get('reason'),registration:student.id})) form.reset();
      }}>
        <Field label={tr(l,'نقطة التحقق','Checkpoint')}><select name="checkpoint" value={checkpoint} onChange={e=>{setCheckpoint(e.target.value as 'entry'|'exit');setFeedback(null);}}>{(['entry','exit'] as const).filter(point=>event.policy===point||event.policy==='both').map(point=><option key={point} value={point}>{display(l,point)}</option>)}</select></Field>
        {exitFirst&&<Notice tone="warn">{display(l,'void_exit_first')}</Notice>}
        {entryFirst&&<Notice tone="warn">{display(l,'entry_required')}</Notice>}
        <Field label={tr(l,'سبب التصحيح','Correction reason')}><input name="reason" minLength={3} maxLength={500} required/></Field>
        <button className="btn" disabled={busy||exitFirst||entryFirst}>{operation==='void'?tr(l,'إلغاء التأكيد','Void confirmation'):tr(l,'تسجيل التأكيد','Record confirmation')}</button>
      </form></details>
      <RegistrationForm l={l} student={student} busy={busy} act={action} event={event.id}/>
    </>}
    {feedback&&<Notice tone={feedback.tone}>{feedback.text}</Notice>}
  </>;
}

function RegistrationForm({l,student,busy,act,event}:{l:Locale;student:Data['registrations'][number];busy:boolean;act:Action;event:string}) {
  const [operation,setOperation]=useState('name');
  const cancelBlock=student.certificate?'cancel_has_certificate':student.entry||student.exit?'cancel_has_attendance':null;
  return <details><summary>{tr(l,'تعديل التسجيل أو التذكرة','Edit registration or ticket')}</summary><form className="stack" onSubmit={e=>{
    e.preventDefault();if(operation==='cancel'&&(cancelBlock||!confirm(tr(l,'إلغاء هذا التسجيل وإبطال تذكرته؟','Cancel this registration and revoke its ticket?'))))return;
    const form=new FormData(e.currentTarget);void act(pathFor('registration',event),{...Object.fromEntries(form),registration:student.id});
  }}>
    <Field label={tr(l,'الإجراء','Action')}><select name="operation" aria-label={tr(l,'الإجراء','Action')} value={operation} onChange={e=>setOperation(e.target.value)}><option value="name">{tr(l,'تصحيح الاسم','Correct name')}</option><option value="email">{tr(l,'طلب تأكيد بريد جديد','Request verification of a new email')}</option><option value="replace" disabled={!student.verified_at}>{tr(l,'استبدال التذكرة وإلغاء الرمز السابق','Replace ticket and revoke old code')}</option><option value="cancel">{tr(l,'إلغاء التسجيل','Cancel registration')}</option></select></Field>
    {operation==='name'&&<Field label={tr(l,'الاسم','Name')}><input name="name" maxLength={160} defaultValue={student.name} required/></Field>}
    {operation==='email'&&<Field label={tr(l,'البريد الجديد','New email')}><input dir="ltr" name="email" type="email" required/></Field>}
    {operation==='cancel'&&cancelBlock&&<Notice tone="warn">{display(l,cancelBlock)}</Notice>}
    <Field label={tr(l,'السبب','Reason')}><input name="reason" minLength={3} maxLength={500} required/></Field><button className="btn" disabled={busy||(operation==='cancel'&&!!cancelBlock)}>{operation==='cancel'?tr(l,'إلغاء التسجيل','Cancel registration'):tr(l,'تنفيذ الإجراء','Apply action')}</button>
  </form></details>;
}

type Review={count:number;recipients:{id:string;name:string;email:string;student_id:string}[];longest?:string;reviewKey:string;canSend:boolean};
type TemplateView={layout:Layout;width:number;height:number};
function Certificates({l,data,busy,act}:{l:Locale;data:Data;busy:boolean;act:Action}) {
  const id=data.event.id;
  const [template,setTemplate]=useState<TemplateView|null>(null),[layout,setLayout]=useState<Layout>(defaults),[review,setReview]=useState<Review|null>(null),[list,setList]=useState(''),[registration,setRegistration]=useState('');
  const [pdf,setPDF]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(true),[stamp,setStamp]=useState(0);
  const [revision,setRevision]=useState('');
  const update=<K extends keyof Layout>(key:K,value:Layout[K])=>setLayout(previous=>({...previous,[key]:value}));
  useEffect(()=>{let current=true;void Promise.all([api<TemplateView|null>(pathFor('template',id)),api<Review>(pathFor('review',id))]).then(([art,receivers])=>{
    if(current){setTemplate(art);setLayout(art?.layout||defaults);setReview(receivers);setRegistration(receivers.longest||'');setLoading(false);}
  }).catch(error=>{if(current){setError(errorText(l,error));setLoading(false);}});return()=>{current=false;};},[id,l,stamp]);
  useEffect(()=>()=>{if(pdf)URL.revokeObjectURL(pdf);},[pdf]);
  async function preview(who=registration) {
    setError('');setLoading(true);setPDF('');
    try {
      const response=await fetch(`${pathFor('preview',id)}?lang=${l}${who?`&registration=${who}`:''}`,{cache:'no-store'});
      if(!response.ok) {const value=await response.json();setError(display(l,value.error));return;}
      setPDF(URL.createObjectURL(await response.blob()));
    } catch(error){setError(errorText(l,error));}finally{setLoading(false);}
  }
  const save=async(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();const form=new FormData(event.currentTarget);form.set('layout',JSON.stringify(layout));if(await act(pathFor('template',id),form)){setPDF('');setStamp(value=>value+1);}};
  const sendLabel=tr(l,`إرسال ${review?.count??0} شهادة`,`Send ${review?.count??0} certificates`);
  return <div className="flow"><section className="card stack"><div className="row-between"><h2>{tr(l,'تصميم الشهادة','Certificate artwork')}</h2><FileBadge2 color="var(--teal)"/></div>
    {!template&&!loading&&<Notice tone="warn">{tr(l,'أضف صورة الشهادة لتفعيل المعاينة والإرسال.','Upload the certificate artwork to enable preview and sending.')}</Notice>}
    {template&&<div className="art" onClick={e=>{const bounds=e.currentTarget.getBoundingClientRect();setLayout(previous=>({...previous,x:Math.min(.97,Math.max(.03,(e.clientX-bounds.left)/bounds.width)),y:Math.min(.96,Math.max(.04,(e.clientY-bounds.top)/bounds.height))}));}}><img src={`${pathFor('artwork',id)}?revision=${stamp}`} alt={tr(l,'خلفية الشهادة','Certificate background')}/><span aria-hidden style={{left:`${layout.x*100}%`,top:`${layout.y*100}%`}}/></div>}
    <form className="stack" onSubmit={save}><Field label={tr(l,'خلفية أفقية PNG أو JPG','Landscape PNG or JPG background')}><input name="image" type="file" accept="image/png,image/jpeg" required={!template}/></Field>
      <div className="fields"><Field label={tr(l,'الخط','Font')}><select value={layout.font} onChange={e=>update('font',e.target.value as Layout['font'])}><option value="sans">Noto Sans Arabic</option><option value="naskh">Noto Naskh Arabic</option></select></Field>
        <Field label={tr(l,'حجم الاسم','Name size')}><input type="number" min={12} max={112} value={layout.size} onChange={e=>update('size',Number(e.target.value))} required/></Field>
        <Field label={tr(l,'محاذاة الاسم','Name alignment')}><select value={layout.align} onChange={e=>update('align',e.target.value as Layout['align'])}><option value="center">{tr(l,'وسط','Center')}</option><option value="right">{tr(l,'يمين','Right')}</option><option value="left">{tr(l,'يسار','Left')}</option></select></Field>
        <Field label={tr(l,'لون النص','Text color')}><input type="color" value={layout.color} onChange={e=>update('color',e.target.value)}/></Field>
        <Field label={tr(l,'الموضع الأفقي (%)','Horizontal position (%)')}><input type="number" min={3} max={97} value={Math.round(layout.x*100)} onChange={e=>update('x',Number(e.target.value)/100)} required/></Field>
        <Field label={tr(l,'الموضع العمودي (%)','Vertical position (%)')}><input type="number" min={4} max={96} value={Math.round(layout.y*100)} onChange={e=>update('y',Number(e.target.value)/100)} required/></Field>
        {([['eventTitle','عنوان الفعالية','Event title'],['date','تاريخ الفعالية','Event date'],['number','رقم الشهادة','Certificate number']] as const).map(([key,ar,en])=><label className="check" key={key}><input type="checkbox" checked={layout[key]} onChange={e=>update(key,e.target.checked)}/>{tr(l,ar,en)}</label>)}
      </div><button className="btn primary" disabled={busy}>{tr(l,'حفظ التصميم','Save artwork and placement')}</button></form>
  </section>
  <section className="card stack"><h2>{tr(l,'معاينة الشهادات وقائمة المستلمين','Preview PDFs and review recipients')}</h2>
    {error&&<Notice tone="error">{error}</Notice>}
    {loading&&<p role="status">{tr(l,'جارٍ التحميل…','Loading…')}</p>}
    {review&&<><p>{tr(l,'المؤهلون الذين لم تُنشأ لهم شهادة','Eligible students without a certificate')} · <b>{review.count}</b></p>
      <Field label={tr(l,'الاسم في المعاينة','Name to preview')}><select value={registration} onChange={e=>{setRegistration(e.target.value);setPDF('');}}><option value="">{tr(l,'اسم تجريبي','Sample name')}</option>{review.recipients.map(row=><option key={row.id} value={row.id}>{row.name}{row.id===review.longest?tr(l,' · أطول اسم',' · longest name'):''}</option>)}</select></Field>
      <div className="actions"><button className="btn" disabled={loading||!template} onClick={()=>void preview()}>{tr(l,'معاينة PDF','Preview PDF')}</button><button className="btn" disabled={loading||!template||!review.longest} onClick={()=>{setRegistration(review.longest!);void preview(review.longest);}}>{tr(l,'معاينة أطول اسم','Preview longest name')}</button>
        <button className="btn" disabled={busy||!template} onClick={()=>act(pathFor('test-mail',id),{registration:registration||undefined,locale:l})}>{tr(l,'إرسال اختبار إلى بريدي الموثّق','Send test to my verified email')}</button></div>
      {pdf&&<div className="stack"><a className="btn" href={pdf} target="_blank" rel="noreferrer">{tr(l,'فتح المعاينة في تبويب جديد','Open preview in a new tab')}</a><iframe className="pdf-frame" src={pdf} title={tr(l,'معاينة شهادة PDF','Certificate PDF preview')}/></div>}
      <details><summary>{tr(l,'قائمة المستلمين','Recipient list')} ({review.count})</summary><Field label={tr(l,'تصفية المستلمين','Filter recipients')}><input value={list} onChange={e=>setList(e.target.value)}/></Field>
        <Table heads={[tr(l,'الاسم','Name'),tr(l,'البريد','Email'),tr(l,'الرقم','ID')]} empty={tr(l,'لا يوجد مستلمون.','No recipients.')} rows={review.recipients.filter(row=>`${row.name} ${row.email} ${row.student_id}`.includes(list)).map(row=>[<bdi key="n">{row.name}</bdi>,<bdi key="e">{row.email}</bdi>,<bdi key="i">{row.student_id}</bdi>])}/></details>
      {!review.canSend&&<p>{tr(l,'يتطلب الإرسال إكمال الفعالية وحفظ التصميم وإعداد البريد.','Sending requires a completed event, saved artwork, and email configuration.')}</p>}
      <button className="btn primary" disabled={busy||loading||!review.canSend||!review.count} onClick={async()=>{if(confirm(`${sendLabel}?`)&&await act(pathFor('approve',id),{count:review.count,reviewKey:review.reviewKey}))setStamp(value=>value+1);}}>{sendLabel}</button>
    </>}
  </section>
  <section className="card stack"><h2>{tr(l,'الشهادات الصادرة والتصحيحات','Issued certificates and corrections')}</h2>
    <Table heads={[tr(l,'الطالب','Student'),tr(l,'الإصدار','Issuance'),tr(l,'الإدارة','Manage')]} empty={tr(l,'لم تُعتمد شهادات بعد.','No certificates have been approved.')} rows={data.registrations.filter(row=>row.certificate).map(row=>[<bdi key="n">{row.name}</bdi>,row.issued_at?<a key="file" className="btn" href={`${pathFor('certificate-file',id)}/${row.certificate}`}>PDF</a>:tr(l,'بانتظار إنشاء الملف','PDF pending'),<button key="revise" className="btn" onClick={()=>setRevision(row.id)}>{tr(l,'تصحيح أو إعادة إرسال','Correct or resend')}</button>])}/>
    {revision&&<form className="stack" onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);if(confirm(tr(l,'هل توافق على إرسال رسالة شهادة جديدة؟','Approve another certificate email?')))void act(pathFor('revise',id),{...Object.fromEntries(form),registration:revision,confirm:true});}}><Field label={tr(l,'الإجراء للطالب المحدد','Action for selected student')}><select name="operation"><option value="correct">{tr(l,'إصدار نسخة مصححة وإرسالها','Issue and send corrected PDF')}</option><option value="resend">{tr(l,'إعادة إرسال النسخة الحالية','Resend current PDF')}</option></select></Field><Field label={tr(l,'السبب','Reason')}><input name="reason" minLength={3} maxLength={500} required/></Field><button className="btn" disabled={busy}>{tr(l,'اعتماد الإرسال','Approve send')}</button></form>}
  </section></div>;
}

type ImportPreview={headers?:string[];valid:number;duplicates:number;errors:number;reviewKey:string;rows:{row:number;name:string;studentId:string;email:string;status:string}[]};
function ImportPanel({l,data,busy,act}:{l:Locale;data:Data;busy:boolean;act:Action}) {
  const id=data.event.id;
  const [csv,setCSV]=useState(''),[headers,setHeaders]=useState<string[]>([]),[mapping,setMapping]=useState({name:0,studentId:1,email:2}),[preview,setPreview]=useState<ImportPreview|null>(null),[error,setError]=useState(''),[working,setWorking]=useState(false);
  async function parse(csv:string,withMapping:boolean) {
    setError('');setWorking(true);setPreview(null);
    try {const data=await api<ImportPreview>(pathFor('import-preview',id),{csv,mapping:withMapping?mapping:undefined});if(data.headers)setHeaders(data.headers);else setPreview(data);}
    catch(error){setError(errorText(l,error));}finally{setWorking(false);}
  }
  return <section className="card stack"><h2>{tr(l,'استيراد نسخة احتياطية من Tally','Tally backup import')}</h2><p>{tr(l,'يراجع النظام الأعمدة ويجهّز دعوات منفصلة. على كل طالب تأكيد بريده الجامعي للحصول على تذكرة.','Map the columns and review the imported rows. Each student must verify their university email before receiving a ticket.')}</p>
    <Field label={tr(l,'ملف CSV بعناوين أعمدة','CSV file with column headers')}><input type="file" accept=".csv,text/csv" onChange={async e=>{const file=e.target.files?.[0];setHeaders([]);setPreview(null);if(file){if(file.size>1500000){setError(display(l,'bad_csv'));return;}const csv=await file.text();setCSV(csv);void parse(csv,false);}}}/></Field>
    {error&&<Notice tone="error">{error}</Notice>}
    {headers.length>0&&<><div className="fields">{([['name','الاسم','Name'],['studentId','الرقم الجامعي','Student ID'],['email','البريد الجامعي','University email']] as const).map(([key,ar,en])=><Field key={key} label={tr(l,ar,en)}><select value={mapping[key]} onChange={e=>{setPreview(null);setMapping(previous=>({...previous,[key]:Number(e.target.value)}));}}>{headers.map((name,index)=><option key={index} value={index}>{name}</option>)}</select></Field>)}</div><button className="btn" disabled={working} onClick={()=>parse(csv,true)}>{tr(l,'معاينة الصفوف','Preview rows')}</button></>}
    {preview&&<><Notice>{tr(l,'صالحة','Valid')} {preview.valid} · {tr(l,'مكررة','Duplicates')} {preview.duplicates} · {tr(l,'أخطاء','Errors')} {preview.errors}</Notice>
      <Table heads={[tr(l,'الصف','Row'),tr(l,'الاسم','Name'),tr(l,'الرقم','ID'),tr(l,'البريد','Email'),tr(l,'النتيجة','Result')]} empty={tr(l,'لا توجد صفوف.','No rows.')} rows={preview.rows.map(row=>[row.row,<bdi key="n">{row.name}</bdi>,<bdi key="i">{row.studentId}</bdi>,<bdi key="e">{row.email}</bdi>,row.status==='valid'?tr(l,'صالح','Valid'):row.status==='duplicate'?tr(l,'مكرر','Duplicate'):tr(l,'خطأ','Invalid')])}/>
      <button className="btn primary" disabled={busy||!preview.valid} onClick={async()=>{if(await act(pathFor('import',id),{csv,mapping,reviewKey:preview.reviewKey}))setPreview(null);}}>{tr(l,'استيراد الصفوف الصالحة','Import valid rows')} ({preview.valid})</button></>}
    <div className="stack"><h3>{tr(l,'دعوات التسجيل','Registration invitations')}</h3><p>{tr(l,'صفوف مستوردة','Imported rows')} {data.imports.total} · {tr(l,'بانتظار الدعوة','Awaiting invitation')} {data.imports.pending}</p><button className="btn" disabled={busy||!data.imports.pending||data.event.status!=='open'} onClick={()=>{if(confirm(tr(l,`إرسال ${data.imports.pending} دعوة؟`,`Send ${data.imports.pending} invitations?`)))void act(pathFor('invite-imported',id),{count:data.imports.pending});}}>{tr(l,'اعتماد إرسال الدعوات','Approve invitations')} ({data.imports.pending})</button></div>
  </section>;
}

function Activity({l,data,busy,act}:{l:Locale;data:Data;busy:boolean;act:Action}) {
  return <div className="flow"><section className="card stack"><h2>{tr(l,'حالة البريد الإلكتروني','Email status')}</h2>
    {data.local&&<Notice>{tr(l,'التشغيل المحلي يحفظ الرسائل للاختبار فقط.','Local mode captures messages for testing.')}</Notice>}
    <Table heads={[tr(l,'المستلم','Recipient'),tr(l,'النوع','Type'),tr(l,'الحالة','Status'),tr(l,'التفاصيل','Details')]} empty={tr(l,'لا توجد رسائل بعد.','No email jobs yet.')} rows={data.jobs.map(job=>[<bdi key="to">{job.to}</bdi>,job.kind,<Badge key="state" l={l} status={job.state}/>,<div key="detail" className="compact-stack"><span>{job.error?display(l,job.error):formatWhen(l,job.provider_at||job.created_at)}</span>{job.state==='failed'&&<button className="btn" disabled={busy} onClick={()=>act(`${pathFor('retry',data.event.id)}/${job.id}`,{})}>{tr(l,'إعادة المحاولة','Retry failed send')}</button>}</div>])}/>
  </section><section className="card stack"><h2>{tr(l,'سجل التدقيق','Audit history')}</h2>
    <Table heads={[tr(l,'الإجراء','Action'),tr(l,'المستخدم','Actor'),tr(l,'الوقت','Time'),tr(l,'التفاصيل','Details')]} empty={tr(l,'لا توجد إجراءات مسجلة.','No audited actions yet.')} rows={data.audit.map(row=>[row.action,<bdi key="a">{row.email||'—'}</bdi>,formatWhen(l,row.created_at),<bdi key="d">{JSON.stringify(row.detail)}</bdi>])}/>
  </section></div>;
}

export function Admin({l}:{l:Locale}) {
  const [events,setEvents]=useState<Summary[]>([]),[selection,setSelection]=useState(''),[data,setData]=useState<Data|null>(null),[tab,setTab]=useState<Tab>('setup');
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState('');
  async function reload(who?:string) {
    const list=await api<Summary[]>('/api/admin/events');setEvents(list);
    const next=who??list[0]?.id??'new';setSelection(next);
    setData(next==='new'?null:await api<Data>(pathFor('event',next)));
  }
  useEffect(()=>{let current=true;void (async()=>{try{const list=await api<Summary[]>('/api/admin/events');if(!current)return;setEvents(list);const first=list[0]?.id||'new';setSelection(first);if(first!=='new'){const event=await api<Data>(pathFor('event',first));if(current)setData(event);}}catch(error){if(current)setError(errorText(l,error));}finally{if(current)setLoading(false);}})();return()=>{current=false;};},[l]);
  async function choose(id:string) {
    setError('');setSaved('');setTab('setup');setData(null);setSelection(id);setLoading(true);
    try { if(id!=='new')setData(await api<Data>(pathFor('event',id))); }
    catch(error){setError(errorText(l,error));}finally{setLoading(false);}
  }
  const act:Action=async(url,payload,report)=>{
    if(busy)return false;setBusy(true);setError('');setSaved('');report?.(null);
    const show=(feedback:Feedback)=>{
      if(report)report(feedback);
      else if(feedback.tone==='success')setSaved(feedback.text);
      else setError(feedback.text);
    };
    try {
      const result=await api<{id?:string;sent?:boolean;setupSent?:boolean}>(url,payload);
      if(result.setupSent) {
        show({tone:'success',text:tr(l,'تم إرسال رسالة إعداد جديدة.','New setup email sent.')});
        return true;
      }
      const select=result.id&&(['/api/admin/create'].includes(url)||(typeof payload==='object'&&payload!==null&&'action' in payload&&payload.action==='duplicate'))?result.id:selection;
      try {
        if(report||/^\/api\/admin\/(organizer-invite|organizer-deactivate|assign|walk-in-access)\//.test(url)) {
          const updated=await api<Data>(pathFor('event',select));
          setData(updated);setEvents(current=>current.map(item=>item.id===updated.event.id?updated.event:item));
        }
        else await reload(select);
      } catch {
        show({tone:'warn',text:tr(l,'تم حفظ الإجراء. حدّث الصفحة لعرض النتيجة.','Action saved. Refresh the page to see the updated result.')});
        return true;
      }
      show({tone:'success',text:result.sent===true?tr(l,'تم إرسال الدعوة وإسناد الفعالية.','Invitation sent and event assigned.'):result.sent===false?tr(l,'تم إسناد الفعالية إلى الحساب الحالي.','Event assigned to the existing account.'):tr(l,'تم حفظ الإجراء.','Action saved.')});return true;
    } catch(error){show({tone:'error',text:errorText(l,error)});return false;}finally{setBusy(false);}
  };
  const tabs:[Tab,string,string][]=[['setup','إعداد الفعالية','Event setup'],['organizers','فريق التنظيم','Organizers'],['people','التسجيل والحضور','Registrations and attendance'],['certificates','الشهادات','Certificates'],['import','استيراد Tally','Tally import'],['activity','البريد والتدقيق','Email and audit']];
  const metrics=data?([['confirmed','التسجيلات المؤكدة','Confirmed registrations'],...(data.event.policy!=='exit'?[['entries','الدخول','Entries']]:[]),...(data.event.policy!=='entry'?[['exits','الخروج','Exits']]:[]),['eligible','مؤهلون للشهادة','Certificate eligible'],['issued','الشهادات الصادرة','Certificates issued'],['failures','إخفاقات البريد','Email failures']]):[];
  return <div className="flow"><div className="row-between"><div><span className="kicker"><CalendarDays size={17}/>{tr(l,'إدارة الفعاليات','Event management')}</span><h1>{tr(l,'لوحة الإدارة','Admin dashboard')}</h1></div><div className="actions"><Link className="btn" href={href('/desk',l)}><ScanLine size={18}/>{tr(l,'طاولة التسجيل','Registration desk')}</Link><button className="btn primary" disabled={busy||loading} onClick={()=>choose('new')}><Plus size={19}/>{tr(l,'فعالية جديدة','New event')}</button></div></div>
    <section className="card stack"><Field label={tr(l,'الفعالية','Select event')}><select disabled={busy||loading} value={selection} onChange={e=>choose(e.target.value)}><option value="new">{tr(l,'فعالية جديدة','New event')}</option>{events.map(e=><option key={e.id} value={e.id}>{titleFor(l,e)} · {display(l,e.status)}</option>)}</select></Field>
      {data&&<div className="row-between"><h2>{titleFor(l,data.event)}</h2><span>{formatWhen(l,data.event.event_day,false)}</span><Badge l={l} status={data.event.status}/></div>}
      {data?.local&&<Notice>{tr(l,'وضع محلي معزول للاختبار.','Isolated local test mode.')}</Notice>}
    </section>
    {error&&<Notice tone="error">{error}</Notice>}{saved&&<Notice tone="success">{saved}</Notice>}
    {loading&&<p role="status">{tr(l,'جارٍ التحميل…','Loading…')}</p>}
    {data&&<><div className="metrics">{metrics.map(([key,ar,en])=><div className="metric" key={key}><b>{data.counts[key as keyof typeof data.counts]}</b><small>{tr(l,ar,en)}</small></div>)}</div><div className="tabbar" role="tablist" aria-label={tr(l,'أدوات الإدارة','Admin tools')}>{tabs.map(([key,ar,en])=><button role="tab" aria-selected={tab===key} key={key} onClick={()=>{setTab(key);setError('');setSaved('');if(key==='activity')void reload(selection).catch(error=>setError(errorText(l,error)));}}>{tr(l,ar,en)}</button>)}</div></>}
    {!loading&&tab==='setup'&&<EventSettings key={selection} l={l} data={data} act={act} busy={busy}/>}
    {!loading&&data&&tab==='organizers'&&<Organizers key={selection} l={l} data={data} act={act} busy={busy}/>}
    {!loading&&data&&tab==='people'&&<People key={selection} l={l} data={data} act={act} busy={busy}/>}
    {!loading&&data&&tab==='certificates'&&<Certificates key={selection} l={l} data={data} act={act} busy={busy}/>}
    {!loading&&data&&tab==='import'&&<ImportPanel key={selection} l={l} data={data} act={act} busy={busy}/>}
    {!loading&&data&&tab==='activity'&&<Activity key={selection} l={l} data={data} act={act} busy={busy}/>}
  </div>;
}
