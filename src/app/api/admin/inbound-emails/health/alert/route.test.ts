import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { loadInboundForwardSnapshot } from "@/lib/inbound-email-alerts";

vi.mock("@/lib/api-middleware", () => ({
  requireAuth: vi.fn().mockResolvedValue({ authorized: false }),
  apiResponse: (data: unknown) => Response.json(data),
  apiError: (message: string, status = 500) =>
    Response.json({ error: message }, { status }),
}));

vi.mock("@/lib/permissions", () => ({
  canAccessAdminPanel: vi.fn(),
}));

vi.mock("@/lib/inbound-email-alerts", () => ({
  INBOUND_ALERT_DEFAULT_FAILURE_LIMIT: 10,
  INBOUND_ALERT_DEFAULT_WINDOW_HOURS: 24,
  INBOUND_ALERT_MAX_FAILURE_LIMIT: 50,
  INBOUND_ALERT_MAX_WINDOW_HOURS: 168,
  parsePositiveInt: (value: string | null, fallback: number, max: number) =>
    value ? Math.min(Number(value), max) : fallback,
  loadInboundForwardSnapshot: vi.fn(),
}));

describe("inbound forwarding health snapshot", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("CRON_SECRET", "test-cron-secret");
    vi.stubEnv("INBOUND_ALERT_CRON_TOKEN", undefined);
  });

  afterEach(() => vi.unstubAllEnvs());

  it("keeps the snapshot restricted", async () => {
    const response = await GET(
      new NextRequest(
        "https://example.com/api/admin/inbound-emails/health/alert",
      ),
    );

    expect(response.status).toBe(401);
    expect(loadInboundForwardSnapshot).not.toHaveBeenCalled();
  });

  it("returns forwarding failures without a notification channel", async () => {
    const snapshot = {
      generatedAt: "2026-01-01T00:00:00.000Z",
      windowHours: 6,
      shouldAlert: true,
      metrics: {
        inboundReceived: 2,
        forwardFailed: 1,
        forwardNotConfigured: 0,
      },
      samples: [],
    };
    vi.mocked(loadInboundForwardSnapshot).mockResolvedValue(snapshot);

    const response = await GET(
      new NextRequest(
        "https://example.com/api/admin/inbound-emails/health/alert?windowHours=6&limit=3",
        { headers: { authorization: "Bearer test-cron-secret" } },
      ),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(snapshot);
    expect(loadInboundForwardSnapshot).toHaveBeenCalledWith(6, 3);
  });
});
