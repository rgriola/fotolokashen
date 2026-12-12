import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { LegalAcceptanceGate } from "./LegalAcceptanceGate";

const mocks = vi.hoisted(() => ({
  pathname: vi.fn(),
  auth: vi.fn(),
}));
vi.mock("next/navigation", () => ({ usePathname: mocks.pathname }));
vi.mock("@/lib/auth-context", () => ({ useAuth: mocks.auth }));

describe("global legal gate", () => {
  beforeEach(() => {
    mocks.pathname.mockReturnValue("/profile");
    mocks.auth.mockReturnValue({ user: null, isLoading: true, isError: false });
  });

  function render() {
    const child = vi.fn(() => createElement("div", null, "Protected feature"));
    const html = renderToString(createElement(LegalAcceptanceGate, null, createElement(child)));
    return { html, child };
  }

  it("does not mount feature children while checking access", () => {
    expect(render().child).not.toHaveBeenCalled();
  });

  it("waits for the pathname before rendering children", () => {
    mocks.pathname.mockReturnValue(null);
    mocks.auth.mockReturnValue({ user: {}, isLoading: false, isError: false });
    const { html, child } = render();
    expect(child).not.toHaveBeenCalled();
    expect(html).toContain("Checking account access");
  });

  it.each(["/profile", "/create-with-photo", "/projects/12", "/map"])(
    "does not mount %s for a pending user",
    (path) => {
      mocks.pathname.mockReturnValue(path);
      mocks.auth.mockReturnValue({ user: {}, isLoading: false, isError: false });
      const { html, child } = render();
      expect(child).not.toHaveBeenCalled();
      expect(html).toContain("Checking account access");
    },
  );

  it("shows a recoverable error instead of mounting features on auth failure", () => {
    mocks.auth.mockReturnValue({ user: null, isLoading: false, isError: true });
    const { html, child } = render();
    expect(child).not.toHaveBeenCalled();
    expect(html).toContain("Unable to check account access");
  });

  it("allows accepted users to mount protected features", () => {
    mocks.auth.mockReturnValue({
      isLoading: false,
      isError: false,
      user: {
        termsAcceptedAt: "2026-12-12T15:00:00Z",
        privacyAcceptedAt: "2026-12-12T15:00:00Z",
        termsVersion: "1.0",
        privacyVersion: "1.0",
      },
    });
    expect(render().child).toHaveBeenCalledOnce();
  });

  it.each(["/terms", "/privacy-policy", "/logout", "/accept-terms"])(
    "does not block legal and account-management page %s",
    (path) => {
      mocks.pathname.mockReturnValue(path);
      mocks.auth.mockReturnValue({ user: {}, isLoading: false, isError: false });
      expect(render().child).toHaveBeenCalledOnce();
    },
  );
});
