'use client';
import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, CheckCircle2, CircleAlert, IdCard, QrCode, Search, WifiOff } from 'lucide-react';
import { Notice } from './shared';
import { api, ClientError, display, errorText, formatWhen, tr, type Locale } from './ui';
import { WalkInForm } from './walk-in';

type Point='entry'|'exit';
type DeskEvent={id:string;title_ar:string;title_en:string;event_day:string;policy:Point|'both';entry_open:boolean;exit_open:boolean;can_walk_in:boolean};
type Lookup={event:string;checkpoint:Point;kind:'qr'|'id';value:string};
type Student={registration:string;name:string;studentId:string;event:{title_ar:string;title_en:string};dates:Partial<Record<Point,string>>;checkpointOpen:boolean;proof:string};
type Controls={stop:()=>void};
type Result={kind:'confirmed'|'already'|'unknown'|'error';text:string;checked?:boolean};

function DeskConfirmation({l,name,eventName,point,time,already=false}:{l:Locale;name:string;eventName:string;point:Point;time:string;already?:boolean}) {
  return <Notice tone={already?'warn':'success'}><div className="desk-receipt">
    <div className="desk-receipt-status">{already?<CircleAlert size={24} aria-hidden/>:<CheckCircle2 size={24} aria-hidden/>}
      <strong>{already?tr(l,'تم التأكيد سابقًا','Already confirmed'):point==='entry'?tr(l,'تم التسجيل بنجاح','Checked in successfully'):tr(l,'تم تأكيد الخروج','Exit confirmed')}</strong>
    </div>
    <h2><bdi>{name}</bdi></h2>
    <p>{eventName}</p>
    <p className="small">{display(l,point)} · {time}</p>
    {point==='entry'&&<p className="small">{tr(l,'صوّر هذه البطاقة واعرضها عند باب القاعة مع بطاقتك الجامعية.','Take a screenshot and show it at the hall entrance with your university ID.')}</p>}
  </div></Notice>;
}

export function Desk({l,events}:{l:Locale;events:DeskEvent[]}) {
  const [eventId,setEventId]=useState(events[0]?.id||''),[point,setPoint]=useState<Point>(events[0]?.policy==='exit'?'exit':'entry');
  const [manual,setManual]=useState(false),[id,setId]=useState(''),[camera,setCamera]=useState(false),[cameraError,setCameraError]=useState('');
  const [student,setStudent]=useState<Student|null>(null),[ack,setAck]=useState(false),[result,setResult]=useState<Result|null>(null),[busy,setBusy]=useState(false);
  const [walkInEntry,setWalkInEntry]=useState<{name:string;time:string}|null>(null);
  const video=useRef<HTMLVideoElement>(null),control=useRef<Controls|null>(null),epoch=useRef(0),waiting=useRef(false),source=useRef<Lookup|null>(null);
  const event=events.find(item=>item.id===eventId);
  const eventName=event&&tr(l,event.title_ar||event.title_en,event.title_en||event.title_ar);
  const activeOpen=event&&(point==='entry'?event.entry_open:event.exit_open);
  const stopCamera=()=>{control.current?.stop();control.current=null;setCamera(false);};
  function next() {
    epoch.current++;waiting.current=false;stopCamera();source.current=null;setStudent(null);setAck(false);setResult(null);setWalkInEntry(null);setCameraError('');setId('');setBusy(false);setManual(false);
  }
  async function lookup(input:Lookup) {
    if(waiting.current) return;
    const version=++epoch.current;
    waiting.current=true;stopCamera();source.current=null;setAck(false);setStudent(null);setResult(null);setBusy(true);
    try {
      const row=await api<Student>('/api/desk/lookup',input);
      if(version!==epoch.current)return;
      source.current=input;setStudent(row);setManual(false);setId('');
      if(row.dates[input.checkpoint]) setResult({kind:'already',text:formatWhen(l,row.dates[input.checkpoint])});
    } catch(error) {if(version===epoch.current)setResult({kind:'error',text:errorText(l,error)});}
    finally{if(version===epoch.current){waiting.current=false;setBusy(false);}}
  }
  useEffect(()=>{
    if(!camera||!eventId||!video.current)return;
    let cancelled=false;
    const preview=video.current;
    const original=epoch.current;
    (async()=>{
      try {
        if(!navigator.mediaDevices?.getUserMedia) throw new Error('camera');
        const {BrowserQRCodeReader}=await import('@zxing/browser');
        if(cancelled)return;
        const reader=new BrowserQRCodeReader(undefined,{delayBetweenScanAttempts:190});
        const controls=await reader.decodeFromConstraints({audio:false,video:{facingMode:{ideal:'environment'}}},preview,(read,_error,scanner)=>{
          if(read&&!cancelled&&!waiting.current&&original===epoch.current){scanner.stop();void lookup({event:eventId,checkpoint:point,kind:'qr',value:read.getText()});}
        });
        if(cancelled||original!==epoch.current)controls.stop();else control.current=controls;
      } catch {
        if(!cancelled){setCamera(false);setCameraError(tr(l,'تعذّر تشغيل الكاميرا. استخدم صورة التذكرة أو الرقم الجامعي.','Camera unavailable. Use a ticket image or enter the student ID.'));}
      }
    })();
    return ()=>{cancelled=true;control.current?.stop();control.current=null;const stream=preview.srcObject;if(stream instanceof MediaStream)stream.getTracks().forEach(track=>track.stop());};
  // Each scanner session captures one event and checkpoint.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[camera,eventId,point,l]);

  async function fromFile(file:File) {
    const original=epoch.current;
    const image=URL.createObjectURL(file);setCameraError('');
    try {
      const {BrowserQRCodeReader}=await import('@zxing/browser');
      const ticketImage=new Image();
      ticketImage.src=image;
      await ticketImage.decode();
      const read=await new BrowserQRCodeReader().decodeFromImageElement(ticketImage);
      if(original===epoch.current)await lookup({event:eventId,checkpoint:point,kind:'qr',value:read.getText()});
    } catch {if(original===epoch.current)setCameraError(tr(l,'لم نجد رمزًا واضحًا في الصورة.','No readable QR code was found in the image.'));}
    finally{URL.revokeObjectURL(image);}
  }
  async function recheck(input:Lookup,version:number) {
    try {
      const current=await api<Student>('/api/desk/lookup',input);
      if(version!==epoch.current)return;
      setStudent(current);setAck(false);
      const saved=current.dates[input.checkpoint];
      setResult(saved?{kind:'already',text:formatWhen(l,saved)}:{kind:'unknown',checked:true,text:tr(l,'أعاد الخادم التحقق. لا يوجد تأكيد محفوظ. طابق الهوية مجددًا قبل المحاولة.','The server found no saved confirmation. Check the ID again before retrying.')});
    } catch {
      if(version===epoch.current)setResult({kind:'unknown',text:tr(l,'حالة التأكيد غير معروفة. أعد التحقق من الاتصال قبل المحاولة.','Confirmation status is unknown. Recheck the connection before retrying.')});
    }
  }
  async function confirm() {
    if(!ack||busy||waiting.current||!source.current||!student)return;
    const input=source.current,version=epoch.current;
    waiting.current=true;setBusy(true);setAck(false);setResult(null);
    try {
      const saved=await api<{result:'confirmed'|'already';time:string}>('/api/desk/confirm',{...input,registration:student.registration,proof:student.proof,ack:true});
      if(version===epoch.current)setResult({kind:saved.result,text:formatWhen(l,saved.time)});
    } catch(error) {
      if(version!==epoch.current)return;
      if(error instanceof ClientError&&['network','unavailable'].includes(error.code)) await recheck(input,version);
      else setResult({kind:'error',text:errorText(l,error)});
    } finally {if(version===epoch.current){waiting.current=false;setBusy(false);}}
  }
  const definitelySaved=result&&(result.kind==='confirmed'||result.kind==='already');
  return <section className="desk narrow flow"><div><h1>{tr(l,'طاولة التسجيل','Registration desk')}</h1></div>
    {!event?<Notice>{tr(l,'لا توجد فعاليات مسندة إليك حاليًا.','No events are assigned to you right now.')}</Notice>:<>
      <div className="card stack"><label className="field">{tr(l,'الفعالية الحالية','Active event')}<select value={eventId} disabled={busy} onChange={e=>{next();setEventId(e.target.value);setPoint(events.find(item=>item.id===e.target.value)?.policy==='exit'?'exit':'entry');}}>{events.map(item=><option key={item.id} value={item.id}>{tr(l,item.title_ar||item.title_en,item.title_en||item.title_ar)}</option>)}</select></label>
        {event.policy==='both'?<label className="field">{tr(l,'نقطة التحقق','Checkpoint')}<select value={point} onChange={e=>{next();setPoint(e.target.value as Point);}}><option value="entry">{display(l,'entry')}</option><option value="exit">{display(l,'exit')}</option></select></label>:<b>{display(l,point)}</b>}
        {!activeOpen&&!student&&<p className="small">{tr(l,'نقطة التحقق كانت مغلقة عند تحميل الصفحة. يتحقق النظام من حالتها الحالية عند البحث.','The checkpoint was closed when this page loaded. Lookup checks its current status.')}</p>}
      </div>
      {walkInEntry?<div className="card stack"><DeskConfirmation l={l} name={walkInEntry.name} eventName={eventName||''} point="entry" time={formatWhen(l,walkInEntry.time)}/><button className="btn block" onClick={next}>{tr(l,'الطالب التالي','Next student')}</button></div>:<>
      <div className="card stack">
        {!student&&<div className="actions"><button className="btn primary" disabled={busy} onClick={()=>{next();setCamera(true);}}><QrCode size={20}/>{tr(l,'مسح رمز QR','Scan QR')}</button><button className="btn" disabled={busy} onClick={()=>{next();setManual(true);}}><Search size={20}/>{tr(l,'البحث بالرقم الجامعي','Find by student ID')}</button></div>}
        {camera&&<><video className="desk-camera" ref={video} playsInline muted autoPlay/><button className="btn" onClick={stopCamera}>{tr(l,'إيقاف الكاميرا','Stop camera')}</button></>}
        {!student&&<label className="field"><span className="meta-item"><Camera size={17}/>{tr(l,'قراءة رمز من صورة تذكرة','Read QR from a ticket image')}</span><input type="file" accept="image/*" disabled={busy} onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void fromFile(file);}}/></label>}
        {cameraError&&<Notice tone="warn">{cameraError}</Notice>}
        {manual&&!student&&<form className="stack" onSubmit={e=>{e.preventDefault();void lookup({event:eventId,checkpoint:point,kind:'id',value:id});}}><label className="field">{tr(l,'الرقم الجامعي الكامل','Exact university student ID')}<input autoFocus dir="ltr" maxLength={48} value={id} onChange={e=>setId(e.target.value)} required/></label><button className="btn primary" disabled={busy}>{tr(l,'بحث','Find student')}</button></form>}
        {busy&&<p role="status">{tr(l,'جارٍ التحقق…','Checking…')}</p>}
        {student&&!definitelySaved&&<><div className="meta-item"><IdCard size={22}/><div><h2><bdi>{student.name}</bdi></h2><p dir="ltr" className="mono"><bdi>{student.studentId}</bdi></p></div></div><p>{eventName} · {display(l,point)}</p>
          <p>{(['entry','exit'] as const).filter(value=>event.policy==='both'||event.policy===value).map(value=>`${display(l,value)} · ${student.dates[value]?formatWhen(l,student.dates[value]):tr(l,'بانتظار التأكيد','Pending')}`).join(' / ')}</p>
          <label className="check"><input type="checkbox" checked={ack} disabled={busy||!student.checkpointOpen||result?.kind==='unknown'&&!result.checked} onChange={e=>setAck(e.target.checked)}/><span>{tr(l,'طابقت الرقم الجامعي مع البطاقة، وتأكدت أن صورة الهوية تطابق الشخص الموجود أمامي.','I matched the student ID to the card and verified that the photo matches the person in front of me.')}</span></label>
            {!student.checkpointOpen&&<Notice tone="warn">{display(l,'checkpoint_closed')}</Notice>}
            <button className="btn primary block" disabled={!ack||busy||!student.checkpointOpen} onClick={()=>void confirm()}>{point==='exit'?tr(l,'تأكيد الخروج','Confirm exit'):tr(l,'تأكيد الحضور','Confirm attendance')}</button>
        </>}
        {result&&definitelySaved&&student&&<DeskConfirmation l={l} name={student.name} eventName={eventName||''} point={point} time={result.text} already={result.kind==='already'}/>}
        {result&&!definitelySaved&&<Notice tone={result.kind==='error'?'error':'info'}><div className="meta-item">{result.kind==='unknown'?<WifiOff size={22}/>:<AlertCircle size={22}/>}<p>{result.text}</p></div></Notice>}
        {result?.kind==='unknown'&&<button className="btn" disabled={busy} onClick={async()=>{if(!source.current||waiting.current)return;const version=epoch.current;waiting.current=true;setBusy(true);try{await recheck(source.current,version);}finally{if(version===epoch.current){setBusy(false);waiting.current=false;}}}}>{tr(l,'إعادة التحقق من الحالة','Recheck saved status')}</button>}
        {(student||result)&&<button className="btn block" onClick={next}>{tr(l,'الطالب التالي','Next student')}</button>}
      </div>
      {event.can_walk_in&&point==='entry'&&!student&&!result&&!camera&&!manual&&<WalkInForm key={event.id} l={l} allowed={event.entry_open} busy={busy} submit={async(input,report)=>{
        if(waiting.current)return false;
        waiting.current=true;setBusy(true);report(null);
        try {setWalkInEntry(await api<{name:string;time:string}>(`/api/desk/walk-in/${event.id}`,input));return true;}
        catch(error){report({tone:'error',text:errorText(l,error)});return false;}
        finally {waiting.current=false;setBusy(false);}
      }}/>}
      </>}
      <details className="card"><summary>{tr(l,'تعليمات مطابقة الهوية','Identity check instructions')}</summary><p>{tr(l,'تحقق من كل شخص على حدة. اقبل البطاقة الجامعية الأصلية أو البطاقة الرقمية المعروضة مباشرة في التطبيق الرسمي. إذا كانت البطاقة بلا صورة، اطلب هوية مطابقة تحمل صورة. لا تقبل لقطة شاشة للهوية. لا تصوّر الهويات أو ترفعها أو تخزنها. إذا لم يتطابق الشخص أو الرقم، لا تؤكد الحضور وأحِل الحالة إلى الإدارة. لا تؤكد حضور شخص غائب.','Check each person individually. Accept an original university card or a live digital card in the official app. If the card has no photo, ask for a matching photo ID. Screenshots of ID are not accepted. Do not photograph, upload, or store identity documents. Decline and refer mismatches to the admin. Never confirm someone who is absent.')}</p></details>
    </>}
  </section>;
}
