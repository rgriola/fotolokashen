import type { Metadata } from "next";
import UnavailableShareLink from "@/components/share/UnavailableShareLink";

interface LegacySharedLocationPageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata(
  _props: LegacySharedLocationPageProps,
): Promise<Metadata> {
  return {
    title: "Share link unavailable | fotolokashen",
    robots: { index: false, follow: false },
  };
}

export default function LegacySharedLocationPage(
  _props: LegacySharedLocationPageProps,
) {
  return <UnavailableShareLink />;
}
