import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchShareLinkState,
  ShareLinkNotice,
} from "@/components/dialogs/ShareLocationDialog";
import {
  followingVisibilityCopy,
  type LocationVisibility,
  type LocationVisibilityPolicy,
} from "@/lib/location-visibility";

function renderNotice(
  visibility: LocationVisibility | undefined,
  policy: LocationVisibilityPolicy | null,
  overrides: Partial<ComponentProps<typeof ShareLinkNotice>> = {},
) {
  return renderToStaticMarkup(createElement(ShareLinkNotice, {
    visibility,
    policy,
    canCreateShare: true,
    blockReason: null,
    loadFailure: null,
    isLoading: false,
    canManage: true,
    ...overrides,
  }));
}

afterEach(() => vi.unstubAllGlobals());

describe("ShareLinkNotice", () => {
  it("explains public link access and photo URL duration", () => {
    const notice = renderNotice("public", null);
    expect(notice).toContain("Public Link");
    expect(notice).toContain("Everyone with this link can view");
    expect(notice).toContain("Photo URLs are signed for 1 hour");
  });

  it.each([
    ["private_account", "Private Account", "Private accounts cannot share any location"],
    ["private_location", "Private Location", "change the location access level"],
    ["not_creator", "Sharing unavailable", "Only the location creator"],
    ["unavailable", "Sharing unavailable", "could not be confirmed"],
  ] as const)("explains the %s blocker", (reason, title, message) => {
    const notice = renderNotice("public", null, {
      canCreateShare: false,
      blockReason: reason,
    });
    expect(notice).toContain(title);
    expect(notice).toContain(message);
    expect(notice).not.toContain("Everyone with this link");
  });

  it.each([
    ["network", "Connection unavailable"],
    ["session", "Sign-in required"],
    ["access_denied", "Access denied"],
    ["location_missing", "Location unavailable"],
    ["rate_limit", "Too many requests"],
    ["server_error", "Sharing server error"],
    ["request_failed", "Sharing request failed"],
    ["invalid_response", "Could not confirm sharing"],
  ] as const)("shows the %s loading error instead of an audience claim", (reason, title) => {
    const notice = renderNotice("public", null, {
      canCreateShare: undefined,
      loadFailure: reason,
    });
    expect(notice).toContain(title);
    expect(notice).not.toContain("Everyone with this link");
  });

  it.each([
    ["people_i_follow", "People I Follow", "mutual followers"],
    ["followers", "Followers", "signed-in followers"],
    ["approved_followers", "Approved Followers", "approved followers"],
    [null, "Visibility Unconfirmed", "a restricted audience"],
  ] as const)("describes the %s policy", (policy, title, audience) => {
    const notice = renderNotice("following", policy);
    expect(notice).toContain(title);
    expect(notice).toContain(audience);
    expect(notice).toContain("7 days");
  });

  it("does not assume unconfirmed visibility is public", () => {
    const notice = renderNotice(undefined, null);
    expect(notice).toContain("Visibility Unconfirmed");
    expect(notice).toContain("Refresh it before creating a link");
    expect(notice).not.toContain("Everyone with this link");
  });

  it("keeps the same scrollable notice dimensions for each visibility", () => {
    const notices = [
      renderNotice("public", null),
      renderNotice("following", "people_i_follow"),
      renderNotice("private", null, { canCreateShare: false, blockReason: "private_location" }),
    ];
    const classes = notices.map((notice) => notice.match(/class="([^"]+)"/)?.[1]);
    expect(new Set(classes).size).toBe(1);
    expect(classes[0]).toContain("h-48");
    expect(classes[0]).toContain("sm:h-36");
    expect(classes[0]).toContain("overflow-y-auto");
    expect(notices[0]).toContain('tabindex="0"');
  });

  it("keeps selector copy aligned with follower policy", () => {
    expect(followingVisibilityCopy("approved_followers").description).toContain("approved to follow you");
    expect(followingVisibilityCopy("people_i_follow").description).toContain("People you follow");
    expect(followingVisibilityCopy("followers").description).toContain("Follow requests are not required");
    expect(followingVisibilityCopy(null).label).toBe("Restricted");
  });
});

describe("fetchShareLinkState", () => {
  it("identifies connection failures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    await expect(fetchShareLinkState(10)).rejects.toMatchObject({ reason: "network" });
  });

  it.each([
    [401, "session"],
    [403, "access_denied"],
    [404, "location_missing"],
    [429, "rate_limit"],
    [400, "request_failed"],
    [500, "server_error"],
  ] as const)("identifies HTTP %s failures", async (status, reason) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status })));
    await expect(fetchShareLinkState(10)).rejects.toMatchObject({ reason });
  });

  it("identifies malformed responses without treating them as public", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({})));
    await expect(fetchShareLinkState(10)).rejects.toMatchObject({ reason: "invalid_response" });
  });

  it("reads a server-reported blocker", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
      shares: [],
      canCreateShare: false,
      shareBlockReason: "private_account",
      visibilityPolicy: "people_i_follow",
    })));
    await expect(fetchShareLinkState(10)).resolves.toMatchObject({
      canCreateShare: false,
      shareBlockReason: "private_account",
    });
  });
});
