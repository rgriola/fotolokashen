import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getPublicSiteAssessment } from "@/lib/public-site-assessment";
import { siteAssessmentReadsEnabled } from "@/lib/site-assessment-read";
import { PublicAssessmentClient } from "@/components/share/PublicAssessmentClient";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata: Metadata = {
  title: "Public location | fotolokashen",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

interface PublicLocationPageProps {
  params: Promise<{ id: string }>;
}

export default async function PublicLocationPage({ params }: PublicLocationPageProps) {
  const { id } = await params;
  const locationId = Number(id);
  if (
    !siteAssessmentReadsEnabled() ||
    !/^[1-9]\d*$/.test(id) ||
    !Number.isSafeInteger(locationId) ||
    locationId > 2147483647
  ) {
    notFound();
  }

  const save = await getPublicSiteAssessment(locationId);
  if (!save) notFound();

  return <PublicAssessmentClient locationId={locationId} />;
}
