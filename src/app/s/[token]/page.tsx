import type { Metadata } from "next";
import { cookies } from "next/headers";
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

export async function generateMetadata({
  params,
}: SharePageProps): Promise<Metadata> {
  const { token } = await params;
  const share = await resolveShareLinkMetadata(token);
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://fotolokashen.com";
  const title = share
    ? `${share.name} | fotolokashen`
    : "Shared Location | fotolokashen";
  const imageUrl = share?.hasPrimaryPhoto
    ? new URL(`/s/${token}/og-image`, appUrl).toString()
    : new URL("/og-image.png", appUrl).toString();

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
