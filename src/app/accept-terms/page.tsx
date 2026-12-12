"use client";

import Link from "next/link";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { OnboardingProvider } from "@/components/onboarding/OnboardingProvider";
import { TermsModal } from "@/components/onboarding/TermsModal";
import { DeleteAccountSection } from "@/components/profile/DeleteAccountSection";
import { legalReturnUrl } from "@/lib/legal";

const pendingLegalStatus = {
  onboardingCompleted: false,
  onboardingSkipped: false,
  onboardingStep: null,
  termsAccepted: false,
};

function AcceptTermsContent() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const returnUrl = legalReturnUrl(searchParams.get("returnUrl"));

  return (
    <ProtectedRoute>
      {searchParams.get("action") === "delete-account" ? (
        <div className="mx-auto w-full max-w-xl space-y-4 p-4">
          <Link href={`/accept-terms?returnUrl=${encodeURIComponent(returnUrl)}`} className="text-primary underline">
            Back to terms acceptance
          </Link>
          <DeleteAccountSection />
        </div>
      ) : (
        <OnboardingProvider userOnboardingStatus={pendingLegalStatus}>
          <TermsModal
            deleteAccountUrl={`/accept-terms?action=delete-account&returnUrl=${encodeURIComponent(returnUrl)}`}
            onAccepted={async () => {
              await queryClient.invalidateQueries({ queryKey: ["currentUser"] });
              window.location.replace(returnUrl);
            }}
          />
        </OnboardingProvider>
      )}
    </ProtectedRoute>
  );
}

export default function AcceptTermsPage() {
  return (
    <Suspense fallback={<p role="status" className="p-4 text-muted-foreground">Loading terms...</p>}>
      <AcceptTermsContent />
    </Suspense>
  );
}
