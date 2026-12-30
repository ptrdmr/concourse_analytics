'use client';

import { useId, useRef, useState, useLayoutEffect, type ReactNode } from 'react';
import { Info } from 'lucide-react';

export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    if (!open) return;
    function position() {
      const box = trigger.current?.getBoundingClientRect();
      const tip = panel.current;
      if (!box || !tip) return;
      const gap = 10;
      const left = box.left + box.width / 2 - tip.offsetWidth / 2;
      const top = box.bottom + gap + tip.offsetHeight < window.innerHeight
        ? box.bottom + gap : box.top - tip.offsetHeight - gap;
      tip.style.left = `${Math.max(gap, Math.min(left, document.documentElement.clientWidth - tip.offsetWidth - gap))}px`;
      tip.style.top = `${Math.max(gap, top)}px`;
    }
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [open]);

  return <>
    <button type="button" ref={trigger} popoverTarget={id} aria-label={`About ${label}`}
      aria-describedby={open ? id : undefined}
      className="inline-flex size-7 shrink-0 cursor-help items-center justify-center rounded-full align-middle text-current opacity-80 hover:bg-current/10 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-1 print:hidden">
      <Info size={16} aria-hidden="true" />
    </button>
    <span id={id} ref={panel} popover="auto" role="note"
      onToggle={event => setOpen(event.currentTarget.matches(':popover-open'))}
      className="fixed inset-auto m-0 max-h-[70dvh] w-80 max-w-[calc(100vw-20px)] overflow-auto whitespace-normal rounded-xl border border-border-hover bg-card p-4 text-left font-sans text-sm font-normal normal-case leading-relaxed tracking-normal text-foreground shadow-xl"
      style={{ visibility: open ? 'visible' : 'hidden' }}>
      <strong className="mb-1 block">{label}</strong>
      {children}
    </span>
  </>;
}
