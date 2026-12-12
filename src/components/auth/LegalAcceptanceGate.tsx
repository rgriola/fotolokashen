"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { hasAcceptedLegalDocuments, isProtectedPage } from "@/lib/legal";

export function LegalAcceptanceGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, isLoading, isError } = useAuth();
  const protectedPage = pathname !== null && isProtectedPage(pathname);
  const needsAcceptance = protectedPage && user && !hasAcceptedLegalDocuments(user);

  useEffect(() => {
    if (!needsAcceptance) return;
    const returnUrl = `${pathname}${window.location.search}${window.location.hash}`;
    window.location.replace(`/accept-terms?returnUrl=${encodeURIComponent(returnUrl)}`);
  }, [needsAcceptance, pathname]);

  if (pathname === null || (protectedPage && (isLoading || needsAcceptance))) {
    return <p role="status" className="p-4 text-muted-foreground">Checking account access...</p>;
  }
  if (protectedPage && isError) {
    return <p role="alert" className="p-4 text-destructive">Unable to check account access. Please reload and try again.</p>;
  }
  return children;
}
