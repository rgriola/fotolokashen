export const CURRENT_TERMS_VERSION = "1.0";
export const CURRENT_PRIVACY_VERSION = "1.0";

export const PROTECTED_PAGE_PREFIXES = [
  "/map",
  "/locations",
  "/profile",
  "/search",
  "/projects",
  "/member-support",
  "/create-with-photo",
  "/admin",
  "/preview",
];

export function isProtectedPage(pathname: string): boolean {
  return PROTECTED_PAGE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function hasAcceptedLegalDocuments(user: {
  termsAcceptedAt?: string | Date | null;
  termsVersion?: string | null;
  privacyAcceptedAt?: string | Date | null;
  privacyVersion?: string | null;
}): boolean {
  return Boolean(
    user.termsAcceptedAt &&
    user.privacyAcceptedAt &&
    user.termsVersion === CURRENT_TERMS_VERSION &&
    user.privacyVersion === CURRENT_PRIVACY_VERSION,
  );
}

export function legalReturnUrl(value: string | null): string {
  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  ) {
    return "/map";
  }
  const url = new URL(value, "https://fotolokashen.com");
  return isProtectedPage(url.pathname) || url.pathname === "/share-continue"
    ? `${url.pathname}${url.search}${url.hash}`
    : "/map";
}
