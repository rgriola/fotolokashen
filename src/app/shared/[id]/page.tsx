import { Metadata } from "next";
import { notFound } from "next/navigation";
import prisma from "@/lib/prisma";
import SharedLocationClient from "./SharedLocationClient";
import { getPhotoUrl } from "@/lib/storage";
import { getPageViewerId } from "@/lib/page-auth";
import { visibleLocationSaves } from "@/lib/location-visibility";

interface SharedLocationPageProps {
  params: Promise<{ id: string }>;
}

// Generate dynamic metadata for OG/social previews
export async function generateMetadata({
  params,
}: SharedLocationPageProps): Promise<Metadata> {
  const { id } = await params;
  const locationId = parseInt(id, 10);

  if (isNaN(locationId)) {
    return { title: "Location Not Found | fotolokashen" };
  }

  const viewerId = await getPageViewerId();
  const location = await prisma.location.findFirst({
    where: {
      id: locationId,
      savedBy: { some: visibleLocationSaves(viewerId) },
    },
    include: {
      savedBy: {
        where: { visibility: "public" },
        select: { id: true },
        take: 1,
      },
      photos: {
        where: { isPrimary: true },
        take: 1,
      },
    },
  });

  if (!location) {
    return { title: "Location Not Found | fotolokashen" };
  }

  if (location.savedBy.length === 0) {
    return {
      title: `${location.name} | fotolokashen`,
      robots: { index: false, follow: false },
    };
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://fotolokashen.com";
  const photo = location.photos[0];
  const imageUrl = photo
    ? getPhotoUrl(photo.imagekitFilePath, "og")
    : `${appUrl}/images/og-default.png`;

  return {
    title: `${location.name} | fotolokashen`,
    description: location.address || "Shared location on fotolokashen",
    openGraph: {
      type: "website",
      title: location.name,
      description: location.address || "Shared location on fotolokashen",
      url: `${appUrl}/shared/${location.id}`,
      siteName: "fotolokashen",
      images: [{ url: imageUrl, width: 1200, height: 630 }],
    },
    twitter: {
      card: "summary_large_image",
      title: location.name,
      description: location.address || "Shared location on fotolokashen",
      images: [imageUrl],
    },
  };
}

export default async function SharedLocationPage({
  params,
}: SharedLocationPageProps) {
  const { id } = await params;
  const locationId = parseInt(id, 10);

  if (isNaN(locationId)) {
    notFound();
  }

  const viewerId = await getPageViewerId();
  const location = await prisma.location.findFirst({
    where: {
      id: locationId,
      savedBy: { some: visibleLocationSaves(viewerId) },
    },
    include: {
      photos: {
        orderBy: [{ isPrimary: "desc" }, { uploadedAt: "asc" }],
        take: 10,
      },
    },
  });

  if (!location) {
    notFound();
  }

  // Serialize for client component
  const serializedLocation = {
    id: location.id,
    name: location.name,
    address: location.address,
    lat: location.lat,
    lng: location.lng,
    type: location.type,
    photos: location.photos.map((p) => ({
      id: p.id,
      url: getPhotoUrl(p.imagekitFilePath, "gallery"),
      isPrimary: p.isPrimary,
    })),
  };

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://fotolokashen.com";

  return <SharedLocationClient location={serializedLocation} appUrl={appUrl} />;
}
