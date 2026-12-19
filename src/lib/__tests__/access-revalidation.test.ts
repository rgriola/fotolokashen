import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchAccess } from "../access-revalidation";

describe("access revalidation", () => {
  let documentTarget: EventTarget & { visibilityState: DocumentVisibilityState };
  let windowTarget: EventTarget;

  beforeEach(() => {
    vi.useFakeTimers();
    documentTarget = Object.assign(new EventTarget(), {
      visibilityState: "visible" as DocumentVisibilityState,
    });
    windowTarget = new EventTarget();
    vi.stubGlobal("document", documentTarget);
    vi.stubGlobal("window", windowTarget);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("rechecks every 30 seconds and hides details after a failed check", async () => {
    const load = vi.fn()
      .mockResolvedValueOnce("allowed")
      .mockRejectedValueOnce(new Error("revoked"));
    const onChecking = vi.fn();
    const onSuccess = vi.fn();
    const onError = vi.fn();
    const watcher = watchAccess({ load, onChecking, onSuccess, onError });
    await vi.advanceTimersByTimeAsync(0);
    expect(onSuccess).toHaveBeenCalledWith("allowed");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(load).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenCalledOnce();
    watcher.stop();
  });

  it("hides on background, ignores stale responses and rechecks on return", async () => {
    let resolveOld!: (value: string) => void;
    const load = vi.fn()
      .mockImplementationOnce(() => new Promise<string>((resolve) => { resolveOld = resolve; }))
      .mockResolvedValueOnce("fresh");
    const onChecking = vi.fn();
    const onSuccess = vi.fn();
    const onError = vi.fn();
    const watcher = watchAccess({ load, onChecking, onSuccess, onError });
    documentTarget.visibilityState = "hidden";
    documentTarget.dispatchEvent(new Event("visibilitychange"));
    expect(onChecking).toHaveBeenCalledOnce();
    resolveOld("stale");
    await vi.advanceTimersByTimeAsync(0);
    expect(onSuccess).not.toHaveBeenCalled();
    documentTarget.visibilityState = "visible";
    documentTarget.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(onSuccess).toHaveBeenCalledWith("fresh");
    expect(onError).not.toHaveBeenCalled();
    watcher.stop();
  });

  it("fails closed when a request hangs and stops on cleanup", async () => {
    const load = vi.fn(() => new Promise<string>(() => {}));
    const onError = vi.fn();
    const watcher = watchAccess({ load, onChecking: vi.fn(), onSuccess: vi.fn(), onError });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onError).toHaveBeenCalledOnce();
    watcher.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(load).toHaveBeenCalledOnce();
  });

  it("hides immediately on focus and reports a failed recheck", async () => {
    const load = vi.fn()
      .mockResolvedValueOnce("allowed")
      .mockRejectedValueOnce(new Error("offline"));
    const onChecking = vi.fn();
    const onSuccess = vi.fn();
    const onError = vi.fn();
    const watcher = watchAccess({ load, onChecking, onSuccess, onError });
    await vi.advanceTimersByTimeAsync(0);

    windowTarget.dispatchEvent(new Event("focus"));
    expect(onChecking).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(0);
    expect(load).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenCalledOnce();
    watcher.stop();
  });

  it("hides and rechecks when restored from the browser history cache", async () => {
    const load = vi.fn().mockResolvedValue("allowed");
    const onChecking = vi.fn();
    const onSuccess = vi.fn();
    const watcher = watchAccess({ load, onChecking, onSuccess, onError: vi.fn() });
    await vi.advanceTimersByTimeAsync(0);

    const pageShow = new Event("pageshow");
    Object.defineProperty(pageShow, "persisted", { value: true });
    windowTarget.dispatchEvent(pageShow);
    expect(onChecking).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(0);
    expect(load).toHaveBeenCalledTimes(2);
    expect(onSuccess).toHaveBeenCalledTimes(2);
    watcher.stop();
  });
});
