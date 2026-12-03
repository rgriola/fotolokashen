import type { Metadata } from "next";
import SharedLocationClient from "@/components/share/SharedLocationClient";
import UnavailableShareLink from "@/components/share/UnavailableShareLink";
import { resolveShareLink } from "@/lib/share-links";

export const dynamic = "force-dynamic";
export const revalidate = 0;

interface SharePageProps {
  params: Promise<{ token: string }>;
}

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Shared Location | fotolokashen",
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
