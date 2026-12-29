"use client";

import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchLink, TRPCClientError } from "@trpc/client";
import { ThemeProvider } from "next-themes";
import { useState } from "react";
import { toast } from "sonner";
import superjson from "superjson";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { api } from "@/lib/api";

const codeOf = (e: unknown) => (e instanceof TRPCClientError ? (e.data as { code?: string } | null)?.code : undefined);

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => {
    const qc: QueryClient = new QueryClient({
      defaultOptions: { queries: { staleTime: 20_000, retry: (n, e) => !codeOf(e) && n < 2 } },
      // Every change refreshes what is on screen and tells the person what happened.
      mutationCache: new MutationCache({
        onSuccess: (data, _input, _context, m) => {
          const summary = (data as { summary?: string } | undefined)?.summary;
          if (summary && !m.meta?.quiet) toast.success(summary);
          return qc.invalidateQueries();
        },
        onError: (e) => toast.error(e.message),
      }),
    });
    return qc;
  });
  const [trpc] = useState(() => api.createClient({ links: [httpBatchLink({ url: "/api/trpc", transformer: superjson, maxURLLength: 6000 })] }));
  return (
    // globals.css sets the colour scheme, so that print stays light.
    <ThemeProvider attribute="class" defaultTheme="light" storageKey="impala-theme" enableColorScheme={false} disableTransitionOnChange>
      <api.Provider client={trpc} queryClient={client}>
        <QueryClientProvider client={client}>
          <TooltipProvider delayDuration={250}>{children}</TooltipProvider>
          <Toaster position="bottom-right" />
        </QueryClientProvider>
      </api.Provider>
    </ThemeProvider>
  );
}
