"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { watchAccess } from "@/lib/access-revalidation";
import { siteAssessmentFields } from "@/lib/site-assessment-fields";
import { siteAssessmentResponseSchema } from "@/lib/site-assessment-response";

const responseSchema = z.object({
  name: z.string(),
  address: z.string().nullable(),
  siteAssessment: siteAssessmentResponseSchema.nullable(),
  photoUrl: z.string().nullable(),
});
type PublicAssessment = z.infer<typeof responseSchema>;

export function PublicAssessmentClient({ locationId }: { locationId: number }) {
  const [snapshot, setSnapshot] = useState<{ id: number; value: PublicAssessment } | null>(null);
  const [failedId, setFailedId] = useState<number | null>(null);
  const retry = useRef<(() => void) | null>(null);

  useEffect(() => {
    const watcher = watchAccess({
      load: async (signal) => {
        const response = await fetch(`/api/site-assessment/public/${locationId}`, {
          cache: "no-store",
          signal,
        });
        if (!response.ok) throw new Error(`Public assessment check failed (${response.status})`);
        return responseSchema.parse(await response.json());
      },
      onChecking: () => {
        setSnapshot(null);
        setFailedId(null);
      },
      onSuccess: (value) => {
        setSnapshot({ id: locationId, value });
        setFailedId(null);
      },
      onError: (error) => {
        console.error("Could not verify public assessment:", error);
        setSnapshot(null);
        setFailedId(locationId);
      },
    });
    retry.current = watcher.check;
    return () => {
      retry.current = null;
      watcher.stop();
    };
  }, [locationId]);

  if (!snapshot || snapshot.id !== locationId) {
    const failed = failedId === locationId;
    return (
      <main className="mx-auto max-w-lg space-y-4 px-4 py-6">
        <p role={failed ? "alert" : "status"}>
          {failed ? "Unable to verify access to this location." : "Checking location access..."}
        </p>
        {failed && <Button variant="outline" onClick={() => retry.current?.()}>Retry</Button>}
      </main>
    );
  }

  const location = snapshot.value;
  const fields = siteAssessmentFields(location.siteAssessment);
  return (
    <main className="mx-auto max-w-lg space-y-4 px-4 py-6">
      {location.photoUrl && (
        <div className="relative h-64 overflow-hidden rounded-xl bg-muted sm:h-80">
          <Image
            src={location.photoUrl}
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
