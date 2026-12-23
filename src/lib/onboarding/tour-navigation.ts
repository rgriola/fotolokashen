import { ACTIONS, EVENTS, type EventData, type Step } from "react-joyride";

export const MISSING_TARGET_COMPLETION_STEP: Step = {
  target: "body",
  placement: "center",
  skipBeacon: true,
  title: "Tour complete",
  content:
    "Some tour tips aren't available on this page. Select Finish to complete the tour.",
  locale: { last: "Finish" },
};

export function getReadyTooltipStep({
  type,
  index,
}: Pick<EventData, "type" | "index">): number | null | undefined {
  if (type === EVENTS.TOOLTIP) return index;
  if (
    type === EVENTS.STEP_BEFORE ||
    type === EVENTS.STEP_AFTER ||
    type === EVENTS.TARGET_NOT_FOUND ||
    type === EVENTS.TOUR_END
  ) {
    return null;
  }
  return undefined;
}

export function needsTourCompletionFallback(
  { action, index, type }: Pick<EventData, "action" | "index" | "type">,
  stepCount: number,
) {
  return (
    type === EVENTS.TARGET_NOT_FOUND &&
    index === stepCount - 1 &&
    (action !== ACTIONS.PREV || index === 0)
  );
}

export function getNextTourStepIndex({
  action,
  index,
  type,
}: Pick<EventData, "action" | "index" | "type">) {
  if (type === EVENTS.TARGET_NOT_FOUND && index === 0) return 1;
  return Math.max(0, index + (action === ACTIONS.PREV ? -1 : 1));
}
