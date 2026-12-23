"use client";

import { useEffect } from "react";
import { Joyride, type EventData, STATUS, EVENTS } from "react-joyride";
import { useOnboarding } from "./OnboardingProvider";
import { ONBOARDING_STEPS } from "./onboarding-steps";
import "./onboarding-fix.css";

export function OnboardingTour() {
  const { isRunning, endTour } = useOnboarding();

  // Prevent body scroll/layout shifts during tour
  useEffect(() => {
    if (isRunning) {
      const bodyOverflow = document.body.style.overflow;
      const htmlOverflow = document.documentElement.style.overflow;
      document.body.classList.add("react-joyride-running");

      // Aggressively prevent scrollbar from appearing with MutationObserver
      const observer = new MutationObserver((mutations) => {
        mutations.forEach((mutation) => {
          if (
            mutation.type === "attributes" &&
            mutation.attributeName === "style"
          ) {
            const body = mutation.target as HTMLElement;
            // Force overflow hidden to prevent scrollbar
            if (body.style.overflow !== "hidden") {
              body.style.overflow = "hidden";
            }
          }
        });
      });

      observer.observe(document.body, {
        attributes: true,
        attributeFilter: ["style"],
      });

      // Lock body overflow to hidden (no scrollbar ever)
      document.body.style.overflow = "hidden";
      document.documentElement.style.overflow = "hidden";

      return () => {
        observer.disconnect();
        document.body.classList.remove("react-joyride-running");
        document.body.style.overflow = bodyOverflow;
        document.documentElement.style.overflow = htmlOverflow;
      };
    }
  }, [isRunning]);

  const handleJoyrideCallback = (data: EventData) => {
    const { status, type } = data;

    // Handle tour completion
    if (
      type === EVENTS.TOUR_END &&
      (status === STATUS.FINISHED || status === STATUS.SKIPPED)
    ) {
      endTour();
    }
  };

  return (
    <Joyride
      steps={ONBOARDING_STEPS}
      run={isRunning}
      continuous
      scrollToFirstStep={false}
      onEvent={handleJoyrideCallback}
      options={{
        buttons: ["back", "close", "primary", "skip"],
        showProgress: true,
        skipScroll: true,
        hideOverlay: true,
        overlayClickAction: false,
        blockTargetInteraction: true,
        spotlightPadding: 8,
        zIndex: 10000,
        primaryColor: "#4F46E5",
        backgroundColor: "#ffffff",
        textColor: "#1F2937",
        overlayColor: "#00000080",
        arrowColor: "#ffffff",
        arrowSize: 8,
        arrowBase: 24,
      }}
      styles={{
        buttonPrimary: {
          backgroundColor: "#4F46E5",
          fontSize: 14,
          borderRadius: 6,
        },
        buttonBack: {
          color: "#6B7280",
          fontSize: 14,
        },
        buttonSkip: {
          color: "#6B7280",
          fontSize: 14,
        },
        tooltip: {
          borderRadius: 8,
          padding: 20,
          transition: "none",
          animation: "none",
        },
        tooltipTitle: {
          fontSize: 18,
          fontWeight: 600,
        },
        tooltipContent: {
          padding: "12px 0",
          fontSize: 14,
        },
        overlay: {
          transition: "none",
          animation: "none",
        },
      }}
      locale={{
        back: "Back",
        close: "Close",
        last: "Finish",
        next: "Next",
        skip: "Skip",
      }}
    />
  );
}
