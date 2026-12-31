"use client";

import {
  createContext,
  useContext,
  useState,
  useEffect,
  ReactNode,
} from "react";
import {
  Joyride,
  type EventData,
  STATUS,
  ACTIONS,
  EVENTS,
} from "react-joyride";
import { peopleSteps } from "@/lib/onboarding/peopleSteps";
import { ONBOARDING_CONFIG } from "@/lib/onboarding/constants";
import {
  getNextTourStepIndex,
  getReadyTooltipStep,
  MISSING_TARGET_COMPLETION_STEP,
  needsTourCompletionFallback,
} from "@/lib/onboarding/tour-navigation";
import { useAuth } from "@/lib/auth-context";

interface PeopleOnboardingContextValue {
  runTour: boolean;
  restartTour: () => void;
}

const PeopleOnboardingContext =
  createContext<PeopleOnboardingContextValue | null>(null);

export function usePeopleOnboarding() {
  const context = useContext(PeopleOnboardingContext);
  if (!context) {
    throw new Error(
      "usePeopleOnboarding must be used within PeopleOnboardingProvider",
    );
  }
  return context;
}

interface PeopleOnboardingProviderProps {
  children: ReactNode;
  peopleOnboardingCompleted?: boolean;
  onTourComplete?: () => void;
}

export function PeopleOnboardingProvider({
  children,
  peopleOnboardingCompleted = false,
  onTourComplete,
}: PeopleOnboardingProviderProps) {
  const { user } = useAuth();
  const [runTour, setRunTour] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [showCompletionFallback, setShowCompletionFallback] = useState(false);
  const [readyStepIndex, setReadyStepIndex] = useState<number | null>(null);
  const [isCompleted, setIsCompleted] = useState(peopleOnboardingCompleted);
  const tooltipReady = readyStepIndex === stepIndex;

  // Joyride mounts its tooltip before scrolling finishes; focus it once it is interactive.
  useEffect(() => {
    if (runTour && tooltipReady) {
      document
        .querySelector<HTMLElement>(
          "#react-joyride-portal [data-action=primary]",
        )
        ?.focus({ preventScroll: true });
    }
  }, [runTour, tooltipReady]);

  // Update local state when prop changes
  useEffect(() => {
    setIsCompleted(peopleOnboardingCompleted);
  }, [peopleOnboardingCompleted]);

  // Auto-start tour if not completed
  useEffect(() => {
    if (ONBOARDING_CONFIG.ENABLE_TOURS && user && !isCompleted) {
      // Small delay to ensure DOM elements are ready
      const timer = setTimeout(() => {
        setRunTour(true);
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [user, isCompleted]);

  const handleJoyrideCallback = (data: EventData) => {
    const { status, action, index, type } = data;

    const readyStep = getReadyTooltipStep(data);
    if (readyStep !== undefined) setReadyStepIndex(readyStep);

    if (
      type === EVENTS.TOUR_END &&
      (status === STATUS.FINISHED || status === STATUS.SKIPPED)
    ) {
      setRunTour(false);
      setStepIndex(0);
      setShowCompletionFallback(false);

      // Mark onboarding as complete
      if (status === STATUS.FINISHED) {
        console.log("People tour finished, marking as complete...");
        setIsCompleted(true); // Update local state immediately
        fetch("/api/onboarding/people/complete", {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
          },
        })
          .then(async (response) => {
            const data = await response.json();
            console.log("People API response:", response.status, data);
            if (!response.ok) {
              throw new Error(data.error || "Failed to update");
            }
            // Notify parent component
            if (onTourComplete) {
              onTourComplete();
            }
          })
          .catch((err) => {
            console.error("Failed to mark people onboarding complete:", err);
            console.error("Error details:", err.message);
          });
      }
    } else if (type === EVENTS.STEP_AFTER && action === ACTIONS.CLOSE) {
      setRunTour(false);
      setStepIndex(0);
      setShowCompletionFallback(false);
    } else if (type === EVENTS.STEP_AFTER || type === EVENTS.TARGET_NOT_FOUND) {
      if (needsTourCompletionFallback(data, peopleSteps.length)) {
        setShowCompletionFallback(true);
      }
      setStepIndex(getNextTourStepIndex({ action, index, type }));
    }
  };

  const restartTour = () => {
    setStepIndex(0);
    setShowCompletionFallback(false);
    setReadyStepIndex(null);
    setRunTour(true);
  };

  return (
    <PeopleOnboardingContext.Provider value={{ runTour, restartTour }}>
      {children}
      <Joyride
        steps={
          showCompletionFallback
            ? [...peopleSteps, MISSING_TARGET_COMPLETION_STEP]
            : peopleSteps
        }
        run={runTour}
        stepIndex={stepIndex}
        continuous
        scrollToFirstStep
        onEvent={handleJoyrideCallback}
        options={{
          buttons: ["back", "close", "primary", "skip"],
          showProgress: true,
          blockTargetInteraction: true,
          overlayClickAction: tooltipReady ? "close" : false,
          primaryColor: "#4f46e5",
          zIndex: 10000,
        }}
        styles={{
          tooltip: { visibility: tooltipReady ? "visible" : "hidden" },
        }}
      />
    </PeopleOnboardingContext.Provider>
  );
}
