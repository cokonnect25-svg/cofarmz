'use client';
import { useEffect, useState } from 'react';
import { fpoFetch } from '@/lib/fpo-fetch';

export default function WhatsAppPreferences({ className = "mx-6 mb-6 rounded-3xl bg-white p-5 shadow-soft" }: { className?: string }) {
 const [optedIn,setOptedIn]=useState(false);
 const [loaded,setLoaded]=useState(false);
 const [message,setMessage]=useState('');
 const [busy,setBusy]=useState(false);
 useEffect(()=>{let active=true; fpoFetch('/api/whatsapp/preferences').then(async r=>{
  if(!r.ok) throw new Error(); const p=await r.json(); if(active){setOptedIn(p.opted_in===true);setLoaded(true);}
 }).catch(()=>{if(active){setMessage('WhatsApp preferences are currently unavailable.');setLoaded(true);}}); return()=>{active=false;};},[]);
 async function save(){setBusy(true);setMessage('');
  try{const r=await fpoFetch('/api/whatsapp/preferences',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({opted_in:optedIn,consent:optedIn})});
   if(!r.ok){const b=await r.json();throw new Error(b.error || 'Unable to save');}setMessage('WhatsApp preferences saved.');
  }catch(e){setMessage(e instanceof Error?e.message:'Unable to save');}finally{setBusy(false);}}
 return <section className={className}>
  <h3 className="font-bold">WhatsApp notifications</h3>
  <p className="my-2 text-sm text-gray-600">Choose whether CoFarmz can send account, booking, chat, and community updates to the mobile number on your profile. You can turn this off any time or reply STOP.</p>
  {loaded && <fieldset disabled={busy} className="space-y-3">
   <label className="flex items-start gap-3 text-sm"><input aria-label="Allow CoFarmz WhatsApp notifications" type="checkbox" checked={optedIn} onChange={e=>setOptedIn(e.target.checked)} className="mt-0.5"/><span>I agree to receive WhatsApp notifications from CoFarmz. I can opt out in Settings or reply STOP.</span></label>
   <button type="button" disabled={busy} onClick={save} className="rounded-xl bg-brand-600 px-4 py-2 text-white disabled:opacity-50">{busy?'Saving...':'Save preference'}</button>
  </fieldset>}
  <p role="status" className="mt-2 text-sm">{message}</p>
 </section>;
}
