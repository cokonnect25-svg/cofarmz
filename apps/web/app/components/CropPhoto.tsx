'use client';

import { useRef, useState } from 'react';
import { Maximize2, X } from 'lucide-react';

export default function CropPhoto({ src, name, className }: {
  src: string;
  name: string;
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        aria-label={`Enlarge photo of ${name}`}
        aria-haspopup="dialog"
        className={`relative block h-full w-full cursor-zoom-in focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-green-600 ${className ?? ''}`}
        onClick={event => {
          event.stopPropagation();
          dialog.current?.showModal();
          setOpen(true);
        }}
      >
        <img src={src} alt={name} className="h-full w-full object-cover" />
        <Maximize2 aria-hidden="true" className="absolute bottom-1 right-1 h-5 w-5 rounded bg-black/60 p-1 text-white" />
      </button>
      <dialog
        ref={dialog}
        aria-label={`Photo of ${name}`}
        onClose={() => setOpen(false)}
        onClick={event => {
          event.stopPropagation();
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
        className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-4xl rounded-2xl bg-gray-950 p-0 text-white backdrop:bg-black/80"
      >
        <div className="flex items-center justify-between gap-3 px-4 py-2">
          <span className="min-w-0 truncate font-semibold">{name}</span>
          <button type="button" aria-label="Close photo" onClick={() => dialog.current?.close()}
            className="shrink-0 rounded-full p-2 hover:bg-white/20">
            <X aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>
        {open && <img src={src} alt={name} className="max-h-[75dvh] w-full object-contain" />}
      </dialog>
    </>
  );
}
