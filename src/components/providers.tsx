"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
// import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { AuthProvider } from "@/lib/auth-context";
import { ReactNode, useState } from "react";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { LegalAcceptanceGate } from "@/components/auth/LegalAcceptanceGate";

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000, // 1 minute
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <LegalAcceptanceGate>{children}</LegalAcceptanceGate>
      </AuthProvider>
      <SpeedInsights
        beforeSend={(event) =>
          new URL(event.url).pathname.startsWith("/s/") ? null : event
        }
      />
      {/* <ReactQueryDevtools initialIsOpen={false} /> */}
    </QueryClientProvider>
  );
}
