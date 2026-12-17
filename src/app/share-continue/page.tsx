"use client";

import { useEffect, useState } from "react";
import { SHARE_RETURN_KEY } from "@/lib/share-return";

export default function ShareContinuePage() {
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const token = sessionStorage.getItem(SHARE_RETURN_KEY);
      if (!token || !/^[A-Za-z0-9_-]{22}$/.test(token)) {
        setError("The share link could not be restored. Please open it again.");
        return;
      }
      sessionStorage.removeItem(SHARE_RETURN_KEY);
      window.location.replace(`/s/${token}`);
    } catch (error) {
      console.error("Could not restore share link:", error);
      setError("The share link could not be restored. Please open it again.");
    }
  }, []);

  return error ? (
    <p role="alert" className="p-4 text-destructive">
      {error}
    </p>
  ) : (
    <p role="status" className="p-4 text-muted-foreground">
      Returning to the shared location...
    </p>
  );
}
