import prisma from "@/lib/prisma";

export const INBOUND_ALERT_DEFAULT_WINDOW_HOURS = 24;
export const INBOUND_ALERT_MAX_WINDOW_HOURS = 7 * 24;
export const INBOUND_ALERT_DEFAULT_FAILURE_LIMIT = 10;
export const INBOUND_ALERT_MAX_FAILURE_LIMIT = 50;

export interface FailedForwardSample {
  id: number;
  subject: string;
  fromRaw: string;
  toCsv: string;
  receivedAt: string;
  forwardStatus: string | null;
  forwardError: string | null;
}

export interface FailedForwardSnapshot {
  generatedAt: string;
  windowHours: number;
  shouldAlert: boolean;
  metrics: {
    inboundReceived: number;
    forwardFailed: number;
    forwardNotConfigured: number;
  };
  samples: FailedForwardSample[];
}

export function parsePositiveInt(
  value: string | null | undefined,
  fallback: number,
  max: number,
): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed) || parsed <= 0) {
    return fallback;
  }

  return Math.min(parsed, max);
}

export async function loadInboundForwardSnapshot(
  windowHours: number,
  sampleLimit: number,
): Promise<FailedForwardSnapshot> {
  const now = new Date();
  const since = new Date(now.getTime() - windowHours * 60 * 60 * 1000);

  const [inboundReceived, forwardFailed, forwardNotConfigured, samples] =
    await Promise.all([
      prisma.inboundEmail.count({
        where: {
          receivedAt: { gte: since },
        },
      }),
      prisma.inboundEmail.count({
        where: {
          receivedAt: { gte: since },
          forwardStatus: "failed",
        },
      }),
      prisma.inboundEmail.count({
        where: {
          receivedAt: { gte: since },
          forwardStatus: "not_configured",
        },
      }),
      prisma.inboundEmail.findMany({
        where: {
          receivedAt: { gte: since },
          OR: [
            { forwardStatus: "failed" },
            { forwardStatus: "not_configured" },
          ],
        },
        orderBy: {
          receivedAt: "desc",
        },
        take: sampleLimit,
        select: {
          id: true,
          subject: true,
          fromRaw: true,
          toCsv: true,
          receivedAt: true,
          forwardStatus: true,
          forwardError: true,
        },
      }),
    ]);

  return {
    generatedAt: now.toISOString(),
    windowHours,
    shouldAlert: forwardFailed > 0 || forwardNotConfigured > 0,
    metrics: {
      inboundReceived,
      forwardFailed,
      forwardNotConfigured,
    },
    samples: samples.map((sample) => ({
      ...sample,
      receivedAt: sample.receivedAt.toISOString(),
    })),
  };
}
