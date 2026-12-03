import type { Metadata } from "next";
import SharedLocationClient from "@/components/share/SharedLocationClient";
import UnavailableShareLink from "@/components/share/UnavailableShareLink";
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
    ? `${share.name}${share.type ? ` (${share.type})` : ""} | fotolokashen`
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
  const share = await resolveShareLink(token);
  if (!share) return <UnavailableShareLink />;

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://fotolokashen.com";
  return (
    <SharedLocationClient location={share} appUrl={appUrl} token={token} />
  );
}
