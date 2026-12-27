'use client';

import { useEffect, useState } from 'react';
import { fpoFetch } from '@/lib/fpo-fetch';
import { X } from 'lucide-react';
import UserAvatar from '@/app/components/UserAvatar';

type Member = { id: string; name: string; image?: string | null };
type SharedMedia = { id: string; media_url: string; media_type: 'image' | 'video'; file_name?: string | null; body?: string; created_at: string; sender_name: string };

export default function FpoGroupInfo({ fpoId, title, onClose }: { fpoId: string; title: string; onClose: () => void }) {
  const [tab, setTab] = useState<'members' | 'media'>('members');
  const [members, setMembers] = useState<Member[]>([]);
  const [media, setMedia] = useState<SharedMedia[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    fpoFetch(`/api/digital-fpos/group-chat?fpoId=${encodeURIComponent(fpoId)}&view=${tab}`, { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Unable to load group details');
        if (tab === 'members') setMembers(Array.isArray(data.members) ? data.members : []);
        else setMedia(Array.isArray(data.media) ? data.media : []);
      })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Unable to load group details'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [fpoId, tab]);

  return <div className="app-dialog-overlay fixed inset-0 z-[120] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" onClick={onClose}>
    <section role="dialog" aria-modal="true" aria-labelledby="fpo-group-info-title" className="mb-[calc(76px+env(safe-area-inset-bottom))] flex max-h-[calc(90dvh-76px-env(safe-area-inset-bottom))] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:mb-0 sm:max-h-[85dvh] sm:rounded-3xl" onClick={event => event.stopPropagation()}>
      <header className="flex items-center gap-3 border-b border-gray-100 px-4 py-4">
        <div className="min-w-0 flex-1"><p className="text-xs font-bold uppercase tracking-wider text-green-700">FPO group</p><h2 id="fpo-group-info-title" className="truncate text-lg font-black text-gray-900">{title}</h2></div>
        <button type="button" onClick={onClose} aria-label="Close group details" className="grid size-10 place-items-center rounded-full text-gray-500 hover:bg-gray-100"><X size={20}/></button>
      </header>
      <div role="tablist" aria-label="FPO group details" className="grid grid-cols-2 gap-1 border-b border-gray-100 p-2">
        <button role="tab" aria-selected={tab === 'members'} onClick={() => setTab('members')} className={`rounded-xl px-3 py-2.5 text-sm font-bold ${tab === 'members' ? 'bg-green-100 text-green-900' : 'text-gray-500 hover:bg-gray-50'}`}>Members</button>
        <button role="tab" aria-selected={tab === 'media'} onClick={() => setTab('media')} className={`rounded-xl px-3 py-2.5 text-sm font-bold ${tab === 'media' ? 'bg-green-100 text-green-900' : 'text-gray-500 hover:bg-gray-50'}`}>Media</button>
      </div>
      <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto p-4">
        {loading ? <p role="status" className="py-8 text-center text-sm text-gray-500">Loading {tab}…</p> : error ? <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p> : tab === 'members' ? members.length ? <ul className="divide-y divide-gray-100">{members.map(member => <li key={member.id} className="flex items-center gap-3 py-3"><UserAvatar image={member.image || ''} name={member.name || 'Farmer'} size={44} className="size-11 shrink-0 rounded-full bg-gray-100 object-cover"/><span className="min-w-0 flex-1 truncate text-sm font-bold text-gray-900">{member.name || 'Farmer'}</span><span className="text-xs text-gray-500">Member</span></li>)}</ul> : <p className="py-8 text-center text-sm text-gray-500">No group members found.</p> : media.length ? <div className="grid grid-cols-2 gap-3">{media.map(item => <a key={item.id} href={item.media_url} target="_blank" rel="noreferrer" className="overflow-hidden rounded-xl border border-gray-100 bg-gray-50"><div className="aspect-square bg-gray-100">{item.media_type === 'video' ? <video src={item.media_url} className="h-full w-full object-cover" muted playsInline preload="metadata"/> : <img src={item.media_url} alt={item.file_name || 'Shared group media'} loading="lazy" className="h-full w-full object-cover"/>}</div><div className="p-2"><p className="truncate text-xs font-bold text-gray-800">{item.sender_name}</p><p className="text-[10px] text-gray-500">{new Date(item.created_at).toLocaleDateString()}</p></div></a>)}</div> : <p className="py-8 text-center text-sm text-gray-500">Photos and videos shared in this group will appear here.</p>}
      </div>
    </section>
  </div>;
}
