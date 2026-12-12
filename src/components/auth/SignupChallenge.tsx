"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      size: "flexible";
      callback: (token: string) => void;
      "expired-callback": () => void;
      "timeout-callback": () => void;
      "error-callback": () => void;
    },
  ) => string;
  remove: (widgetId: string) => void;
  reset: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

interface SignupChallengeProps {
  onToken: (token: string | null) => void;
  resetKey: number;
}

export function SignupChallenge({ onToken, resetKey }: SignupChallengeProps) {
  const container = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

  useEffect(() => {
    if (ready || !siteKey) return;
    const timer = setTimeout(() => {
      setError(
        "The security check is taking too long. Please reload this page.",
      );
    }, 15000);
    return () => clearTimeout(timer);
  }, [ready, siteKey]);

  useEffect(() => {
    if (!ready || !siteKey || !container.current || !window.turnstile) return;
    const turnstile = window.turnstile;
    const widgetId = turnstile.render(container.current, {
      sitekey: siteKey,
      action: "signup",
      size: "flexible",
      callback: (token) => {
        setError(null);
        onToken(token);
      },
      "expired-callback": () => {
        onToken(null);
        setError("The security check expired. Please try again.");
      },
      "timeout-callback": () => {
        onToken(null);
        setError("The security check timed out. Please try again.");
      },
      "error-callback": () => {
        onToken(null);
        setError("The security check failed to load. Please try again.");
      },
    });
    widget.current = widgetId;
    return () => {
      turnstile.remove(widgetId);
      widget.current = null;
    };
  }, [ready, siteKey, onToken]);

  useEffect(() => {
    if (resetKey > 0 && widget.current !== null) {
      window.turnstile?.reset(widget.current);
    }
  }, [resetKey]);

  if (!siteKey) {
    return (
      <p className="text-sm text-destructive" role="alert">
        The security check is unavailable. Please try again later.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        onReady={() => {
          setError(null);
          setReady(true);
        }}
        onError={() => {
          onToken(null);
          setError(
            "The security check failed to load. Please reload this page.",
          );
        }}
      />
      <div ref={container} />
      {!ready && !error && (
        <p className="text-sm text-muted-foreground" role="status">
          Loading security check...
        </p>
      )}
      {error && (
        <div role="alert" className="space-y-2">
          <p className="text-sm text-destructive">{error}</p>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (!ready) {
                window.location.reload();
                return;
              }
              setError(null);
              onToken(null);
              if (widget.current !== null) {
                window.turnstile?.reset(widget.current);
              }
            }}
          >
            Try security check again
          </Button>
        </div>
      )}
    </div>
  );
}
