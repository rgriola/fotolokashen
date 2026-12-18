import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/providers";

vi.mock("@vercel/speed-insights/next", () => ({
  SpeedInsights: vi.fn(() => null),
}));

describe("capability link routing", () => {
  let proxy: typeof import("@/proxy").proxy;
  let config: typeof import("@/proxy").config;

  beforeAll(async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    ({ proxy, config } = await import("@/proxy"));
  });

  afterAll(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("associates capability URLs with the app instead of retired location paths", () => {
    const association = JSON.parse(
      readFileSync("public/.well-known/apple-app-site-association", "utf8"),
    );
    const paths = association.applinks.details.flatMap(
      (detail: { components: { "/": string }[] }) =>
        detail.components.map((component) => component["/"]),
    );
    expect(paths).toContain("/s/*");
    expect(paths).toContain("/app/auth-callback");
    expect(paths).not.toContain("/shared/*");
    expect(paths).not.toContain("/*/locations/*");
  });

  it("does not send bearer URLs to Speed Insights", () => {
    renderToStaticMarkup(createElement(Providers, null, null));
    const filter = vi.mocked(SpeedInsights).mock.calls.at(-1)?.[0].beforeSend;
    if (!filter) throw new Error("Missing analytics privacy filter");

    expect(
      filter({ type: "vital", url: "https://example.test/s/private-token" }),
    ).toBeNull();
    const event = { type: "vital" as const, url: "https://example.test/map" };
    expect(filter(event)).toEqual(event);
  });

  it("shares the 60-request quota between anonymous web and API resolutions", async () => {
    for (const url of [
      "/s/test-token",
      "/s/test-token/og-image",
      "/s/public/123",
      "/api/share/test-token",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url })).toBe(true);
    }
    expect(
      unstable_doesMiddlewareMatch({ config, url: "/api/locations" }),
    ).toBe(false);

    const headers = { "x-forwarded-for": "198.51.100.91" };
    const request = new NextRequest("https://example.test/s/test-token", {
      headers,
    });
    for (let count = 0; count < 60; count++) {
      const response = await proxy(request);
      expect(response.headers.get("x-middleware-next")).toBe("1");
    }

    const blockedPage = await proxy(request);
    expect(blockedPage.status).toBe(429);
    expect(blockedPage.headers.get("cache-control")).toContain("no-store");
    expect(blockedPage.headers.get("referrer-policy")).toBe("no-referrer");
    expect(blockedPage.headers.get("retry-after")).toBeTruthy();

    const blockedApi = await proxy(
      new NextRequest("https://example.test/api/share/test-token", { headers }),
    );
    expect(blockedApi.status).toBe(429);

    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 15 * 60 * 1000 + 1);
    const nextWindow = await proxy(request);
    expect(nextWindow.headers.get("x-middleware-next")).toBe("1");
  });
});
