import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMarkerHover, getMarkerPreviewOffset } from "./markerHover";

describe("marker preview positioning", () => {
  const viewport = { width: 800, height: 600 };

  it("stays centered above a marker when there is room", () => {
    expect(
      getMarkerPreviewOffset(224, 180, { x: 400, y: 400 }, viewport),
    ).toEqual({ x: -112, y: -242 });
  });

  it("flips below a marker near the top edge", () => {
    expect(
      getMarkerPreviewOffset(224, 180, { x: 400, y: 80 }, viewport),
    ).toEqual({ x: -112, y: 8 });
  });

  it.each([
    { anchor: { x: 10, y: 80 }, left: 8 },
    { anchor: { x: 790, y: 80 }, left: 568 },
    { anchor: { x: 10, y: 590 }, left: 8 },
    { anchor: { x: 790, y: 590 }, left: 568 },
  ])("keeps the preview inside the viewport at $anchor", ({ anchor, left }) => {
    const offset = getMarkerPreviewOffset(224, 180, anchor, viewport);
    const top = anchor.y + offset.y;
    expect(anchor.x + offset.x).toBe(left);
    expect(top).toBeGreaterThanOrEqual(8);
    expect(top + 180).toBeLessThanOrEqual(viewport.height - 8);
  });

  it("clamps vertically when neither side has enough room", () => {
    const offset = getMarkerPreviewOffset(
      224,
      180,
      { x: 120, y: 120 },
      { width: 240, height: 220 },
    );
    expect(offset).toEqual({ x: -112, y: -88 });
  });
});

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
