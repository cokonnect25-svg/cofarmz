'use client';

import { ChevronRight, Menu, X } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';

const quickActions = [
  { href: '/posts', label: 'New Post', icon: 'ph-note-pencil', description: 'Share an update with CoFarmz' },
  { href: '/my-reels?action=upload', label: 'Upload Reel', icon: 'ph-video-camera', description: 'Share a farming video' },
  { href: '/rent-machinery', label: 'Add Equipment', icon: 'ph-tractor', description: 'List your machinery for rent' },
  { href: '/user-profile?addCrop=true', label: 'Add Crop', icon: 'ph-plant', description: 'Add your crop details' },
];

interface SideNavProps {
  links: { href: string; label: string; icon: string }[];
  pathname: string | null;
  isAuthenticated: boolean;
  onOpen: () => void;
}

export default function SideNav({ links, pathname, isAuthenticated, onOpen }: SideNavProps) {
  const drawer = useRef<HTMLDialogElement>(null);
  const [isOpen, setIsOpen] = useState(false);

  const closeDrawer = () => drawer.current?.close();

  return (
    <>
      <button
        type="button"
        aria-label="Open navigation menu"
        aria-haspopup="dialog"
        aria-controls="cofarmz-side-nav"
        aria-expanded={isOpen}
        onClick={() => {
          drawer.current?.showModal();
          setIsOpen(true);
          onOpen();
        }}
        className="grid size-11 shrink-0 place-items-center rounded-xl bg-green-50 text-green-800 transition-colors hover:bg-green-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-700"
      >
        <Menu size={22} aria-hidden="true" />
      </button>

      <dialog
        id="cofarmz-side-nav"
        ref={drawer}
        aria-labelledby="cofarmz-side-nav-title"
        onClose={() => setIsOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeDrawer();
        }}
        className="fixed inset-y-0 left-0 right-auto m-0 h-full max-h-none w-[min(22rem,90vw)] max-w-none overflow-y-auto overscroll-contain bg-white p-0 text-gray-900 shadow-2xl backdrop:bg-gray-950/50"
      >
        <div
          className="min-h-full"
          style={{
            paddingLeft: 'env(safe-area-inset-left)',
            paddingBottom: 'env(safe-area-inset-bottom)',
          }}
        >
          <header className="border-b border-green-100 bg-green-50" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
            <div className="flex items-center gap-3 px-4 py-4">
              <img src="/assets/cofarmz-logo.png" alt="" className="size-10 rounded-full border border-green-200 bg-white object-cover" />
              <h2 id="cofarmz-side-nav-title" className="flex-1 text-lg font-black tracking-tight text-green-950">CoFarmz</h2>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={closeDrawer}
                className="grid size-11 place-items-center rounded-xl text-green-800 hover:bg-green-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-700"
              >
                <X size={21} aria-hidden="true" />
              </button>
            </div>
          </header>

          <nav aria-label="Side navigation" className="space-y-4 p-4">
            {isAuthenticated && (
              <section aria-labelledby="cofarmz-actions-title">
                <h3 id="cofarmz-actions-title" className="px-2 pb-2 text-xs font-bold uppercase tracking-wider text-green-800">Quick Actions</h3>
                <ul className="space-y-1 rounded-2xl border border-green-100 bg-green-50/50 p-1.5">
                  {quickActions.map(({ href, label, icon, description }) => (
                    <li key={href}>
                      <Link
                        href={href}
                        onClick={closeDrawer}
                        className="flex items-center gap-3 rounded-xl px-2.5 py-2.5 hover:bg-green-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-700"
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-green-100 text-green-800">
                          <i className={'ph-bold ' + icon + ' text-lg'} aria-hidden="true" />
                        </span>
                        <span className="flex-1">
                          <span className="block text-sm font-bold">{label}</span>
                          <span className="block text-xs text-gray-600">{description}</span>
                        </span>
                        <ChevronRight size={16} className="shrink-0 text-green-700" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <ul className="space-y-1">
              {links.map(({ href, label, icon }) => {
                const active = pathname === href;
                return (
                  <li key={href}>
                    <Link
                      href={href}
                      aria-current={active ? 'page' : undefined}
                      onClick={closeDrawer}
                      className={'flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-700 ' +
                        (active ? 'bg-green-100 text-green-900' : 'text-gray-700 hover:bg-green-50 hover:text-green-800')}
                    >
                      <i className={(active ? 'ph-fill ' : 'ph ') + icon + ' text-lg'} aria-hidden="true" />
                      {label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
      </dialog>
    </>
  );
}
