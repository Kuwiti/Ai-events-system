import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Browser } from 'playwright-core';
import { z } from 'zod';
import { ensure } from './server';
import { load } from './storage';

const placement=z.object({x:z.number().min(0.03).max(0.97),y:z.number().min(0.04).max(0.96), size:z.number().int().min(12).max(112),align:z.enum(['left','center','right'])});
export const layoutSchema=placement.extend({font:z.enum(['sans','naskh']),color:z.string().regex(/^#[0-9a-f]{6}$/i),eventTitle:z.boolean(),date:z.boolean(),number:z.boolean()});
export type Layout=z.infer<typeof layoutSchema>;
export type Template={object_key:string;width:number;height:number;layout:Layout};
export type Personalization={name:string;title:string;date:string;number:string};
export const defaultLayout:Layout={x:.5,y:.52,size:58,align:'center',font:'sans',color:'#132a41',eventTitle:false,date:false,number:false};

const escape=(input:string)=>input.replace(/[&<>"']/g,value=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[value]||value));
let browser:Promise<Browser>|undefined;
function useBrowser() {
  if(!browser) browser=(async()=>{
    const {chromium}=await import('playwright-core');
    const installed=process.env.CHROMIUM_PATH;
    const serverless=installed?null:(await import('@sparticuz/chromium')).default;
    const client=await chromium.launch({executablePath:installed||await serverless?.executablePath(),args:serverless?.args,headless:true});
    client.on('disconnected',()=>{browser=undefined;});
    return client;
  })().catch(error=>{browser=undefined;throw error;});
  return browser;
}
const faces=new Map<string,Promise<string>>();
function face(family:string,packageName:string,subset:string,range:string) {
  const key=`${packageName}/${subset}`;
  if(!faces.has(key)) faces.set(key,readFile(join(process.cwd(),'assets','fonts',packageName==="noto-sans"?"NotoSans-Bold.ttf":packageName==="noto-sans-arabic"?"NotoSansArabic-Bold.ttf":"NotoNaskhArabic-Bold.ttf")).then(bytes=>`@font-face{font-family:'${family}';src:url(data:font/ttf;base64,${bytes.toString('base64')}) format('truetype');font-weight:600;unicode-range:${range};}`));
  return faces.get(key)!;
}

export async function renderPDF(template:Template, person:Personalization) {
  const layout=layoutSchema.parse(template.layout);
  const width=1100, height=Math.round(width*template.height/template.width);
  const arabicRange='U+0600-06FF,U+0750-077F,U+0870-08FF,U+FB50-FDFF,U+FE70-FEFF';
  const [art,arabic,latin,latinExt]=await Promise.all([
    load(template.object_key),face('Arabic',layout.font==='sans'?'noto-sans-arabic':'noto-naskh-arabic','arabic',arabicRange),
    face('Latin','noto-sans','latin','U+0000-00FF,U+2000-206F,U+20AC,U+2122'),face('Latin','noto-sans','latin-ext','U+0100-024F,U+0300-036F,U+1E00-1EFF'),
  ]);
  const row=(value:string,x:number,y:number,size:number,align:Layout['align'],label:string)=>
    `<div class="line" data-label="${label}" data-x="${x}" data-y="${y}" data-align="${align}" style="font-size:${size}px"><bdi dir="auto">${escape(value)}</bdi></div>`;
  const page=await (await useBrowser()).newPage({viewport:{width,height}});
  try {
    await page.setContent(`<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
      ${arabic}${latin}${latinExt} @page{size:${width}px ${height}px;margin:0} html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden;print-color-adjust:exact}
      img{display:block;width:100%;height:100%;object-fit:fill} .line{position:absolute;width:max-content;white-space:pre;direction:ltr;color:${layout.color};font-family:Arabic,Latin,sans-serif;font-weight:600;line-height:1.45;font-synthesis:none}
      </style></head><body><img alt="" src="data:image/jpeg;base64,${art.toString('base64')}">
      ${row(person.name,layout.x,layout.y,layout.size,layout.align,'name')}
      ${layout.eventTitle?row(person.title,.5,.72,29,'center','title'):''}
      ${layout.date?row(person.date,.5,.8,24,'center','date'):''}
      ${layout.number?row(person.number,.5,.91,17,'center','number'):''}</body></html>`,{waitUntil:'load'});
    const overflow=await page.evaluate(async()=>{
      await document.fonts.ready;
      const margin=18;
      for(const line of Array.from(document.querySelectorAll<HTMLElement>('.line'))) {
        const x=Number(line.dataset.x)*innerWidth,y=Number(line.dataset.y)*innerHeight;
        const align=line.dataset.align;
        let size=parseFloat(line.style.fontSize);
        const minimum=Math.min(size,line.dataset.label==='name'?18:14);
        for(;;) {
          const {width,height}=line.getBoundingClientRect();
          const left=x-({center:.5,right:1}[align||'']||0)*width;
          const top=y-height/2;
          if(left>=margin && left+width<=innerWidth-margin && top>=3 && top+height<=innerHeight-3) {
            line.style.left=`${left}px`; line.style.top=`${top}px`;
            break;
          }
          if(size<=minimum) return line.dataset.label;
          size=Math.max(minimum,size-1); line.style.fontSize=`${size}px`;
        }
      }
      return null;
    });
    ensure(!overflow,'name_does_not_fit',422,{field:overflow});
    return Buffer.from(await page.pdf({printBackground:true,preferCSSPageSize:true,tagged:true}));
  } finally { await page.close(); }
}

export async function renderTicket(ticket:{ar:boolean;heading:string;name:string;when:string;where:string;encoded:string}) {
  const page=await (await useBrowser()).newPage();
  const [ar,latin]=await Promise.all([face('Arabic','noto-sans-arabic','arabic','U+0600-08FF,U+FB50-FDFF,U+FE70-FEFF'),face('Latin','noto-sans','latin','U+0000-00FF,U+2000-206F,U+20AC,U+2122')]);
  try {
    await page.setContent(`<!DOCTYPE html><html lang="${ticket.ar?'ar':'en'}" dir="${ticket.ar?'rtl':'ltr'}"><head><meta charset="utf-8"><style>
      ${ar}${latin} @page{size:A5;margin:0} body{margin:0;padding:36px;background:#fff;color:#0e2940;font:600 18px/1.55 Arabic,Latin,sans-serif;text-align:center;overflow-wrap:anywhere} h1{font-size:29px} p{margin:10px 0} img{width:245px;height:245px} strong{color:#08665b}
      </style></head><body><strong>${ticket.ar?'تذكرة الفعالية':'Event ticket'}</strong><h1>${ticket.heading}</h1><p><bdi>${ticket.name}</bdi></p><p>${ticket.when}</p><p>${ticket.where}</p><img alt="QR" src="data:image/png;base64,${ticket.encoded}"><p>${ticket.ar?'أبرز بطاقتك الجامعية عند طاولة التسجيل.':'Bring your university ID to the registration desk.'}</p></body></html>`,{waitUntil:'load'});
    await page.evaluate(()=>document.fonts.ready.then(()=>true));
    return Buffer.from(await page.pdf({preferCSSPageSize:true,printBackground:true,tagged:true}));
  } finally { await page.close(); }
}
