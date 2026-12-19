const RECHECK_INTERVAL_MS = 30_000;
const REQUEST_TIMEOUT_MS = 10_000;

export function watchAccess<T>({
  load,
  onChecking,
  onSuccess,
  onError,
}: {
  load: (signal: AbortSignal) => Promise<T>;
  onChecking: () => void;
  onSuccess: (value: T) => void;
  onError: (error: unknown) => void;
}) {
  let generation = 0;
  let controller: AbortController | undefined;
  let disposed = false;

  const check = () => {
    if (disposed || document.visibilityState !== "visible") return;
    controller?.abort();
    const current = ++generation;
    const request = new AbortController();
    controller = request;
    const timeout = setTimeout(() => {
      if (!disposed && generation === current) {
        generation += 1;
        request.abort();
        onError(new Error("Access check timed out"));
      }
    }, REQUEST_TIMEOUT_MS);
    void load(request.signal)
      .then((value) => {
        if (!disposed && generation === current && !request.signal.aborted) {
          onSuccess(value);
        }
      })
      .catch((error: unknown) => {
        if (!disposed && generation === current) onError(error);
      })
      .finally(() => clearTimeout(timeout));
  };

  const hide = () => {
    generation += 1;
    controller?.abort();
    onChecking();
  };
  const onVisibilityChange = () => {
    if (document.visibilityState === "visible") check();
    else hide();
  };
  const onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted) {
      hide();
      check();
    }
  };
  const onFocus = () => {
    hide();
    check();
  };

  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("focus", onFocus);
  window.addEventListener("pagehide", hide);
  window.addEventListener("pageshow", onPageShow);
  const timer = setInterval(check, RECHECK_INTERVAL_MS);
  check();

  return {
    check,
    stop: () => {
      disposed = true;
      generation += 1;
      controller?.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", onPageShow);
    },
  };
}
