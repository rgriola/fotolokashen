import Image from "next/image";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { metric } from "@vercel/functions";
import prisma from "@/lib/prisma";
import { siteAssessmentReadsEnabled, siteAssessmentSelect } from "@/lib/site-assessment-read";
import { siteAssessmentFields } from "@/lib/site-assessment-fields";
import { getSignedPhotoVariants } from "@/lib/storage";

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

async function getPublicLocation(locationId: number) {
  const startedAt = performance.now();
  let outcome = "error";
  try {
    const save = await prisma.userSave.findFirst({
      where: {
        locationId,
        visibility: "public",
        user: {
          isActive: true,
          deletedAt: null,
          createdLocations: { some: { id: locationId } },
        },
      },
      select: {
        location: {
          select: {
            name: true,
            address: true,
            siteAssessment: { select: siteAssessmentSelect },
            photos: {
              where: { isPrimary: true },
              take: 1,
              orderBy: { uploadedAt: "asc" },
              select: { imagekitFilePath: true },
            },
          },
        },
      },
    });
    outcome = save ? "success" : "unavailable";
    return save;
  } finally {
    metric("site_assessment.public_page_reads", 1, { outcome });
    metric("site_assessment.public_page_read_duration_ms", performance.now() - startedAt, { outcome });
  }
}

export default async function PublicLocationPage({ params }: PublicLocationPageProps) {
  const { id } = await params;
  const locationId = Number(id);
  if (
    !siteAssessmentReadsEnabled() ||
    !/^[1-9]\d*$/.test(id) ||
    !Number.isSafeInteger(locationId)
  ) {
    notFound();
  }

  const save = await getPublicLocation(locationId);
  if (!save) notFound();

  const { location } = save;
  const photo = location.photos[0];
  const photoUrl = photo ? getSignedPhotoVariants(photo.imagekitFilePath)?.gallery : null;
  const fields = siteAssessmentFields(location.siteAssessment);

  return (
    <main className="mx-auto max-w-lg space-y-4 px-4 py-6">
      {photoUrl && (
        <div className="relative h-64 overflow-hidden rounded-xl bg-muted sm:h-80">
          <Image
            src={photoUrl}
            alt={location.name}
            fill
            unoptimized
            referrerPolicy="no-referrer"
            className="object-cover"
            sizes="(max-width: 768px) 100vw, 512px"
          />
        </div>
      )}
      <section className="space-y-3 rounded-xl border border-border bg-card p-4">
        <h1>{location.name}</h1>
        {location.address && <p className="text-muted-foreground">{location.address}</p>}
      </section>
      <section className="space-y-3 rounded-xl border border-border bg-card p-4">
        <h2>Site assessment</h2>
        {fields.length > 0 ? (
          <dl className="space-y-3">
            {fields.map(([label, value]) => (
              <div key={label}>
                <dt className="text-sm font-semibold">{label}</dt>
                <dd className="whitespace-pre-wrap text-sm text-muted-foreground">{value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-muted-foreground">No site assessment has been added.</p>
        )}
      </section>
    </main>
  );
}
