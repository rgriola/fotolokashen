"use client";

import { Navigation } from "lucide-react";
import { useEffect, useState } from "react";

interface GpsToggleProps {
  enabled: boolean;
  location: { lat: number; lng: number } | null;
  onToggle: () => Promise<void>;
  rightPanelOpen: boolean;
}

export function GpsToggle({
  enabled,
  location,
  onToggle,
  rightPanelOpen,
}: GpsToggleProps) {
  const [lastLocation, setLastLocation] = useState(location);

  if (
    location &&
    (location.lat !== lastLocation?.lat || location.lng !== lastLocation?.lng)
  ) {
    setLastLocation(location);
  }

  useEffect(() => {
    if (enabled) return;

    const timer = setTimeout(() => setLastLocation(null), 300);
    return () => clearTimeout(timer);
  }, [enabled]);

  const displayedLocation = location ?? lastLocation;

  return (
    <button
      type="button"
      data-tour="gps-toggle"
      aria-pressed={enabled}
      aria-label="GPS location"
      title={enabled ? "Turn GPS off" : "Turn GPS on"}
      onClick={onToggle}
      className={`group fixed top-20 z-10 flex items-center overflow-hidden rounded-lg bg-black/50 text-sm font-medium text-white shadow-lg transition-all duration-300 ease-in-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
        rightPanelOpen ? "right-[calc(50%+14rem)]" : "right-28 md:right-56"
      }`}
    >
      <span
        className={`relative h-10 shrink-0 overflow-hidden whitespace-nowrap transition-[width] duration-300 ease-in-out motion-reduce:transition-none ${
          enabled ? "w-40 sm:w-48" : "w-24"
        }`}
      >
        <span
          aria-hidden="true"
          className={`absolute inset-y-0 right-0 flex items-center px-3 text-xs transition-opacity duration-300 motion-reduce:transition-none sm:text-sm ${
            enabled ? "opacity-0" : "opacity-100"
          }`}
        >
          Toggle GPS
        </span>
        <span
          aria-hidden="true"
          className={`absolute inset-y-0 right-0 flex items-center gap-2 px-1 text-xs transition-[opacity,transform] duration-300 ease-in-out motion-reduce:transition-none sm:gap-3 sm:px-2 sm:text-sm ${
            enabled ? "translate-x-0 opacity-100" : "translate-x-full opacity-0"
          }`}
        >
          {displayedLocation && (
            <>
              <span>Lat: {displayedLocation.lat.toFixed(3)}</span>
              <span>Lng: {displayedLocation.lng.toFixed(3)}</span>
            </>
          )}
        </span>
      </span>
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center transition-colors ${
          enabled
            ? "bg-[#4285F4] group-hover:bg-[#3367D6]"
            : "bg-muted-foreground group-hover:bg-foreground"
        }`}
      >
        <Navigation className={`h-5 w-5 ${enabled ? "fill-current" : ""}`} />
      </span>
    </button>
  );
}
