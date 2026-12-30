'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { ChevronDown } from 'lucide-react';
import { ThemeToggle } from './ThemeToggle';

const groups = [
  ['Sales & menu', [
    ['/explorer', 'Explorer'], ['/dayparts', 'Time of Day'], ['/compare', 'Compare'],
    ['/specials', 'Specials'], ['/leagues', 'Leagues'], ['/bowling', 'Bowling activity'],
  ]],
  ['Demand', [['/reservations', 'Reservations'], ['/holidays', 'Holidays']]],
  ['Staff', [['/employees', 'Employees'], ['/gratuity', 'Gratuity']]],
  ['Transactions', [['/payments', 'Payments'], ['/tickets', 'Tickets']]],
] as const;

export function Nav() {
  const pathname = usePathname();
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const panel = menu.current!;
    panel.open = false;
    function dismiss(event: Event) {
      if (!panel.contains(event.target as Node)) panel.open = false;
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [pathname]);

  const link = 'block rounded-lg px-2 py-2 hover:bg-overlay/5 hover:text-foreground aria-[current=page]:text-accent aria-[current=page]:bg-accent/10';
  return (
    <nav aria-label="Main" className="sticky top-0 z-50 border-b border-border bg-background/95 backdrop-blur">
      <div className="relative mx-auto flex h-14 max-w-6xl items-center gap-1 px-3 text-xs font-medium text-secondary sm:gap-3 sm:px-6 sm:text-sm">
        <Link href="/" className="mr-auto">
          <Image src="/concourse-logo-trans.png" alt="Concourse" width={108} height={48}
            className="h-7 w-auto object-contain sm:h-9" priority />
        </Link>
        <Link href="/" className={link} aria-current={pathname === '/' ? 'page' : undefined}>Home</Link>
        <details ref={menu} className="group" onKeyDown={event => {
          if (event.key === 'Escape' && event.currentTarget.open) {
            event.currentTarget.open = false;
            event.currentTarget.querySelector('summary')?.focus();
          }
        }}>
          <summary className="flex cursor-pointer list-none items-center gap-1 rounded-lg px-2 py-2 hover:bg-overlay/5 group-open:bg-overlay/5 [&::-webkit-details-marker]:hidden">
            Reports &amp; tools <ChevronDown aria-hidden className="size-4 group-open:rotate-180" />
          </summary>
          <div className="absolute right-3 top-full mt-1 grid max-h-[calc(100dvh-5rem)] w-[min(24rem,calc(100vw-1.5rem))] grid-cols-2 gap-3 overflow-y-auto rounded-xl border border-border bg-card p-3 text-sm shadow-xl sm:right-6">
            {groups.map(([heading, links]) => (
              <section key={heading}>
                <h2 className="px-2 py-1 text-xs font-semibold text-foreground">{heading}</h2>
                {links.map(([href, label]) => (
                  <Link key={href} href={href} className={link}
                    aria-current={pathname === href || pathname.startsWith(`${href}/`) ? 'page' : undefined}
                    onClick={() => { menu.current!.open = false; }}>
                    {label}
                  </Link>
                ))}
              </section>
            ))}
          </div>
        </details>
        <ThemeToggle />
      </div>
    </nav>
  );
}
