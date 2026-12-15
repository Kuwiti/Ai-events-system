'use client';
import Link from 'next/link';
import { Languages, LogOut } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { Staff } from '@/lib/server';

import { api, display, errorText, href, tr, type Locale } from './ui';
export function Shell({l,path,children,staff}:{l:Locale;path:string;children:ReactNode;staff?:Pick<Staff,'email'|'role'>}) {
  const [signingOut,setSigningOut]=useState(false),[signOutError,setSignOutError]=useState('');
  useEffect(()=>{document.documentElement.lang=l;document.documentElement.dir=l==='ar'?'rtl':'ltr';},[l]);
  useEffect(()=>{
    if(!staff)return;
    const revalidate=(event:PageTransitionEvent)=>{if(event.persisted)location.reload();};
    window.addEventListener('pageshow',revalidate);
    return ()=>window.removeEventListener('pageshow',revalidate);
  },[staff]);
  async function signOut() {
    setSigningOut(true);
    setSignOutError('');
    try {await api('/api/staff/logout',{});location.replace(href('/staff',l));}
    catch(error){setSignOutError(errorText(l,error));setSigningOut(false);}
  }
  const brandPath=staff?.role==='organizer'?'/desk':'/';
  return <div className="shell" lang={l} dir={l==='ar'?'rtl':'ltr'}>
    <header className="top"><div className="wrap nav"><Link className="brand" href={href(brandPath,l)}><span className="brand-icon"><img src="/brand/event.svg" width="31" height="28" alt=""/></span><span><b className="brand-name" dir="ltr" lang="en"><em>AI</em> CLUB</b><small>{tr(l,'فعاليات الطلبة','Student Events')}</small></span></Link>
      <nav className="nav-actions">{staff&&<button className="icon-button" title={tr(l,'خروج','Sign out')} aria-label={tr(l,'خروج','Sign out')} disabled={signingOut} onClick={()=>void signOut()}><LogOut size={18}/></button>}
      <Link className="language" href={href(path,l==='ar'?'en':'ar')}><Languages size={17} aria-hidden/><span>{l==='ar'?'English':'العربية'}</span></Link></nav>
    </div>{staff&&<div className="wrap account-line small"><b>{staff.role==='admin'?tr(l,'مدير النظام','Administrator'):tr(l,'منظّم · طاولة التسجيل','Organizer · Registration desk')}</b><bdi>{staff.email}</bdi></div>}</header>
    <main className="wrap main" id="content">{signOutError&&<Notice tone="error">{tr(l,'تعذّر تسجيل الخروج.','Sign-out failed.')} {signOutError}</Notice>}{children}</main>
    <footer className="footer"><div className="wrap footer-row"><span>{tr(l,'نادي الذكاء الاصطناعي · فعاليات الطلبة','AI Club · Student Events')}</span></div></footer>
  </div>;
}
export function Notice({children,tone='info'}:{children:ReactNode;tone?:'info'|'error'|'success'|'warn'}) {
  return <div className={`notice ${tone}`} role={tone==='error'?'alert':'status'}>{children}</div>;
}
export function Badge({l,status}:{l:Locale;status:string}) { return <span className={`badge ${status}`}><i aria-hidden/>{display(l,status)}</span>; }
