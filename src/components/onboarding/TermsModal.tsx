"use client";

import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { useOnboarding } from "./OnboardingProvider";
import { MarkdownContent } from "@/components/markdown/MarkdownContent";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";

export function TermsModal({
  onAccepted,
  deleteAccountUrl,
}: {
  onAccepted?: () => void | Promise<void>;
  deleteAccountUrl?: string;
}) {
  const { logout } = useAuth();
  const { showTermsModal, setShowTermsModal } = useOnboarding();
  const [hasScrolledToBottom, setHasScrolledToBottom] = useState(false);
  const [isChecked, setIsChecked] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [termsContent, setTermsContent] = useState<string>("");
  const [privacyContent, setPrivacyContent] = useState<string>("");
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Fetch markdown content when modal opens
  useEffect(() => {
    if (showTermsModal && !termsContent) {
      fetch("/api/content/legal")
        .then((res) => {
          if (!res.ok) throw new Error("Failed to load legal documents");
          return res.json();
        })
        .then((data) => {
          if (typeof data.termsContent !== "string" || !data.termsContent ||
              typeof data.privacyContent !== "string" || !data.privacyContent) {
            throw new Error("Legal documents are unavailable");
          }
          setTermsContent(data.termsContent);
          setPrivacyContent(data.privacyContent);
        })
        .catch((error: unknown) => {
          console.error("Loading legal documents failed:", error);
          setError("Failed to load terms. Please try again.");
        });
    }
  }, [showTermsModal, termsContent]);

  const handleScroll = () => {
    if (!scrollContainerRef.current) return;

    const { scrollTop, scrollHeight, clientHeight } =
      scrollContainerRef.current;
    const scrollPercentage = (scrollTop + clientHeight) / scrollHeight;

    if (scrollPercentage > 0.9 && !hasScrolledToBottom) {
      setHasScrolledToBottom(true);
    }
  };

  const handleAccept = async () => {
    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/onboarding/accept-terms", {
        method: "POST",
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error("Failed to accept terms");
      }

      // Close terms modal and reload to update user status
      if (onAccepted) {
        await onAccepted();
      } else {
        setShowTermsModal(false);
        window.location.reload();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={showTermsModal} modal>
      <DialogContent
        className="max-w-4xl max-h-[90dvh] flex flex-col [&>button]:hidden"
        onPointerDownOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="text-2xl font-bold">
            Terms of Service & Privacy Policy
          </DialogTitle>
          <DialogDescription>
            Please read and accept our terms to continue using fotolokashen
          </DialogDescription>
        </DialogHeader>

        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="flex-1 min-h-0 overflow-y-auto p-6 bg-muted rounded-lg border border-border space-y-6"
        >
          {termsContent ? (
            <MarkdownContent content={termsContent} />
          ) : (
            <p className="text-muted-foreground">Loading terms...</p>
          )}
          <hr className="border-border" />
          {privacyContent ? (
            <MarkdownContent content={privacyContent} />
          ) : (
            <p className="text-muted-foreground">Loading privacy policy...</p>
          )}
          <div className="h-12" />{" "}
          {/* Bottom spacer for better scroll experience */}
        </div>

        {error && (
          <div className="bg-destructive/10 border border-destructive/20 text-destructive px-4 py-3 rounded-lg text-sm">
            {error}
            <Button
              onClick={() => setError(null)}
              variant="ghost"
              size="sm"
              className="ml-2 text-destructive hover:text-destructive"
            >
              Dismiss
            </Button>
          </div>
        )}

        <div className="shrink-0 space-y-4 pt-4 border-t border-border">
          <div className="flex items-center space-x-3">
            <Checkbox
              id="terms-checkbox"
              variant="confirmation"
              checked={isChecked}
              onCheckedChange={(checked) => setIsChecked(checked === true)}
              disabled={!hasScrolledToBottom || !termsContent || !privacyContent}
            />
            <label
              htmlFor="terms-checkbox"
              className={`text-sm leading-relaxed ${
                hasScrolledToBottom
                  ? "text-foreground"
                  : "text-muted-foreground"
              }`}
            >
              I have read and accept the Terms of Service and Privacy Policy
              {!hasScrolledToBottom && (
                <span className="block text-xs text-muted-foreground mt-1">
                  Please scroll to the bottom to enable this checkbox
                </span>
              )}
            </label>
          </div>

          <Button
            onClick={handleAccept}
            disabled={!isChecked || isLoading || !termsContent || !privacyContent}
            className={`w-full ${isChecked ? "bg-success text-success-foreground hover:bg-success/90" : ""}`}
            size="lg"
          >
            {isLoading ? "Accepting..." : "Accept & Continue"}
          </Button>
          {deleteAccountUrl && (
            <div className="flex items-center justify-between gap-4">
              <Button
                variant="outline"
                onClick={() => {
                  void logout().catch((error: unknown) => {
                    console.error("Sign out from terms acceptance failed:", error);
                    setError("Could not sign out. Please try again.");
                  });
                }}
              >
                Sign out
              </Button>
              <Link href={deleteAccountUrl} className="text-sm text-destructive underline">
                Delete my account instead
              </Link>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
