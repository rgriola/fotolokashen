import { NextRequest } from "next/server";
import { apiError, apiResponse } from "@/lib/api-middleware";
import { resolveShareLink } from "@/lib/share-links";

type RouteContext = { params: Promise<{ token: string }> };

function noStore<T extends Response>(response: T): T {
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

/**
 * GET /api/share/[token]
 * Resolve a temporary bearer link without requiring a signed-in viewer.
 */
export async function GET(_request: NextRequest, { params }: RouteContext) {
  try {
    const { token } = await params;
    const share = await resolveShareLink(token);
    if (!share) {
      return noStore(
        apiError(
          "This share link is no longer available. Ask the owner for a new one.",
          404,
          "SHARE_LINK_UNAVAILABLE",
        ),
      );
    }

    return noStore(apiResponse({ share }));
  } catch (error) {
    console.error("Error resolving share link:", error);
    return noStore(
      apiError("Unable to load this share link", 500, "SHARE_ERROR"),
    );
  }
}
