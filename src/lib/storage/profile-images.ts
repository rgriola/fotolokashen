/**
 * Profile images may be legacy absolute URLs, external URLs, or ImageKit paths.
 * Paths are resolved at the application boundary; external URLs are untouched.
 */
export function resolveProfileImage(value: string, endpoint: string): string;
export function resolveProfileImage(
  value: string | null,
  endpoint: string,
): string | null;
export function resolveProfileImage(
  value: string | null,
  endpoint: string,
): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return value;
  return `${endpoint.replace(/\/+$/, "")}${value}`;
}

/**
 * Convert only URLs under the configured ImageKit endpoint to relative
 * references. Preserve query parameters and fragments for legacy URLs.
 */
export function relativeProfileImage(value: string, endpoint: string): string {
  let url: URL;
  let base: URL;
  try {
    url = new URL(value);
    base = new URL(endpoint);
  } catch {
    return value;
  }

  const prefix = `${base.pathname.replace(/\/+$/, "")}/`;
  if (
    url.origin !== base.origin ||
    url.username ||
    url.password ||
    !url.pathname.startsWith(prefix)
  ) {
    return value;
  }

  const path = `/${url.pathname.slice(prefix.length)}`;
  if (path === "/" || path.startsWith("//")) return value;
  return `${path}${url.search}${url.hash}`;
}
