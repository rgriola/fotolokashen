import { describe, expect, it } from "vitest";
import { hasAcceptedLegalDocuments, legalReturnUrl } from "./legal";

const accepted = {
  termsAcceptedAt: "2026-12-12T15:00:00.000Z",
  privacyAcceptedAt: "2026-12-12T15:00:00.000Z",
  termsVersion: "1.0",
  privacyVersion: "1.0",
};

describe("legal acceptance", () => {
  it("requires current versions of both documents and both acceptance timestamps", () => {
    expect(hasAcceptedLegalDocuments(accepted)).toBe(true);
    for (const change of [
      { termsAcceptedAt: null },
      { privacyAcceptedAt: null },
      { termsVersion: "0.9" },
      { privacyVersion: "0.9" },
    ]) {
      expect(hasAcceptedLegalDocuments({ ...accepted, ...change })).toBe(false);
    }
    expect(hasAcceptedLegalDocuments({})).toBe(false);
  });

  it.each([
    null,
    "https://example.com/profile",
    "//example.com/profile",
    "/\\example.com/profile",
    "/accept-terms?returnUrl=/profile",
    "/login",
    "/profile-other",
    "/map/../../accept-terms",
  ])("rejects unsafe or looping return destination %s", (value) => {
    expect(legalReturnUrl(value)).toBe("/map");
  });

  it("preserves a protected destination, query, and fragment", () => {
    expect(legalReturnUrl("/create-with-photo?project=12#photos")).toBe(
      "/create-with-photo?project=12#photos",
    );
  });

  it("preserves a public location URL through sign-in", () => {
    const url = "/map?lat=40&lng=-74&zoom=17&locationId=42";
    expect(legalReturnUrl(url)).toBe(url);
  });

  it("allows the token-free share continuation after legal acceptance", () => {
    expect(legalReturnUrl("/share-continue")).toBe("/share-continue");
  });
});
