"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LocationDetailPanel } from "@/components/panels/LocationDetailPanel";
import { loadSharedLocation } from "@/components/share/SharedLocationClient";
import { watchAccess } from "@/lib/access-revalidation";
import type { ShareLinkDetails } from "@/lib/share-links";
import type { Location, UserSave } from "@/types/location";

export async function loadSharedPanel(token: string, signal: AbortSignal) {
  const share = await loadSharedLocation(token, signal);
  if (share.view !== "full" || !share.panel) {
    throw new Error("Shared location access is no longer available");
  }
  if (share.ownerSaveId === undefined) return { share, ownerLocation: null };
  if (!Number.isSafeInteger(share.ownerSaveId) || share.ownerSaveId <= 0) {
    throw new Error("Invalid owner save ID");
  }

  const response = await fetch(`/api/locations/${share.ownerSaveId}`, {
    cache: "no-store",
    credentials: "include",
    signal,
  });
  if (!response.ok) throw new Error(`Owner location access check failed (${response.status})`);
  const data = await response.json() as { userSave?: UserSave & { location?: Location } };
  const save = data.userSave;
  if (
    !save?.location || save.id !== share.ownerSaveId ||
    save.locationId !== share.panel.id || save.location.id !== share.panel.id ||
    save.userId !== share.panel.createdBy || save.location.createdBy !== share.panel.createdBy
  ) {
    throw new Error("Invalid owner location response");
  }
  return {
    share,
    ownerLocation: { ...save.location, userSave: save },
  };
}

export function SharedLocationPanel({
  token,
  onClose,
  onOwnerEdit,
  onOwnerDelete,
  onOwnerShare,
  onOwnerViewOnMap,
}: {
  token: string;
  onClose: () => void;
  onOwnerEdit: (location: Location) => void;
  onOwnerDelete: (id: number) => void;
  onOwnerShare: (location: Location) => void;
  onOwnerViewOnMap: (location: Location) => void;
}) {
  const router = useRouter();
  const [result, setResult] = useState<{
    share: ShareLinkDetails;
    ownerLocation: Location | null;
  } | null>(null);
  const [failed, setFailed] = useState(false);
  const retry = useRef<(() => void) | null>(null);

  useEffect(() => {
    const watcher = watchAccess({
      load: (signal) => loadSharedPanel(token, signal),
      onChecking: () => {
        setResult(null);
        setFailed(false);
      },
      onSuccess: (result) => {
        setResult(result);
        setFailed(false);
      },
      onError: (error) => {
        console.error("Could not verify shared location access:", error);
        setResult(null);
        setFailed(true);
      },
    });
    retry.current = watcher.check;
    return () => {
      retry.current = null;
      watcher.stop();
    };
  }, [token]);

  const panel = result?.share.panel;
  if (!result || !panel) {
    return (
      <div className="space-y-4 p-4">
        <p role={failed ? "alert" : "status"}>
          {failed ? "Unable to verify access to this location." : "Checking location access..."}
        </p>
        {failed && <Button variant="outline" onClick={() => retry.current?.()}>Retry</Button>}
        <Button variant="outline" onClick={onClose}>Close</Button>
      </div>
    );
  }

  const { share, ownerLocation } = result;
  const sharedLocation: Location = {
    ...panel,
    productionDate: panel.productionDate ? new Date(panel.productionDate) : null,
    lastModifiedAt: panel.lastModifiedAt ? new Date(panel.lastModifiedAt) : null,
    createdAt: new Date(panel.createdAt),
    updatedAt: new Date(panel.updatedAt),
  };
  const location = ownerLocation ?? sharedLocation;
  return (
    <TooltipProvider>
      <LocationDetailPanel
        location={location}
        source={ownerLocation ? "user" : "friend"}
        canEdit={ownerLocation !== null}
        verifyAssessment={false}
        sharedPhotos={share.photos}
        sharedContacts={share.contacts}
        onEdit={ownerLocation ? onOwnerEdit : undefined}
        onDelete={ownerLocation ? onOwnerDelete : undefined}
        onShare={ownerLocation ? onOwnerShare : undefined}
        onClose={onClose}
        onViewOnMap={ownerLocation ? onOwnerViewOnMap : () => {
          router.push(`/map?lat=${location.lat}&lng=${location.lng}&zoom=17`);
        }}
      />
    </TooltipProvider>
  );
}
