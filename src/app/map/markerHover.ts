const DISMISS_DELAY_MS = 300;

export function getMarkerPreviewOffset(
  width: number,
  height: number,
  anchor: { x: number; y: number },
  viewport: { width: number; height: number },
) {
  const padding = 8;
  const markerHeight = 54;
  const above = anchor.y - markerHeight - padding - height;
  const top = above >= padding ? above : anchor.y + padding;
  const left = Math.max(
    padding,
    Math.min(anchor.x - width / 2, viewport.width - padding - width),
  );

  return {
    x: left - anchor.x,
    y:
      Math.max(padding, Math.min(top, viewport.height - padding - height)) -
      anchor.y,
  };
}

export function createMarkerHover(onChange: (id: string | null) => void) {
  let markerId: string | null = null;
  let onMarker = false;
  let onPreview = false;
  let focused = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function cancelDismissal() {
    if (timer) clearTimeout(timer);
    timer = null;
  }

  function dismiss() {
    cancelDismissal();
    markerId = null;
    onMarker = false;
    onPreview = false;
    focused = false;
    onChange(null);
  }

  function scheduleDismissal() {
    cancelDismissal();
    timer = setTimeout(() => {
      if (!onMarker && !onPreview && !focused) dismiss();
    }, DISMISS_DELAY_MS);
  }

  return {
    enterMarker(id: string) {
      if (focused) return;
      cancelDismissal();
      markerId = id;
      onMarker = true;
      onPreview = false;
      onChange(id);
    },
    leaveMarker(id: string) {
      if (markerId !== id) return;
      onMarker = false;
      scheduleDismissal();
    },
    enterPreview() {
      onPreview = true;
      cancelDismissal();
    },
    leavePreview() {
      onPreview = false;
      scheduleDismissal();
    },
    focusPreview() {
      focused = true;
      cancelDismissal();
    },
    blurPreview() {
      focused = false;
      scheduleDismissal();
    },
    dismiss,
    cancelDismissal,
  };
}
