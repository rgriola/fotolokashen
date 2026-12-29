import type { Metadata } from "next";
import { cookies } from "next/headers";
import { isIP } from "node:net";
import { metric } from "@vercel/functions";
import SharedLocationClient from "@/components/share/SharedLocationClient";
import UnavailableShareLink from "@/components/share/UnavailableShareLink";
import { authenticateToken } from "@/lib/api-middleware";
import { hasAcceptedLegalDocuments } from "@/lib/legal";
import { resolveShareLink, resolveShareLinkMetadata } from "@/lib/share-links";

export const dynamic = "force-dynamic";
export const revalidate = 0;

interface SharePageProps {
  params: Promise<{ token: string }>;
}

function sharePreviewOrigin(): string {
  const configured = process.env.LOCAL_SHARE_PREVIEW_ORIGIN;
  if (process.env.NODE_ENV !== "development" || !configured) {
    return process.env.NEXT_PUBLIC_APP_URL || "https://fotolokashen.com";
  }

  const url = new URL(configured);
  const host = url.hostname.toLowerCase();
  const parts = isIP(host) === 4 ? host.split(".").map(Number) : [];
  const isLocal =
    host === "localhost" ||
    host.endsWith(".local") ||
    (parts.length === 4 &&
      (parts[0] === 10 ||
        parts[0] === 127 ||
        (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
        (parts[0] === 192 && parts[1] === 168)));
  if (
    !isLocal ||
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("LOCAL_SHARE_PREVIEW_ORIGIN must be a local-network origin.");
  }
  return url.origin;
}

export async function generateMetadata({
  params,
}: SharePageProps): Promise<Metadata> {
  const startedAt = performance.now();
  let outcome = "error";
  try {
    const { token } = await params;
    const share = await resolveShareLinkMetadata(token);
    const appUrl = sharePreviewOrigin();
    const title = share
      ? `${share.name} | fotolokashen`
      : "Shared Location | fotolokashen";
    const imageUrl = share?.hasPrimaryPhoto
      ? new URL(`/s/${token}/og-image`, appUrl).toString()
      : new URL("/og-image.png", appUrl).toString();
    outcome = share ? "available" : "generic";

    return {
      title,
      description: "A location shared with you on fotolokashen.",
      openGraph: {
        title,
        description: "A location shared with you on fotolokashen.",
        images: [{ url: imageUrl, width: 1200, height: 630 }],
        type: "website",
      },
      twitter: {
        card: "summary_large_image",
        title,
        description: "A location shared with you on fotolokashen.",
        images: [imageUrl],
      },
      robots: { index: false, follow: false },
      referrer: "no-referrer",
    };
  } finally {
    metric("share.metadata", 1, { outcome });
    metric("share.metadata_duration_ms", performance.now() - startedAt, { outcome });
  }
}

export default async function SharePage({ params }: SharePageProps) {
  const { token } = await params;
  const authToken = (await cookies()).get("auth_token")?.value ?? null;
  const auth = await authenticateToken(authToken);
  if (!auth.authorized && auth.status !== undefined && auth.status !== 401)
    throw new Error("Could not verify the current session");
  const viewer =
    auth.authorized && auth.user && hasAcceptedLegalDocuments(auth.user)
      ? auth.user
      : null;
  const share = await resolveShareLink(token, new Date(), viewer);
  if (!share) {
    return (
      <UnavailableShareLink
        token={viewer ? undefined : token}
        continuePath={auth.authorized ? "/accept-terms" : "/login"}
      />
    );
  }

  return <SharedLocationClient token={token} />;
}
