"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LocationDetailPanel } from "@/components/panels/LocationDetailPanel";
import { loadSharedLocation } from "@/components/share/SharedLocationClient";
import { watchAccess } from "@/lib/access-revalidation";
import type { ShareLinkDetails } from "@/lib/share-links";
import type { Location } from "@/types/location";

export function SharedLocationPanel({
  token,
  onClose,
}: {
  token: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [share, setShare] = useState<ShareLinkDetails | null>(null);
  const [failed, setFailed] = useState(false);
  const retry = useRef<(() => void) | null>(null);

  useEffect(() => {
    const watcher = watchAccess({
      load: async (signal) => {
        const result = await loadSharedLocation(token, signal);
        if (result.view !== "full" || !result.panel) {
          throw new Error("Shared location access is no longer available");
        }
        return result;
      },
      onChecking: () => {
        setShare(null);
        setFailed(false);
      },
      onSuccess: (result) => {
        setShare(result);
        setFailed(false);
      },
      onError: (error) => {
        console.error("Could not verify shared location access:", error);
        setShare(null);
        setFailed(true);
      },
    });
    retry.current = watcher.check;
    return () => {
      retry.current = null;
      watcher.stop();
    };
  }, [token]);

  if (!share?.panel) {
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

  const panel = share.panel;
  const location: Location = {
    ...panel,
    productionDate: panel.productionDate ? new Date(panel.productionDate) : null,
    lastModifiedAt: panel.lastModifiedAt ? new Date(panel.lastModifiedAt) : null,
    createdAt: new Date(panel.createdAt),
    updatedAt: new Date(panel.updatedAt),
  };
  return (
    <TooltipProvider>
      <LocationDetailPanel
        location={location}
        source="friend"
        canEdit={false}
        verifyAssessment={false}
        sharedPhotos={share.photos}
        sharedContacts={share.contacts}
        onClose={onClose}
        onViewOnMap={() => {
          router.push(`/map?lat=${location.lat}&lng=${location.lng}&zoom=17`);
        }}
      />
    </TooltipProvider>
  );
}
