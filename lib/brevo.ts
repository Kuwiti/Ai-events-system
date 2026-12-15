import { z } from 'zod';

const base='https://api.brevo.com/v3';
const appTag='ai-club-events';
const jobTag=(id:string)=>`ai-club-job-${id}`;
const eventSchema=z.object({date:z.string().refine(value=>Number.isFinite(Date.parse(value))),event:z.string(),messageId:z.string().min(1).max(220)});
const logSchema=z.object({events:z.array(z.unknown()).default([])});
export type BrevoEvent=z.infer<typeof eventSchema>;
type Attachment={filename:string;content:string};
type Message={to:string;subject:string;text:string};
type SendResult={id:string}|{error:string;transient:boolean};

function requestHeaders(key:string) {
  return {'api-key':key,'Content-Type':'application/json','Accept':'application/json'};
}

export async function brevoEvents(key:string,tag?:string) {
  const query=new URLSearchParams({days:'3',limit:'5000',sort:'desc'});
  if(tag)query.set('tags',JSON.stringify([tag]));
  const response=await fetch(`${base}/smtp/statistics/events?${query}`,{headers:requestHeaders(key),signal:AbortSignal.timeout(6500)});
  if(!response.ok) throw new Error('Brevo event lookup unavailable');
  return logSchema.parse(await response.json()).events.flatMap(value=>{
    const parsed=eventSchema.safeParse(value);
    return parsed.success?[parsed.data]:[];
  });
}

export function brevoMessageId(value:string) {
  return value.trim().replace(/^<(.*)>$/,'$1');
}

export function brevoOutcome(event:string) {
  const normalized=event.toLowerCase().replace(/[-_]/g,'');
  if(normalized==='delivered') return 'email.delivered';
  if(['hardbounce','hardbounces','bounce','bounced'].includes(normalized)) return 'email.bounced';
  if(['error','errors','failed'].includes(normalized)) return 'email.failed';
  if(['blocked','invalid','invalidemail','spam','unsubscribed'].includes(normalized)) return 'email.suppressed';
}

export async function brevoSend(key:string,sender:string,job:string,mail:Message,attachments:Attachment[]):Promise<SendResult> {
  const response=await fetch(`${base}/smtp/email`,{
    method:'POST',headers:requestHeaders(key),signal:AbortSignal.timeout(11000),
    body:JSON.stringify({
      sender:{name:'AI CLUB',email:sender},to:[{email:mail.to}],subject:mail.subject,textContent:mail.text,
      headers:{idempotencyKey:job},tags:[appTag,jobTag(job)],
      ...(attachments.length?{attachment:attachments.map(({filename,content})=>({name:filename,content}))}:{}),
    }),
  });
  const payload=await response.json().catch(()=>null);
  if(response.ok && typeof payload?.messageId==='string') return {id:payload.messageId};
  if(payload?.code==='duplicate_parameter') {
    const [event]=await brevoEvents(key,jobTag(job));
    return event?{id:event.messageId}:{error:'unknown_provider_status',transient:true};
  }
  if(response.ok) return {error:'unknown_provider_status',transient:true};
  return {error:`provider_${response.status}`,transient:response.status===429||response.status===409||response.status>=500};
}
