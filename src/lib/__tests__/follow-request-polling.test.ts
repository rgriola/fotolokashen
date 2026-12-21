import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FOLLOW_REQUEST_REFRESH_INTERVAL_MS,
  watchFollowRequests,
} from "../follow-request-polling";

describe("watchFollowRequests", () => {
  let documentTarget: EventTarget & { visibilityState: DocumentVisibilityState };
  let windowTarget: EventTarget;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    documentTarget = Object.assign(new EventTarget(), {
      visibilityState: "visible" as DocumentVisibilityState,
    });
    windowTarget = new EventTarget();
    fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ requests: [], nextCursor: null }), {
          status: 200,
        }),
      ),
    );
    vi.stubGlobal("document", documentTarget);
    vi.stubGlobal(
      "window",
      Object.assign(windowTarget, {
        setInterval: globalThis.setInterval.bind(globalThis),
        clearInterval: globalThis.clearInterval.bind(globalThis),
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("refreshes requests automatically at the polling interval", async () => {
    const onPages = vi.fn();
    const watcher = watchFollowRequests({
      getPageCount: () => 1,
      onPages,
      onError: vi.fn(),
      onSettled: vi.fn(),
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(FOLLOW_REQUEST_REFRESH_INTERVAL_MS);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(onPages).toHaveBeenCalledTimes(2);

    watcher.stop();
  });

  it("refreshes all pages currently loaded by the approver", async () => {
    const onPages = vi.fn();
    fetchMock
      .mockImplementationOnce(() =>
        Promise.resolve(
          new Response(JSON.stringify({ requests: [], nextCursor: 42 }), {
            status: 200,
          }),
        ),
      )
      .mockImplementationOnce(() =>
        Promise.resolve(
          new Response(JSON.stringify({ requests: [], nextCursor: null }), {
            status: 200,
          }),
        ),
      );
    const watcher = watchFollowRequests({
      getPageCount: () => 2,
      onPages,
      onError: vi.fn(),
      onSettled: vi.fn(),
    });

    await vi.advanceTimersByTimeAsync(0);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/v1/users/me/follow-requests?cursor=42",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(onPages).toHaveBeenCalledWith([
      { requests: [], nextCursor: 42 },
      { requests: [], nextCursor: null },
    ]);

    watcher.stop();
  });

  it("pauses while hidden and refreshes on visibility or focus", async () => {
    const watcher = watchFollowRequests({
      getPageCount: () => 1,
      onPages: vi.fn(),
      onError: vi.fn(),
      onSettled: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    documentTarget.visibilityState = "hidden";
    documentTarget.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(FOLLOW_REQUEST_REFRESH_INTERVAL_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    documentTarget.visibilityState = "visible";
    documentTarget.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    windowTarget.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    watcher.stop();
  });

  it("aborts an in-flight request and stops polling on cleanup", async () => {
    let requestSignal: AbortSignal | undefined;
    fetchMock.mockImplementationOnce(
      (_url: string, init?: RequestInit) => {
        requestSignal = init?.signal ?? undefined;
        return new Promise(() => {});
      },
    );
    const watcher = watchFollowRequests({
      getPageCount: () => 1,
      onPages: vi.fn(),
      onError: vi.fn(),
      onSettled: vi.fn(),
    });

    watcher.stop();
    expect(requestSignal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(FOLLOW_REQUEST_REFRESH_INTERVAL_MS * 2);
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
