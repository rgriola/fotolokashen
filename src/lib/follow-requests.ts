import { metric } from "@vercel/functions";
import type { TransactionClient } from "@/lib/prisma";
import type { NextResponse } from "next/server";

export function followApprovalEnabled() {
  return process.env.FEATURE_FOLLOW_APPROVAL === "true";
}

export async function lockFollowPair(
  tx: TransactionClient,
  requesterId: number,
  recipientId: number,
) {
  const key = `${requesterId}:${recipientId}`;
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(72602, hashtext(${key}))::text`;
}

export async function measureFollowRequest(
  operation: "request" | "cancel" | "list" | "resolve" | "remove",
  action: () => Promise<NextResponse>,
) {
  const startedAt = performance.now();
  let outcome = "error";
  try {
    const response = await action();
    outcome = response.ok ? "success" : "rejected";
    return response;
  } finally {
    metric("follow_requests.operations", 1, { operation, outcome });
    metric("follow_requests.duration_ms", performance.now() - startedAt, {
      operation,
    });
  }
}
