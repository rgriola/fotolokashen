import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMarkerHover } from "./markerHover";

describe("marker hover preview", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("stays open across the gap to the preview and closes after leaving", () => {
    const onChange = vi.fn();
    const hover = createMarkerHover(onChange);
    hover.enterMarker("one");
    hover.leaveMarker("one");
    vi.advanceTimersByTime(200);
    hover.enterPreview();
    vi.advanceTimersByTime(500);
    expect(onChange).toHaveBeenLastCalledWith("one");

    hover.leavePreview();
    vi.advanceTimersByTime(300);
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("does not let an old marker's leave close a newer preview", () => {
    const onChange = vi.fn();
    const hover = createMarkerHover(onChange);
    hover.enterMarker("one");
    hover.leaveMarker("one");
    hover.enterMarker("two");
    hover.leaveMarker("one");
    vi.advanceTimersByTime(500);
    expect(onChange).toHaveBeenLastCalledWith("two");
  });

  it("keeps a focused preview open until focus and pointer leave", () => {
    const onChange = vi.fn();
    const hover = createMarkerHover(onChange);
    hover.enterMarker("one");
    hover.leaveMarker("one");
    hover.focusPreview();
    hover.enterMarker("two");
    vi.advanceTimersByTime(500);
    expect(onChange).toHaveBeenLastCalledWith("one");
    hover.blurPreview();
    vi.advanceTimersByTime(300);
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("cancels pending work on dismissal or cleanup", () => {
    const onChange = vi.fn();
    const hover = createMarkerHover(onChange);
    hover.enterMarker("one");
    hover.leaveMarker("one");
    hover.dismiss();
    hover.enterMarker("two");
    hover.leaveMarker("two");
    hover.cancelDismissal();
    vi.advanceTimersByTime(500);
    expect(onChange.mock.calls).toEqual([["one"], [null], ["two"]]);
  });
});
