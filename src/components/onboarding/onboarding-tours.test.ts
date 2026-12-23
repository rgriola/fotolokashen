import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ACTIONS,
  EVENTS,
  STATUS,
  type EventData,
  type Props,
} from "react-joyride";
import {
  getNextTourStepIndex,
  getReadyTooltipStep,
  needsTourCompletionFallback,
} from "@/lib/onboarding/tour-navigation";
import { LocationsOnboardingProvider } from "./LocationsOnboardingProvider";
import { PeopleOnboardingProvider } from "./PeopleOnboardingProvider";
import { OnboardingTour } from "./OnboardingTour";

const captured = vi.hoisted(() => ({
  props: null as import("react-joyride").Props | null,
  endTour: vi.fn(),
}));

vi.mock("react-joyride", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-joyride")>()),
  Joyride: (props: Props) => {
    captured.props = props;
    return null;
  },
}));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "user-1" } }),
}));
vi.mock("./OnboardingProvider", () => ({
  useOnboarding: () => ({ isRunning: true, endTour: captured.endTour }),
}));

function renderTour(component: ReactNode): Props {
  captured.props = null;
  renderToStaticMarkup(component);
  if (!captured.props) throw new Error("Tour was not rendered");
  return captured.props;
}

function emit(
  props: Props,
  type: EventData["type"],
  status: EventData["status"],
) {
  props.onEvent?.({ type, status } as EventData, {} as never);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  captured.endTour.mockReset();
});

describe("onboarding tours", () => {
  it("only enables a tooltip after Joyride reports that step ready", () => {
    expect(
      getReadyTooltipStep({ type: EVENTS.SCROLL_START, index: 1 }),
    ).toBeUndefined();
    expect(getReadyTooltipStep({ type: EVENTS.TOOLTIP, index: 1 })).toBe(1);
    expect(
      getReadyTooltipStep({ type: EVENTS.STEP_AFTER, index: 1 }),
    ).toBeNull();
    expect(
      getReadyTooltipStep({ type: EVENTS.TARGET_NOT_FOUND, index: 1 }),
    ).toBeNull();
    expect(getReadyTooltipStep({ type: EVENTS.TOOLTIP, index: 1 })).not.toBe(2);
  });

  it("moves backwards correctly and skips missing targets in the current direction", () => {
    expect(
      getNextTourStepIndex({
        index: 2,
        action: ACTIONS.PREV,
        type: EVENTS.STEP_AFTER,
      }),
    ).toBe(1);
    expect(
      getNextTourStepIndex({
        index: 2,
        action: ACTIONS.NEXT,
        type: EVENTS.STEP_AFTER,
      }),
    ).toBe(3);
    expect(
      getNextTourStepIndex({
        index: 0,
        action: ACTIONS.PREV,
        type: EVENTS.TARGET_NOT_FOUND,
      }),
    ).toBe(1);
  });

  it("completes the map tour only on a terminal event", () => {
    const props = renderTour(createElement(OnboardingTour));
    expect(props.options).toMatchObject({
      showProgress: true,
      skipScroll: true,
      hideOverlay: true,
      buttons: ["back", "close", "primary", "skip"],
    });
    emit(props, EVENTS.STEP_AFTER, STATUS.FINISHED);
    expect(captured.endTour).not.toHaveBeenCalled();
    emit(props, EVENTS.TOUR_END, STATUS.SKIPPED);
    expect(captured.endTour).toHaveBeenCalledOnce();
  });

  it("requires an explicit finish when the last target is unavailable", () => {
    expect(
      needsTourCompletionFallback(
        { type: EVENTS.TARGET_NOT_FOUND, action: ACTIONS.NEXT, index: 5 },
        6,
      ),
    ).toBe(true);
    expect(
      needsTourCompletionFallback(
        { type: EVENTS.TARGET_NOT_FOUND, action: ACTIONS.PREV, index: 5 },
        6,
      ),
    ).toBe(false);
    expect(
      needsTourCompletionFallback(
        { type: EVENTS.TARGET_NOT_FOUND, action: ACTIONS.NEXT, index: 4 },
        6,
      ),
    ).toBe(false);
    expect(
      needsTourCompletionFallback(
        { type: EVENTS.STEP_AFTER, action: ACTIONS.NEXT, index: 5 },
        6,
      ),
    ).toBe(false);
  });

  it.each([
    ["locations", LocationsOnboardingProvider],
    ["people", PeopleOnboardingProvider],
  ] as const)(
    "persists %s completion but not skipped tours",
    async (page, Provider) => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({}),
      });
      vi.stubGlobal("fetch", fetchMock);
      const onTourComplete = vi.fn();
      const providerProps = { onTourComplete, children: null };
      const props = renderTour(createElement(Provider, providerProps));

      expect(props.options).toMatchObject({
        showProgress: true,
        buttons: ["back", "close", "primary", "skip"],
        overlayClickAction: false,
      });
      expect(props.styles?.tooltip).toMatchObject({ visibility: "hidden" });
      expect(props.steps[0].skipBeacon).toBe(true);
      emit(props, EVENTS.TOUR_END, STATUS.SKIPPED);
      expect(fetchMock).not.toHaveBeenCalled();
      emit(props, EVENTS.TOUR_END, STATUS.FINISHED);
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/onboarding/${page}/complete`,
        expect.objectContaining({ method: "POST", credentials: "include" }),
      );
      await vi.waitFor(() => expect(onTourComplete).toHaveBeenCalledOnce());
    },
  );
});
