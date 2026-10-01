'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';

/**
 * Client bootstrap for the ops console.
 *
 * The query client is created once per layout. Its defaults match the console's
 * rhythm: metrics are read fresh enough to matter (30s stale, 60s refetch) but
 * not so eagerly that ten open tabs hammer the backend on every keystroke.
 */
export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchInterval: 60_000,
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      }),
  );

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}