"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import type { MarkerData, MapBounds } from "./types";
import { getInitialMapView, getUrlMapPosition } from "./initial-map-view";

interface UseMapNavigationOptions {
  markers: MarkerData[];
  showPublicLocations: boolean;
  expandBounds: (bounds: google.maps.LatLngBounds) => MapBounds;
  setMapBounds: (bounds: MapBounds) => void;
  hasInitialGpsPosition: boolean;
  initialMarkersPending: boolean;
  onLocationFromUrl?: (markerData: MarkerData) => void;
}

interface UseMapNavigationReturn {
  map: google.maps.Map | null;
  hasInitialFit: boolean;
  handleMapLoad: (mapInstance: google.maps.Map) => void;
  panToWithOffset: (
    position: { lat: number; lng: number },
    zoom?: number,
  ) => void;
}

export function useMapNavigation({
  markers,
  showPublicLocations,
  expandBounds,
  setMapBounds,
  hasInitialGpsPosition,
  initialMarkersPending,
  onLocationFromUrl,
}: UseMapNavigationOptions): UseMapNavigationReturn {
  const searchParams = useSearchParams();
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [hasFittedMarkers, setHasFittedMarkers] = useState(false);
  const fitStarted = useRef(false);
  const fitCleanup = useRef<(() => void) | null>(null);
  const hasInitialFit =
    hasFittedMarkers ||
    hasInitialGpsPosition ||
    Boolean(getUrlMapPosition(searchParams));

  // Shared utility: pan to position with optional panel offset for desktop
  const panToWithOffset = useCallback(
    (position: { lat: number; lng: number }, zoom?: number) => {
      if (!map) return;

      map.panTo(position);
      if (zoom !== undefined) {
        map.setZoom(zoom);
      }

      if (typeof window !== "undefined") {
        const isDesktop = window.innerWidth >= 1024;
        if (isDesktop) {
          const PANEL_WIDTH = window.innerWidth / 2;
          setTimeout(() => {
            map.panBy(PANEL_WIDTH / 2, 0);
          }, 300);
        }
      }
    },
    [map],
  );

  const handleMapLoad = useCallback((mapInstance: google.maps.Map) => {
    setMap(mapInstance);
  }, []);

  useEffect(() => {
    if (!showPublicLocations || !map || !hasInitialFit) return;

    const updateBounds = () => {
      const bounds = map.getBounds();
      if (bounds) setMapBounds(expandBounds(bounds));
    };
    const listener = map.addListener("idle", updateBounds);
    updateBounds();

    return () => listener.remove();
  }, [showPublicLocations, map, hasInitialFit, expandBounds, setMapBounds]);

  useEffect(() => () => {
    fitCleanup.current?.();
    fitCleanup.current = null;
    fitStarted.current = false;
  }, [map]);

  useEffect(() => {
    if (hasInitialFit && fitCleanup.current) {
      fitCleanup.current();
      fitCleanup.current = null;
    }
  }, [hasInitialFit]);

  // Fit only after the initial marker data has been applied.
  useEffect(() => {
    if (!map || hasInitialFit || initialMarkersPending || fitStarted.current) return;
    const savedMarkers = markers.filter((marker) => !marker.isTemporary);
    if (savedMarkers.length === 0) {
      setHasFittedMarkers(true);
      return;
    }

    fitStarted.current = true;
    const bounds = new google.maps.LatLngBounds();
    savedMarkers.forEach((marker) => bounds.extend(marker.position));
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      fitCleanup.current?.();
      fitCleanup.current = null;
      if ((map.getZoom() ?? 0) > 16) map.setZoom(16);
      setHasFittedMarkers(true);
    };
    const listener = map.addListener("idle", finish);
    const timer = setTimeout(finish, 1500);
    fitCleanup.current = () => {
      clearTimeout(timer);
      listener.remove();
    };
    map.fitBounds(bounds);
  }, [map, markers, hasInitialFit, initialMarkersPending]);

  // Handle URL parameters (from My Locations page navigation)
  useEffect(() => {
    const position = getUrlMapPosition(searchParams);
    const zoom = getInitialMapView(searchParams, null).zoom;
    const editLocationId = searchParams.get("edit");

    if (position && map) {
      if (editLocationId && onLocationFromUrl) {
        fetch(`/api/locations/${editLocationId}`)
          .then((res) => res.json())
          .then((data) => {
            const userSaveData = data.userSave;
            const locationData = userSaveData?.location;

            if (!userSaveData || !locationData) {
              throw new Error("Invalid location data");
            }

            const markerData = {
              id: locationData.placeId,
              position: { lat: locationData.lat, lng: locationData.lng },
              data: {
                placeId: locationData.placeId,
                name: locationData.name,
                address: locationData.address,
                type: locationData.type,
                rating: locationData.rating,
                latitude: locationData.lat,
                longitude: locationData.lng,
                street: locationData.street,
                number: locationData.number,
                city: locationData.city,
                state: locationData.state,
                zipcode: locationData.zipcode,
                productionNotes: locationData.productionNotes,
                entryPoint: locationData.entryPoint,
                parking: locationData.parking,
                access: locationData.access,
                indoorOutdoor: locationData.indoorOutdoor,
                isPermanent: locationData.isPermanent,
                photoUrls: locationData.photoUrls,
                permitRequired: locationData.permitRequired,
                permitCost: locationData.permitCost,
                contactPerson: locationData.contactPerson,
                contactPhone: locationData.contactPhone,
                operatingHours: locationData.operatingHours,
                restrictions: locationData.restrictions,
                bestTimeOfDay: locationData.bestTimeOfDay,
              },
              userSave: userSaveData,
            } as unknown as MarkerData;

            onLocationFromUrl(markerData);
            panToWithOffset(position, zoom);
          })
          .catch((err) => {
            console.error("Failed to fetch location:", err);
            map.setOptions({
              center: position,
              zoom,
            });
          });
      } else {
        map.setOptions({
          center: position,
          zoom,
        });
      }
    }
  }, [searchParams, map]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    map,
    hasInitialFit,
    handleMapLoad,
    panToWithOffset,
  };
}
