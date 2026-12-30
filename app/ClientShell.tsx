'use client';

import { type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { DataContextProvider, useDataContext } from '@/context/DataContext';
import { ChatWidget } from '@/components/ChatWidget';

function AggregateChat() {
  const { summary } = useDataContext();
  // Reset messages, pending requests and unsent drafts when the report scope changes.
  return summary ? <ChatWidget key={summary} /> : null;
}

export function ClientShell({ children }: { children: ReactNode }) {
  const path = usePathname().replace(/\/$/, '') || '/';
  return (
    <DataContextProvider key={path} path={path}>
      {children}
      <AggregateChat />
    </DataContextProvider>
  );
}
