import type { Metadata } from "next";
import UnavailableShareLink from "@/components/share/UnavailableShareLink";

interface LegacyLocationSharePageProps {
  params: Promise<{ username: string; id: string }>;
}

export async function generateMetadata(
  _props: LegacyLocationSharePageProps,
): Promise<Metadata> {
  return {
    title: "Share link unavailable | fotolokashen",
    robots: { index: false, follow: false },
  };
}

export default function LegacyLocationSharePage(
  _props: LegacyLocationSharePageProps,
) {
  return <UnavailableShareLink />;
}
