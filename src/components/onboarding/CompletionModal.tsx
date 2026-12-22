"use client";

import { useOnboarding } from "./OnboardingProvider";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export function CompletionModal() {
  const { showCompletionModal, dismissCompletion } = useOnboarding();

  const handleClose = () => {
    dismissCompletion();
  };

  // Only show if just completed (not on page reload)
  if (!showCompletionModal) {
    return null;
  }

  return (
    <Dialog open={showCompletionModal} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-2xl font-bold text-center">
            🎉 You&apos;re All Set!
          </DialogTitle>
          <div className="text-center pt-4 space-y-4">
            <DialogDescription className="text-base text-foreground">
              You&apos;ve completed the map tour. Ready to start saving your
              favorite locations?
            </DialogDescription>

            {/* Info box about additional tours */}
            <div className="bg-primary/10 border border-primary/20 rounded-lg p-4 text-left">
              <p className="text-sm font-medium text-primary mb-2">
                ℹ️ More Tours Available
              </p>
              <p className="text-xs text-primary">
                When you visit the <strong>Locations</strong> or{" "}
                <strong>Friends</strong> pages for the first time, you&apos;ll
                see additional guided tours to help you explore those features.
              </p>
            </div>

            <p className="text-sm text-muted-foreground">
              💡 Tip: You can restart any tour anytime from your profile menu.
            </p>
          </div>
        </DialogHeader>

        <DialogFooter className="justify-center">
          <Button
            onClick={handleClose}
            className="bg-primary hover:bg-primary/90"
          >
            Start Exploring →
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
