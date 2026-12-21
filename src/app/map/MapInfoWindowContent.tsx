"use client";

import Image from "next/image";
import { MapPin, Navigation, X } from "lucide-react";
import type { MarkerData } from "./types";

interface MapInfoWindowContentProps {
  marker: MarkerData;
  onViewPublicDetails: () => void;
  onViewSavedDetails: () => void;
  onSaveLocation: () => void;
  onClose: () => void;
  ownerUsername?: string;
}

const BLANK_PHOTO = "/blank-photo.png";

function resolvePhotoUrl(marker: MarkerData): string {
  if (marker.isPublic) {
    return (
      marker.publicLocationRaw?.photos?.[0]?.sizes?.thumbnail ?? BLANK_PHOTO
    );
  }
  if (marker.userSave) {
    return (
      marker.userSave.location?.photos?.[0]?.sizes?.thumbnail ?? BLANK_PHOTO
    );
  }
  return marker.data?.photoUrls?.[0] || BLANK_PHOTO;
}

export function MapInfoWindowContent({
  marker,
  onViewPublicDetails,
  onViewSavedDetails,
  onSaveLocation,
  onClose,
  ownerUsername,
}: MapInfoWindowContentProps) {
  // Public locations and saved (non-public) locations both link to Map + Location Details
  const isPublicWithDetails = marker.isPublic && !!marker.publicLocationRaw;
  const isSavedWithDetails = !!marker.userSave && !marker.isPublic;
  const hasDetails = isPublicWithDetails || isSavedWithDetails;
  const handleViewDetails = isPublicWithDetails
    ? onViewPublicDetails
    : onViewSavedDetails;

  const creatorUsername = marker.isPublic
    ? marker.ownerUsername
    : marker.userSave?.user?.username ?? ownerUsername;

  const photoUrl = resolvePhotoUrl(marker);
  const photoAlt = marker.data?.name || "Location photo";
  const photo = (
    <Image
      src={photoUrl}
      alt={photoAlt}
      width={200}
      height={112}
      unoptimized
      className="h-28 w-full rounded-md object-cover"
    />
  );

  if (hasDetails) {
    return (
      <div className="relative overflow-hidden rounded-md p-2">
        <button
          type="button"
          onClick={() => handleViewDetails()}
          aria-label={`View details for ${photoAlt}`}
          className="absolute inset-0 w-full rounded-md focus-visible:outline-2 focus-visible:outline-primary"
        />
        <div className="pointer-events-none space-y-2">
          {photo}
          <h3 className="truncate text-base font-semibold">
            {marker.data?.name || "Custom Location"}
          </h3>
        </div>
        {creatorUsername && (
          <a
            href={`/${creatorUsername}`}
            target="_blank"
            rel="noopener noreferrer"
            className="relative block w-fit text-sm font-medium text-foreground underline"
          >
            @{creatorUsername}
          </a>
        )}
      </div>
    );
  }

  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${marker.position.lat},${marker.position.lng}`;

  return (
    <div className="space-y-2">
      <div className="relative">
        {photo}
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-background/90 text-foreground hover:bg-background"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <h3 className="truncate text-base font-semibold">
        {marker.data?.name || "Custom Location"}
      </h3>
      {marker.data?.type && (
        <p className="text-xs text-muted-foreground">{marker.data.type}</p>
      )}

      <div className="flex items-start gap-2">
        {marker.data?.address && (
          <>
            <MapPin aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" />
            <p title={marker.data.address} className="line-clamp-2 min-w-0 flex-1 text-sm text-muted-foreground">
              {marker.data.address}
            </p>
          </>
        )}
        <a
          href={directionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
          aria-label={`Get directions to ${photoAlt}`}
          title="Get directions"
          className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded text-primary hover:bg-accent"
        >
          <Navigation aria-hidden="true" className="h-4 w-4" />
        </a>
      </div>

      {/* GPS coordinates */}
      <code className="block font-mono text-xs text-muted-foreground">
        {marker.position.lat.toFixed(3)}, {marker.position.lng.toFixed(3)}
      </code>

      {/* Location creator - link to profile */}
      {creatorUsername && (
        <a
          href={`/${creatorUsername}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm font-medium text-social hover:underline"
        >
          @{creatorUsername}
        </a>
      )}

      {/* Temporary (unsaved) markers have no location to link to yet */}
      {marker.isTemporary && (
        <div className="flex gap-2 mt-2">
          <button
            onClick={onSaveLocation}
            className="px-3 py-1 bg-primary text-white text-sm rounded hover:bg-primary/90 transition-colors"
          >
            Save
          </button>
          <button
            disabled
            className="px-3 py-1 bg-muted text-muted-foreground text-sm rounded cursor-not-allowed opacity-60"
            title="Quick save feature temporarily disabled"
          >
            Quick Save
          </button>
        </div>
      )}
    </div>
  );
}
