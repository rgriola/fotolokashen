"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ExternalLink, MapPin, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";
import type { ShareLinkPayload } from "@/lib/share-links";
import { sharedLocationMapUrl } from "@/lib/shared-location-map";
import { SHARE_DETAIL_KEY, SHARE_RETURN_KEY } from "@/lib/share-return";
import { hasAcceptedLegalDocuments } from "@/lib/legal";
import { siteAssessmentFields } from "@/lib/site-assessment-fields";
import { watchAccess } from "@/lib/access-revalidation";

interface SharedLocationClientProps {
  token: string;
}

export async function loadSharedLocation(token: string, signal: AbortSignal) {
  const url = `/api/share/${encodeURIComponent(token)}`;
  let response = await fetch(url, {
    cache: "no-store",
    credentials: "include",
    signal,
  });
  if (response.status === 403) {
    const error = await response.json() as { code?: string };
    if (error.code === "TERMS_ACCEPTANCE_REQUIRED") {
      response = await fetch(url, { cache: "no-store", credentials: "omit", signal });
    }
  }
  if (!response.ok) throw new Error(`Share access check failed (${response.status})`);
  const data = await response.json() as { share?: ShareLinkPayload };
  if (
    !data.share ||
    (data.share.view !== "full" && data.share.view !== "preview") ||
    !Array.isArray(data.share.photos)
  ) {
    throw new Error("Invalid share access response");
  }
  return data.share;
}

export default function SharedLocationClient({
  token,
}: SharedLocationClientProps) {
  const [fresh, setFresh] = useState<{ token: string; share: ShareLinkPayload } | null>(null);
  const [accessError, setAccessError] = useState<string | null>(null);
  const retry = useRef<(() => void) | null>(null);
  const router = useRouter();

  useEffect(() => {
    const watcher = watchAccess({
      load: (signal) => loadSharedLocation(token, signal),
      onChecking: () => {
        setFresh(null);
        setAccessError(null);
      },
      onSuccess: (share) => {
        if (share.view === "full" && share.panel) {
          try {
            sessionStorage.setItem(SHARE_DETAIL_KEY, token);
            router.replace("/locations?shared=1");
          } catch (error) {
            console.error("Could not open shared location:", error);
            setFresh(null);
            setAccessError(token);
          }
          return;
        }
        setFresh({ token, share });
        setAccessError(null);
      },
      onError: (error) => {
        console.error("Could not verify share access:", error);
        setFresh(null);
        setAccessError(token);
      },
    });
    retry.current = watcher.check;
    return () => {
      retry.current = null;
      watcher.stop();
    };
  }, [token, router]);

  const failed = accessError === token;
  if (!fresh || fresh.token !== token) {
    return (
      <main className="mx-auto max-w-lg px-4 py-6">
        <p role={failed ? "alert" : "status"}>
          {failed ? "Unable to verify access to this location." : "Checking location access..."}
        </p>
        {failed && (
          <Button variant="outline" onClick={() => retry.current?.()}>
            Retry
          </Button>
        )}
      </main>
    );
  }

  return <SharedLocationDetails location={fresh.share} token={token} />;
}

export function SharedLocationDetails({
  location,
  token,
}: SharedLocationClientProps & { location: ShareLinkPayload }) {
  const [currentPhotoIndex, setCurrentPhotoIndex] = useState(0);
  const [signInError, setSignInError] = useState<string | null>(null);
  const { user, isLoading, isError } = useAuth();
  const router = useRouter();
  const currentPhoto = location.photos[currentPhotoIndex];
  const details = location.view === "full" ? location : null;

  const continueToAccount = (path: "/login" | "/accept-terms") => {
    try {
      sessionStorage.setItem(SHARE_RETURN_KEY, token);
      router.push(`${path}?returnUrl=%2Fshare-continue`);
    } catch (error) {
      console.error("Could not save share link for sign-in:", error);
      setSignInError(
        "Unable to continue to sign in. Please enable browser storage and try again.",
      );
    }
  };

  const logistics: [string, string][] = details
    ? [
        ["Access", details.access],
        ["Entry point", details.entryPoint],
        ["Parking", details.parking],
        ["Best time", details.bestTimeOfDay],
        ["Indoor / outdoor", details.indoorOutdoor],
        ["Hours", details.operatingHours],
      ].filter((field): field is [string, string] => Boolean(field[1]))
    : [];
  const assessment = siteAssessmentFields(details?.siteAssessment);
  const productionDate = details?.productionDate
    ? new Intl.DateTimeFormat("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(details.productionDate))
    : null;

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card px-4 py-3">
        <div className="mx-auto flex max-w-lg items-center justify-between">
          <div className="flex items-center gap-2">
            <Image
              src="/AppIcon.png"
              alt="fotolokashen"
              width={28}
              height={28}
              className="rounded"
            />
            <span className="text-sm font-semibold">fotolokashen</span>
          </div>
          <Button size="sm" asChild>
            <a href={`fotolokashen://share/${token}`}>
              <Smartphone className="mr-1 h-4 w-4" /> Open in App
            </a>
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-lg space-y-4 px-4 py-6">
        {currentPhoto && (
          <div className="relative overflow-hidden rounded-xl bg-muted">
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
            {location.photos.length > 1 && (
              <div className="absolute bottom-3 left-0 right-0 flex justify-center gap-2">
                {location.photos.map((photo, index) => (
                  <button
                    key={photo.id}
                    onClick={() => setCurrentPhotoIndex(index)}
                    className={`h-2 w-2 rounded-full transition-all ${
                      index === currentPhotoIndex
                        ? "scale-110 bg-primary"
                        : "bg-background/80"
                    }`}
                    aria-label={`Photo ${index + 1}`}
                    aria-pressed={index === currentPhotoIndex}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        <div className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-sm">
          <h1>{location.name}</h1>
          {details?.type && (
            <p className="text-muted-foreground">{details.type}</p>
          )}
          {location.address && (
            <div className="flex items-start gap-2">
              <MapPin aria-hidden="true" className="mt-1 h-4 w-4 shrink-0" />
              {details ? (
                <a
                  className="text-sm text-primary underline"
                  href={sharedLocationMapUrl(details.lat, details.lng)}
                >
                  {location.address}
                </a>
              ) : (
                <p>{location.address}</p>
              )}
            </div>
          )}
          {details && (
            <Button variant="outline" size="sm" asChild>
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${details.lat},${details.lng}`}
                target="_blank"
                rel="noopener noreferrer"
                referrerPolicy="no-referrer"
              >
                <ExternalLink className="mr-1 h-4 w-4" /> Directions
              </a>
            </Button>
          )}
        </div>

        {location.productionNotes && (
          <ShareSection title="Production notes">
            <p className="whitespace-pre-wrap text-muted-foreground">
              {location.productionNotes}
            </p>
          </ShareSection>
        )}
        {assessment.length > 0 && (
          <ShareSection title="Site assessment">
            <ShareFields fields={assessment} />
          </ShareSection>
        )}
        {logistics.length > 0 && (
          <ShareSection title="Logistics">
            <ShareFields fields={logistics} />
          </ShareSection>
        )}
        {details && (
          <ShareSection title="Permits">
            <ShareFields
              fields={[
                ["Required", details.permitRequired ? "Yes" : "No"],
                ...(details.permitCost !== null
                  ? [
                      [
                        "Cost",
                        details.permitCost === 0
                          ? "Free"
                          : `$${details.permitCost}`,
                      ] as [string, string],
                    ]
                  : []),
                ...(details.restrictions
                  ? [["Restrictions", details.restrictions] as [string, string]]
                  : []),
              ]}
            />
          </ShareSection>
        )}
        {productionDate && (
          <ShareSection title="Production date">
            <p className="text-muted-foreground">{productionDate}</p>
          </ShareSection>
        )}
        {details &&
          (details.contactPerson ||
            details.contactPhone ||
            details.contacts.length > 0) && (
            <ShareSection title="Contacts">
              <ShareFields
                fields={[
                  ...(details.contactPerson
                    ? [["Contact", details.contactPerson] as [string, string]]
                    : []),
                  ...(details.contactPhone
                    ? [["Phone", details.contactPhone] as [string, string]]
                    : []),
                ]}
              />
              {details.contacts.map((contact, index) => (
                <div key={index} className="space-y-1">
                  <p className="font-semibold">{contact.name}</p>
                  {[contact.role, contact.email, contact.phone, contact.notes]
                    .filter(Boolean)
                    .map((value, i) => (
                      <p
                        key={i}
                        className="whitespace-pre-wrap text-muted-foreground"
                      >
                        {value}
                      </p>
                    ))}
                </div>
              ))}
            </ShareSection>
          )}
        {location.view === "preview" && (
          <ShareSection title="Shared location preview">
            {isLoading ? (
              <p className="text-muted-foreground">
                Checking account access...
              </p>
            ) : isError ? (
              <p role="alert" className="text-destructive">
                Unable to check account access. Please reload and try again.
              </p>
            ) : user && !hasAcceptedLegalDocuments(user) ? (
              <>
                <p className="text-muted-foreground">
                  Accept the current terms to see details available to your
                  account.
                </p>
                <Button onClick={() => continueToAccount("/accept-terms")}>
                  Review terms
                </Button>
                {signInError && (
                  <p role="alert" className="text-destructive">
                    {signInError}
                  </p>
                )}
              </>
            ) : user ? (
              <p className="text-muted-foreground">
                Your account does not have access to more details for this
                location.
              </p>
            ) : (
              <>
                <p className="text-muted-foreground">
                  Sign in to see details available to your account.
                </p>
                <Button onClick={() => continueToAccount("/login")}>
                  Sign in
                </Button>
                {signInError && (
                  <p role="alert" className="text-destructive">
                    {signInError}
                  </p>
                )}
              </>
            )}
          </ShareSection>
        )}
        <p className="py-4 text-center text-xs text-muted-foreground">
          Shared via fotolokashen
        </p>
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
    <section className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-sm">
      <h2>{title}</h2>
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
