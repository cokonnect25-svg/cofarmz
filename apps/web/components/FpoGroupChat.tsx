'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { fpoFetch } from '@/lib/fpo-fetch';
import { ImagePlus, Video } from 'lucide-react';

type Message = {
  id: string;
  sender_id: string;
  sender_name: string;
  sender_role?: string;
  body: string;
  created_at: string;
  media_url?: string | null;
  media_type?: 'image' | 'video' | null;
  file_name?: string | null;
};
type Announcement = { id: string; title: string; body: string; created_at: string };
type SharedItem = (Message & { kind: 'message'; title: string }) | (Announcement & { kind: 'announcement'; sender_id: string; sender_name: string; sender_role: string });

export default function FpoGroupChat({ fpoId, userId, replyTo, onClearReply, adminMode = false, readOnly = false, announcements = [] }: {
  fpoId: string;
  userId: string;
  replyTo?: { title: string; sequence: number } | null;
  onClearReply?: () => void;
  adminMode?: boolean;
  readOnly?: boolean;
  announcements?: Announcement[];
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [body, setBody] = useState('');
  const [announcementReply, setAnnouncementReply] = useState<{ title: string; sequence: number } | null>(null);
  const activeReply = announcementReply || replyTo;
  const replyPrefix = activeReply ? `Reply to announcement: ${activeReply.title.slice(0, 300)}\n\n` : '';
  const timeline = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [sendError, setSendError] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [offset, setOffset] = useState(0);
  const [next, setNext] = useState<number | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (activeReply) {
      composer.current?.focus({ preventScroll: true });
    }
  }, [activeReply]);

  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    setError('');
    fpoFetch(`/api/digital-fpos/group-chat?fpoId=${encodeURIComponent(fpoId)}&offset=${offset}`, { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Unable to load group');
        return data;
      })
      .then(data => {
        if (!controller.signal.aborted) {
          setMessages(old => offset ? [...old, ...data.messages] : data.messages);
          setNext(data.next);
        }
      })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Unable to load group'); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [fpoId, offset, version]);

  useEffect(() => {
    if (offset === 0 && timeline.current) timeline.current.scrollTop = timeline.current.scrollHeight;
  }, [messages.length, announcements.length, offset]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (offset === 0 && document.visibilityState === 'visible') setVersion(value => value + 1);
    }, 10000);
    return () => clearInterval(timer);
  }, [offset]);

  async function postMessage(payload: { body: string; mediaUrl?: string; mediaType?: 'image' | 'video'; fileName?: string; fileSize?: number }) {
    const response = await fpoFetch('/api/digital-fpos/group-chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fpoId, ...payload }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Unable to send');
    setBody('');
    setAnnouncementReply(null);
    onClearReply?.();
    setOffset(0);
    setVersion(value => value + 1);
  }

  async function sendText(event: FormEvent) {
    event.preventDefault();
    if (sending || uploading || !body.trim()) return;
    const messageBody = replyPrefix + body.trim();
    if (messageBody.length > 5000) {
      setSendError('Please shorten your reply to fit the message limit.');
      return;
    }
    setSending(true);
    setSendError('');
    try { await postMessage({ body: messageBody }); }
    catch (reason) { setSendError(reason instanceof Error ? reason.message : 'Unable to send'); }
    finally { setSending(false); }
  }

  async function sendMedia(file: File, mediaType: 'image' | 'video') {
    setUploading(true);
    setSendError('');
    try {
      const form = new FormData();
      form.append('file', file);
      const uploadResponse = await fpoFetch('/api/upload', { method: 'POST', body: form });
      const uploaded = await uploadResponse.json();
      if (!uploadResponse.ok || !uploaded.url) throw new Error(uploaded.error || 'Upload failed');
      const messageBody = [replyPrefix.trim(), body.trim()].filter(Boolean).join('\n\n');
      if (messageBody.length > 5000) throw new Error('Please shorten your caption to fit the message limit.');
      await postMessage({ body: messageBody, mediaUrl: uploaded.url, mediaType, fileName: uploaded.filename || file.name, fileSize: file.size });
    } catch (reason) { setSendError(reason instanceof Error ? reason.message : 'Unable to send media'); }
    finally { setUploading(false); }
  }

  const items: SharedItem[] = [
    ...messages.map(message => ({ ...message, kind: 'message' as const, title: '' })),
    ...announcements.map(announcement => ({ ...announcement, kind: 'announcement' as const, sender_id: '', sender_name: 'FPO announcement', sender_role: '' })),
  ].sort((first, second) => new Date(first.created_at).getTime() - new Date(second.created_at).getTime() || first.id.localeCompare(second.id));

  return <section className={`flex min-h-0 flex-1 flex-col overflow-hidden ${adminMode ? 'h-[65dvh]' : ''}`}>
    <div ref={timeline} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4" role="log" aria-label="Group messages">
      {error && <p role="alert" className="text-sm text-red-700">{error}<button className="ml-2 underline" onClick={() => setVersion(value => value + 1)}>Retry</button></p>}
      {busy && <p role="status" className="text-center text-xs text-gray-500">Updating...</p>}
      {next !== null && <button disabled={busy} onClick={() => setOffset(next)} className="mx-auto block rounded-full bg-white px-4 py-2 text-xs text-brand-700">Load older messages</button>}
      {items.map(item => <article key={`${item.kind}:${item.id}`} className={`w-fit max-w-[85%] rounded-2xl p-3 shadow-sm ${item.sender_id === userId ? 'ml-auto rounded-tr-sm bg-[#d9fdd3]' : 'mr-auto rounded-tl-sm bg-white'}`}>
        <p className="text-xs font-bold text-brand-700">{item.sender_id === userId ? 'You' : item.sender_name}{['admin', 'superadmin', 'super_admin'].includes(item.sender_role || '') ? ' (FPO admin)' : ''}</p>
        {item.title && <h3 className="mt-1 font-bold">{item.title}</h3>}
        {item.kind === 'message' && item.media_url && item.media_type === 'image' && <a href={item.media_url} target="_blank" rel="noreferrer"><img src={item.media_url} alt={item.file_name || 'Photo shared in FPO group'} loading="lazy" className="mt-2 max-h-72 max-w-full rounded-xl object-contain"/></a>}
        {item.kind === 'message' && item.media_url && item.media_type === 'video' && <video src={item.media_url} controls playsInline className="mt-2 max-h-72 max-w-full rounded-xl"/>}
        {item.body && !(item.kind === 'message' && item.media_url && ['Photo', 'Video'].includes(item.body)) && <p className="whitespace-pre-wrap break-words text-sm">{item.body}</p>}
        <time className="mt-1 block text-right text-[10px] text-gray-500">{new Date(item.created_at).toLocaleString()}</time>
        {item.kind === 'announcement' && !readOnly && <button className="mt-2 text-xs font-bold text-brand-700" onClick={() => setAnnouncementReply({ title: item.title, sequence: Date.now() })}>Reply</button>}
      </article>)}
      {!busy && !error && !items.length && <p className="text-sm text-gray-500">Start a conversation with your fellow farmers.</p>}
    </div>
    {!readOnly ? <form className="shrink-0 space-y-2 border-t border-gray-200 bg-[#f0f2f5] p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:pb-3" onSubmit={sendText}>
      {activeReply && <div className="rounded-xl border-l-4 border-brand-600 bg-white p-3"><p className="text-xs font-bold text-brand-700">Replying to announcement</p><p className="break-words text-sm">{activeReply.title}</p><button type="button" disabled={sending || uploading} onClick={() => { setAnnouncementReply(null); onClearReply?.(); }} className="mt-1 text-xs font-bold text-gray-500">Send a normal message instead</button><p className="mt-1 text-xs text-gray-500">Your reply will be shared with this FPO farmer group.</p></div>}
      <input ref={imageInput} type="file" accept="image/*" className="hidden" onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void sendMedia(file, 'image'); }}/>
      <input ref={videoInput} type="file" accept="video/*" className="hidden" onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void sendMedia(file, 'video'); }}/>
      <div className="flex items-end gap-2">
        <div className="flex shrink-0 gap-1"><button type="button" disabled={sending || uploading} onClick={() => imageInput.current?.click()} aria-label="Attach photo" className="grid size-10 place-items-center rounded-xl bg-white text-brand-700 disabled:opacity-50"><ImagePlus size={19}/></button><button type="button" disabled={sending || uploading} onClick={() => videoInput.current?.click()} aria-label="Attach video" className="grid size-10 place-items-center rounded-xl bg-white text-brand-700 disabled:opacity-50"><Video size={19}/></button></div>
        <label className="min-w-0 flex-1 text-sm font-medium"><span className="sr-only">Message</span><textarea ref={composer} placeholder="Message" rows={1} maxLength={5000 - replyPrefix.length} disabled={sending || uploading} value={body} onChange={event => setBody(event.target.value)} className="block max-h-28 w-full resize-none overflow-y-auto rounded-xl border p-3"/></label>
        <button type="submit" disabled={sending || uploading || !body.trim()} className="rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{uploading ? 'Uploadingâ€¦' : sending ? 'Sendingâ€¦' : 'Send'}</button>
      </div>
      {sendError && <p role="alert" className="text-sm text-red-700">{sendError}</p>}
    </form> : <p className="p-3 text-sm text-gray-500">Inactive FPO: history is available; sending is disabled.</p>}
  </section>;
}


