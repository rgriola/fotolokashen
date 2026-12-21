"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { SHARE_RETURN_KEY } from "@/lib/share-return";

export default function UnavailableShareLink({
  token,
  continuePath = "/login",
}: {
  token?: string;
  continuePath?: "/login" | "/accept-terms";
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  const continueToAccount = () => {
    if (!token) return;
    try {
      sessionStorage.setItem(SHARE_RETURN_KEY, token);
      router.push(`${continuePath}?returnUrl=%2Fshare-continue`);
    } catch (error) {
      console.error("Could not save share link for sign-in:", error);
      setError("Unable to continue. Please enable browser storage and try again.");
    }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6 text-center">
      <h1 className="text-2xl font-semibold">Share link unavailable</h1>
      <p className="mt-3 text-muted-foreground">
        This link may have expired, been revoked, or require permission.
        Ask the owner if you need access.
      </p>
      {token && (
        <button type="button" className="mt-4 text-primary underline" onClick={continueToAccount}>
          {continuePath === "/accept-terms" ? "Accept terms to check access" : "Sign in to check access"}
        </button>
      )}
      {error && <p role="alert" className="mt-2 text-destructive">{error}</p>}
      <Link href="/" className="mt-6 text-primary underline">
        Go to fotolokashen
      </Link>
    </main>
  );
}
