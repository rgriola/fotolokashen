"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import Image from "next/image";
import { MapPin, ExternalLink, Smartphone, Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth-context";
import { sharedLocationMapUrl } from "@/lib/shared-location-map";

interface SharedPhoto {
  id: number;
  url: string;
  isPrimary: boolean;
}

interface SharedLocation {
  expiresAt: string;
  name: string;
  details: string | null;
  caption: string | null;
  productionNotes: string | null;
  productionDate: string | null;
  address: string | null;
  lat: number;
  lng: number;
  type: string | null;
  access: string | null;
  entryPoint: string | null;
  parking: string | null;
  bestTimeOfDay: string | null;
  indoorOutdoor: string | null;
  operatingHours: string | null;
  permitRequired: boolean;
  permitCost: number | null;
  restrictions: string | null;
  photos: SharedPhoto[];
}

interface SharedLocationClientProps {
  location: SharedLocation;
  appUrl: string;
  token: string;
}

export default function SharedLocationClient({
  location,
  appUrl,
  token,
}: SharedLocationClientProps) {
  const [currentPhotoIndex, setCurrentPhotoIndex] = useState(0);
  const [appOpenAttempted, setAppOpenAttempted] = useState(false);
  const { user, isLoading } = useAuth();

  const hasPhotos = location.photos.length > 0;
  const currentPhoto = hasPhotos ? location.photos[currentPhotoIndex] : null;

  const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${location.lat},${location.lng}`;
  const mapUrl = sharedLocationMapUrl(location.lat, location.lng);
  const addressUrl = user
    ? mapUrl
    : `/login?returnUrl=${encodeURIComponent(mapUrl)}`;
  const deepLinkUrl = `fotolokashen://share/${token}`;
  const logistics: [string, string][] = [
    ["Access", location.access],
    ["Entry point", location.entryPoint],
    ["Parking", location.parking],
    ["Best time", location.bestTimeOfDay],
    ["Indoor / outdoor", location.indoorOutdoor],
    ["Hours", location.operatingHours],
  ].filter((field): field is [string, string] => Boolean(field[1]));
  const permits: [string, string][] = [
    ["Required", location.permitRequired ? "Yes" : "No"],
    ...(location.permitCost !== null
      ? [
          [
            "Cost",
            location.permitCost === 0 ? "Free" : `$${location.permitCost}`,
          ] as [string, string],
        ]
      : []),
    ...(location.restrictions
      ? [["Restrictions", location.restrictions] as [string, string]]
      : []),
  ];
  const productionDate = location.productionDate
    ? new Intl.DateTimeFormat("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(location.productionDate))
    : null;

  const handleOpenInApp = () => {
    setAppOpenAttempted(true);
    // Try custom URL scheme first
    window.location.href = deepLinkUrl;

    // If the app doesn't open after a delay, the user stays on this page
    // and sees the "Download" / "Continue in browser" options
    setTimeout(() => {
      setAppOpenAttempted(true);
    }, 2000);
  };

  return (
    <div className="min-h-screen bg-background">
      {/* Header bar */}
      <header className="bg-white dark:bg-card border-b border-border dark:border-border px-4 py-3">
        <div className="max-w-lg mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2">
            {/* Square mark, not the wordmark — this header is bg-white and logo.png is a white wordmark */}
            <Image
              src="/AppIcon.png"
              alt="fotolokashen"
              width={28}
              height={28}
              className="rounded"
            />
            <span className="font-semibold text-sm">fotolokashen</span>
          </div>
          <Button size="sm" variant="default" onClick={handleOpenInApp}>
            <Smartphone className="h-4 w-4 mr-1" />
            Open in App
          </Button>
        </div>
      </header>

      <main className="max-w-lg mx-auto px-4 py-6 space-y-4">
        {/* Photo carousel */}
        {hasPhotos && currentPhoto && (
          <div className="relative rounded-xl overflow-hidden bg-muted">
            <div className="relative h-64 sm:h-80">
              <Image
                src={currentPhoto.url}
                alt={location.name}
                fill
                unoptimized
                referrerPolicy="no-referrer"
                className="object-cover"
                sizes="(max-width: 768px) 100vw, 512px"
                priority
              />
            </div>

            {/* Photo navigation dots */}
            {location.photos.length > 1 && (
              <div className="absolute bottom-3 left-0 right-0 flex justify-center gap-1.5">
                {location.photos.map((_, idx) => (
                  <button
                    key={idx}
                    onClick={() => setCurrentPhotoIndex(idx)}
                    className={`w-2 h-2 rounded-full transition-all ${
                      idx === currentPhotoIndex
                        ? "bg-white scale-110"
                        : "bg-white/50 hover:bg-white/75"
                    }`}
                    aria-label={`Photo ${idx + 1}`}
                  />
                ))}
              </div>
            )}

            {/* Type badge */}
            {location.type && (
              <div className="absolute top-3 left-3">
                <Badge
                  variant="secondary"
                  className="bg-black/50 text-white border-0 text-xs"
                >
                  {location.type}
                </Badge>
              </div>
            )}
          </div>
        )}

        {/* No photos fallback — static map */}
        {!hasPhotos && (
          <div className="relative rounded-xl overflow-hidden h-48 bg-muted">
            <Image
              src={`https://maps.googleapis.com/maps/api/staticmap?center=${location.lat},${location.lng}&zoom=15&size=600x300&scale=2&markers=color:red%7C${location.lat},${location.lng}&key=${process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || ""}`}
              alt={`Map of ${location.name}`}
              fill
              unoptimized
              referrerPolicy="no-referrer"
              className="object-cover"
              sizes="(max-width: 768px) 100vw, 512px"
            />
            {location.type && (
              <div className="absolute top-3 left-3">
                <Badge
                  variant="secondary"
                  className="bg-black/50 text-white border-0 text-xs"
                >
                  {location.type}
                </Badge>
              </div>
            )}
          </div>
        )}

        {/* Location info */}
        <div className="bg-white dark:bg-card rounded-xl p-4 shadow-sm border border-border dark:border-border space-y-3">
          <h1 className="text-xl font-bold text-foreground">{location.name}</h1>

          {location.address && (
            <a
              href={isLoading ? undefined : addressUrl}
              aria-disabled={isLoading}
              aria-label={`View ${location.address} on the fotolokashen map`}
              className="flex items-start gap-2 text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <MapPin aria-hidden="true" className="h-4 w-4 mt-0.5 shrink-0" />
              <span className="text-sm">{location.address}</span>
            </a>
          )}

          <div className="flex gap-2 pt-1">
            <Button variant="outline" size="sm" asChild className="flex-1">
              <a
                href={googleMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                referrerPolicy="no-referrer"
              >
                <ExternalLink className="h-4 w-4 mr-1" />
                Directions
              </a>
            </Button>
          </div>
        </div>

        {location.details && (
          <ShareSection title="Details">
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">
              {location.details}
            </p>
          </ShareSection>
        )}

        {location.caption && (
          <ShareSection title="Caption">
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">
              {location.caption}
            </p>
          </ShareSection>
        )}

        {location.productionNotes && (
          <ShareSection title="Production notes">
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">
              {location.productionNotes}
            </p>
          </ShareSection>
        )}

        {logistics.length > 0 && (
          <ShareSection title="Logistics">
            <ShareFields fields={logistics} />
          </ShareSection>
        )}

        <ShareSection title="Permits">
          <ShareFields fields={permits} />
        </ShareSection>

        {productionDate && (
          <ShareSection title="Production date">
            <p className="text-sm text-muted-foreground">{productionDate}</p>
          </ShareSection>
        )}

        {/* Open in app / download prompt */}
        <div className="bg-white dark:bg-card rounded-xl p-4 shadow-sm border border-border dark:border-border space-y-3">
          <h2 className="text-base font-semibold text-foreground">
            View on fotolokashen
          </h2>
          <p className="text-sm text-muted-foreground">
            Add production notes, annotate with crew details, and share with
            your team.
          </p>

          <div className="flex flex-col gap-2">
            <Button onClick={handleOpenInApp} className="w-full">
              <Smartphone className="h-4 w-4 mr-2" />
              Open in App
            </Button>

            {appOpenAttempted && (
              <p className="text-xs text-center text-muted-foreground">
                Don&apos;t have the app?{" "}
                <a
                  href={`${appUrl}/login`}
                  className="text-primary dark:text-primary underline"
                >
                  Continue in browser
                </a>
              </p>
            )}

            <Button variant="outline" size="sm" asChild className="w-full">
              <a href={`${appUrl}/login`}>
                <Globe className="h-4 w-4 mr-2" />
                Continue in Browser
              </a>
            </Button>
          </div>
        </div>

        {/* Footer */}
        <div className="text-center text-xs text-muted-foreground dark:text-muted-foreground py-4">
          <p>Shared via fotolokashen</p>
          <p className="mt-1">Production Knowledge</p>
        </div>
      </main>
    </div>
  );
}

function ShareSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="bg-white dark:bg-card rounded-xl p-4 shadow-sm border border-border dark:border-border space-y-3">
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

function ShareFields({ fields }: { fields: [string, string][] }) {
  return (
    <dl className="space-y-2">
      {fields.map(([label, value]) => (
        <div key={label} className="grid grid-cols-[7rem_1fr] gap-3 text-sm">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="whitespace-pre-wrap text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
