export interface FollowRequest {
  id: number;
  requester: {
    username: string;
    firstName: string | null;
    lastName: string | null;
  };
}

export type FollowRequestPage = {
  requests: FollowRequest[];
  nextCursor: number | null;
};

export const FOLLOW_REQUEST_REFRESH_INTERVAL_MS = 15_000;

export async function fetchFollowRequests(
  cursor: number | null,
  signal?: AbortSignal,
): Promise<FollowRequestPage | null> {
  const suffix = cursor === null ? "" : `?cursor=${cursor}`;
  const response = await fetch(`/api/v1/users/me/follow-requests${suffix}`, {
    signal,
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Could not load follow requests.");
  return response.json();
}

export async function fetchFollowRequestPages(
  pageCount: number,
  signal?: AbortSignal,
): Promise<FollowRequestPage[] | null> {
  const pages: FollowRequestPage[] = [];
  let cursor: number | null = null;

  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    const page = await fetchFollowRequests(cursor, signal);
    if (page === null) return null;
    pages.push(page);
    cursor = page.nextCursor;
    if (cursor === null) break;
  }

  return pages;
}

export function watchFollowRequests({
  getPageCount,
  onPages,
  onError,
  onSettled,
}: {
  getPageCount: () => number;
  onPages: (data: FollowRequestPage[] | null) => void;
  onError: (error: unknown) => void;
  onSettled: () => void;
}) {
  let active = true;
  let inFlight = false;
  let controller: AbortController | null = null;

  const refresh = async () => {
    if (
      !active ||
      inFlight ||
      document.visibilityState !== "visible"
    ) {
      return;
    }

    inFlight = true;
    const requestController = new AbortController();
    controller = requestController;
    try {
      const pages = await fetchFollowRequestPages(
        getPageCount(),
        requestController.signal,
      );
      if (active && !requestController.signal.aborted) onPages(pages);
    } catch (error) {
      if (active && !requestController.signal.aborted) onError(error);
    } finally {
      if (controller === requestController) {
        controller = null;
        inFlight = false;
        if (active && !requestController.signal.aborted) onSettled();
      }
    }
  };

  const onFocus = () => {
    void refresh();
  };
  const onVisibilityChange = () => {
    if (document.visibilityState === "visible") void refresh();
  };

  void refresh();
  const timer = window.setInterval(
    () => void refresh(),
    FOLLOW_REQUEST_REFRESH_INTERVAL_MS,
  );
  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onVisibilityChange);

  return {
    stop: () => {
      active = false;
      controller?.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    },
  };
}
