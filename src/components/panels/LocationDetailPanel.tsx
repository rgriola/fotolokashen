"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { z } from "zod";
import Link from "next/link";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";
import {
  MapPin,
  Edit,
  Trash2,
  Share2,
  Map,
  Calendar,
  User,
  Clock,
  Navigation,
  Building2,
  DollarSign,
  Phone,
  AlertCircle,
  AlertTriangle,
  Key,
  X,
  Copy,
  Link2,
  Globe,
  Lock,
  Users,
  Bookmark,
  Info,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import { PhotoGallery, type GalleryPhoto } from "../locations/PhotoGallery";
import type { Location } from "@/types/location";
import { getOptimizedAvatarUrl } from "@/lib/storage";
import { TYPE_COLOR_MAP, DEFAULT_MARKER_COLOR } from "@/lib/map-icon-colors";
import { watchAccess } from "@/lib/access-revalidation";
import { siteAssessmentResponseSchema } from "@/lib/site-assessment-response";
import { usePublicLocation } from "@/hooks/usePublicLocation";
import type { PublicLocation } from "@/hooks/usePublicLocations";
import { profileLocationMapHref } from "@/lib/profile-location-navigation";
import { TOAST } from "@/lib/constants/messages";

interface LocationDetailPanelProps {
  location: Location;
  onEdit?: (location: Location) => void;
  onDelete?: (id: number) => void;
  onShare?: (location: Location) => void;
  onViewOnMap?: (location: Location) => void;
  onClose?: () => void;
  source?: "user" | "friend" | "public";
  saverId?: number;
  verifyAssessment?: boolean;
  canEdit?: boolean;
  sharedPhotos?: GalleryPhoto[];
  sharedContacts?: {
    name: string;
    role: string | null;
    email: string | null;
    phone: string | null;
    notes: string | null;
  }[];
}

const socialAccessSchema = z.object({ siteAssessment: siteAssessmentResponseSchema.nullable() });
const savedAccessSchema = socialAccessSchema.extend({
  contactPerson: z.string().nullable(),
  contactPhone: z.string().nullable(),
  entryPoint: z.string().nullable(),
  parking: z.string().nullable(),
  access: z.string().nullable(),
  operatingHours: z.string().nullable(),
});
type AccessSnapshot = z.infer<typeof socialAccessSchema> | z.infer<typeof savedAccessSchema>;

export function LocationDetailPanel(props: LocationDetailPanelProps) {
  const source = props.source ?? "user";
  const publicLookup = usePublicLocation(props.location.id);
  const publicLocation = !publicLookup.isFetching && !publicLookup.isError
    ? publicLookup.data
    : null;
  const needsCheck = props.verifyAssessment !== false && props.location.siteAssessment !== undefined;
  const saverId = props.saverId ?? props.location.userSave?.userId;
  const url = needsCheck && (source === "user" || saverId)
    ? `/api/locations/${props.location.id}/assessment-access?${new URLSearchParams({
        source,
        ...(source !== "user" && { saver: String(saverId) }),
      })}`
    : null;
  const [snapshot, setSnapshot] = useState<{ url: string; value: AccessSnapshot } | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const retry = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!url) return;
    const watcher = watchAccess({
      load: async (signal) => {
        const response = await fetch(url, { cache: "no-store", credentials: "include", signal });
        if (!response.ok) throw new Error(`Assessment access check failed (${response.status})`);
        return (source === "user" ? savedAccessSchema : socialAccessSchema).parse(await response.json());
      },
      onChecking: () => {
        setSnapshot(null);
        setFailedUrl(null);
      },
      onSuccess: (value) => {
        setSnapshot({ url, value });
        setFailedUrl(null);
      },
      onError: (error) => {
        console.error("Could not verify assessment access:", error);
        setSnapshot(null);
        setFailedUrl(url);
      },
    });
    retry.current = watcher.check;
    return () => {
      retry.current = null;
      watcher.stop();
    };
  }, [url, source]);

  if (needsCheck && (!url || snapshot?.url !== url)) {
    const failed = !url || failedUrl === url;
    return (
      <div className="space-y-4 p-4">
        <p role={failed ? "alert" : "status"}>
          {failed ? "Unable to verify access to this location." : "Checking location access..."}
        </p>
        {failed && url && (
          <Button variant="outline" onClick={() => retry.current?.()}>Retry</Button>
        )}
        {props.onClose && <Button variant="outline" onClick={props.onClose}>Close</Button>}
      </div>
    );
  }

  return (
    <LocationDetailPanelContent
      {...props}
      location={{
        ...props.location,
        ...(needsCheck && snapshot ? snapshot.value : {}),
        ...(source === "public" && {
          contactPerson: publicLocation?.contactPerson ?? null,
          contactPhone: publicLocation?.contactPhone ?? null,
        }),
      }}
      sharedContacts={source === "public" ? publicLocation?.contacts : props.sharedContacts}
      publicLocation={publicLocation}
      publicLookupError={publicLookup.isError}
    />
  );
}

function LocationDetailPanelContent({
  location,
  onEdit,
  onDelete,
  onShare,
  onViewOnMap,
  onClose,
  source = "user",
  canEdit = true,
  sharedPhotos,
  sharedContacts,
  publicLocation,
  publicLookupError,
}: LocationDetailPanelProps & {
  publicLocation: PublicLocation | null | undefined;
  publicLookupError: boolean;
}) {
  const router = useRouter();
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showPhotoCaption, setShowPhotoCaption] = useState(true);

  const entryPoint = location.entryPoint ?? location.siteAssessment?.entryPoint;
  const parking = location.parking ?? location.siteAssessment?.parking;
  const access = location.access ?? location.siteAssessment?.access;
  const operatingHours =
    location.operatingHours ?? location.siteAssessment?.operatingHours;
  const photos = sharedPhotos ?? location.photos;

  const typeColor =
    (location.type
      ? TYPE_COLOR_MAP[location.type] || DEFAULT_MARKER_COLOR
      : DEFAULT_MARKER_COLOR);

  const getVisibilityIcon = () => {
    const visibility = location.userSave?.visibility;
    if (!visibility) return null;
    switch (visibility) {
      case "public":
        return <Globe className="w-3 h-3 ml-1.5" />;
      case "private":
        return <Lock className="w-3 h-3 ml-1.5" />;
      case "following":
        return <Users className="w-3 h-3 ml-1.5" />;
      default:
        return <Lock className="w-3 h-3 ml-1.5" />;
    }
  };

  const formatDate = (dateString: string | Date) => {
    try {
      const date = new Date(dateString);
      return date.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
    } catch {
      return String(dateString);
    }
  };

  const handleViewOnMap = () => {
    if (onViewOnMap) {
      onViewOnMap(location);
    } else {
      // Use UserSave ID for the edit parameter (API expects UserSave ID)
      const userSaveId = location.userSave?.id || location.id;
      router.push(
        `/map?lat=${location.lat}&lng=${location.lng}&zoom=17&edit=${userSaveId}`,
      );
    }
  };

  const handleCopyPublicUrl = async () => {
    if (!publicLocation) return;
    try {
      const url = new URL(profileLocationMapHref(publicLocation), window.location.origin);
      await navigator.clipboard.writeText(url.toString());
      toast.success(TOAST.SHARING.LINK_COPIED);
    } catch (error) {
      console.error("Could not copy public location URL:", error);
      toast.error(TOAST.SHARING.COPY_FAILED);
    }
  };

  return (
    <div className="flex flex-col h-full">
      {/* Header - Fixed at top */}
      <div className="px-4 pb-3 border-b shrink-0">
        {/* Title with Close Button */}
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-xl font-bold flex-1 flex items-center justify-between gap-2">
            <span>{location.name}</span>
            {location.type && (
              <Badge
                style={{
                  backgroundColor: typeColor,
                  color: "white",
                }}
                className="h-7 flex items-center gap-1 shrink-0"
              >
                <span>{location.type}</span>
                {getVisibilityIcon()}
              </Badge>
            )}
          </h2>
          {onClose && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={onClose}
                  className="h-8 w-8 hover:bg-muted shrink-0"
                >
                  <X className="w-4 h-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent
                side="bottom"
                className="bg-foreground text-background border-border"
              >
                <p>Close panel</p>
              </TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-4 pb-4">
        {/* Photo + Overlays */}
        <div className="relative">
          <div className="absolute top-2 left-2 flex flex-col gap-1.5 z-10">
            {source === "user" && canEdit && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="secondary"
                    size="icon"
                    onClick={() => onEdit?.(location)}
                    className="h-7 w-7 bg-white/90 hover:bg-white shadow-md backdrop-blur-sm"
                  >
                    <Edit className="w-3.5 h-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent
                  side="bottom"
                  className="bg-foreground text-background border-border"
                >
                  <p>Edit location</p>
                </TooltipContent>
              </Tooltip>
            )}
            {onShare && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="secondary"
                    size="icon"
                    onClick={() => onShare(location)}
                    className="h-7 w-7 bg-white/90 hover:bg-white shadow-md backdrop-blur-sm"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent
                  side="bottom"
                  className="bg-foreground text-background border-border"
                >
                  <p>Share location</p>
                </TooltipContent>
              </Tooltip>
            )}
            {publicLocation && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="secondary"
                    size="icon"
                    onClick={handleCopyPublicUrl}
                    aria-label="Copy public location URL"
                    className="h-7 w-7 bg-card/90 hover:bg-card shadow-md backdrop-blur-sm"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  <p>Copy public location URL</p>
                </TooltipContent>
              </Tooltip>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="secondary"
                  size="icon"
                  onClick={handleViewOnMap}
                  className="h-7 w-7 bg-white/90 hover:bg-white shadow-md backdrop-blur-sm"
                >
                  <Map className="w-3.5 h-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent
                side="bottom"
                className="bg-foreground text-background border-border"
              >
                <p>View on map</p>
              </TooltipContent>
            </Tooltip>
            {photos && photos.length > 0 && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="secondary"
                    size="icon"
                    onClick={() => setShowPhotoCaption(!showPhotoCaption)}
                    className={
                      showPhotoCaption
                        ? "h-7 w-7 bg-white/90 hover:bg-white shadow-md backdrop-blur-sm"
                        : "h-7 w-7 bg-primary text-primary-foreground hover:bg-primary/90 shadow-md backdrop-blur-sm"
                    }
                  >
                    <Info className="w-3.5 h-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent
                  side="bottom"
                  className="bg-foreground text-background border-border"
                >
                  <p>{showPhotoCaption ? "Show photo info" : "Show caption"}</p>
                </TooltipContent>
              </Tooltip>
            )}
          </div>

          {/* Delete button - Overlay top-right */}
          <div className="absolute top-2 right-2 flex gap-1.5 z-10">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="secondary"
                  size="icon"
                  onClick={() => {
                    if (source === "user" && canEdit && onDelete) {
                      setShowDeleteDialog(true);
                    }
                  }}
                  className="h-7 w-7 bg-white/90 hover:bg-white shadow-md backdrop-blur-sm text-destructive hover:text-destructive disabled:text-muted-foreground"
                  disabled={source !== "user" || !canEdit}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent
                side="bottom"
                className="bg-foreground text-background border-border"
              >
                <p>
                  {source !== "user"
                    ? "You cannot delete this location"
                    : "Delete location"}
                </p>
              </TooltipContent>
            </Tooltip>
          </div>
          {photos && photos.length > 0 ? (
            <PhotoGallery
              key={sharedPhotos?.map((photo) => photo.id).join(",")}
              photos={photos}
              locationName={location.name}
              showCaption={showPhotoCaption}
            />
          ) : (
            <div className="relative h-64 bg-linear-to-br from-muted to-muted/50 overflow-hidden rounded-lg">
              <Image
                src={`https://maps.googleapis.com/maps/api/staticmap?center=${location.lat},${location.lng}&zoom=16&size=800x400&scale=2&maptype=roadmap&markers=color:red%7C${location.lat},${location.lng}&key=${process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || ""}`}
                alt={`Map of ${location.name}`}
                fill
                className="object-contain"
                sizes="(max-width: 768px) 100vw, 800px"
                unoptimized
                onError={(e) => {
                  const target = e.target as HTMLImageElement;
                  target.style.display = "none";
                  const parent = target.parentElement;
                  if (parent) {
                    parent.innerHTML =
                      '<div class="w-full h-full flex items-center justify-center bg-linear-to-br from-primary/10 to-primary/5"><svg class="w-20 h-20 text-muted-foreground/30" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7"></path></svg></div>';
                  }
                }}
              />
            </div>
          )}
        </div>

        {/* All Content - Single Scrollable Section */}
        {publicLookupError && (
          <p role="status" className="mt-4 text-muted-foreground">
            Unable to verify whether a public location URL is available.
          </p>
        )}
        <div className="grid grid-cols-2 gap-4 mt-4">
          {/* Owner Info - Always visible for consistency */}
          {location.userSave?.user && (
            <div className="col-span-2 space-y-2">
              <h3 className="font-semibold text-sm text-muted-foreground">
                Saved By
              </h3>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Link
                    href={`/@${location.userSave.user.username}`}
                    className="flex items-center gap-2.5 p-3 rounded-lg border hover:bg-accent/50 transition-colors"
                  >
                    <Avatar className="h-10 w-10">
                      {location.userSave.user.avatar ? (
                        <AvatarImage
                          src={
                            getOptimizedAvatarUrl(
                              location.userSave.user.avatar,
                              64,
                            ) || location.userSave.user.avatar
                          }
                          alt={location.userSave.user.username}
                        />
                      ) : null}
                      <AvatarFallback>
                        {location.userSave.user.username
                          .substring(0, 2)
                          .toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex flex-col">
                      <span className="text-sm font-medium">
                        {location.userSave.user.firstName &&
                        location.userSave.user.lastName
                          ? `${location.userSave.user.firstName} ${location.userSave.user.lastName}`
                          : `@${location.userSave.user.username}`}
                      </span>
                      {location.userSave.user.firstName &&
                        location.userSave.user.lastName && (
                          <span className="text-xs text-muted-foreground">
                            @{location.userSave.user.username}
                          </span>
                        )}
                    </div>
                  </Link>
                </TooltipTrigger>
                <TooltipContent
                  side="bottom"
                  className="bg-foreground text-background border-border"
                >
                  <p>View profile</p>
                </TooltipContent>
              </Tooltip>
            </div>
          )}

          {/* Address & Coordinates Combined */}
          <div className="space-y-2">
            <div className="flex items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      navigator.clipboard.writeText(location.address || "");
                    }}
                    className="h-7 px-2"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent
                  side="bottom"
                  className="bg-foreground text-background border-border"
                >
                  <p>Copy address</p>
                </TooltipContent>
              </Tooltip>
              <h3 className="font-semibold text-sm text-muted-foreground">
                Address
              </h3>
            </div>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={handleViewOnMap}
                  className="text-left w-full p-3 rounded-lg border hover:bg-accent transition-colors group"
                >
                  <div className="flex items-start gap-2">
                    <MapPin className="w-4 h-4 mt-0.5 text-primary group-hover:scale-110 transition-transform" />
                    <div className="flex-1 space-y-2">
                      <p className="font-medium group-hover:text-primary transition-colors">
                        {location.address}
                      </p>
                      {location.lat != null && location.lng != null && (
                        <div className="flex items-start gap-2">
                          <Navigation className="w-3 h-3 mt-0.5 text-muted-foreground shrink-0" />
                          <code className="text-left text-xs font-mono text-muted-foreground">
                            {location.lat.toFixed(6)}, {location.lng.toFixed(6)}
                          </code>
                        </div>
                      )}
                      <p className="text-xs text-muted-foreground">
                        Click to view on map
                      </p>
                    </div>
                  </div>
                </button>
              </TooltipTrigger>
              <TooltipContent
                side="bottom"
                className="bg-foreground text-background border-border"
              >
                <p>View on map</p>
              </TooltipContent>
            </Tooltip>
          </div>

          {/* Production Date */}
          {location.productionDate && (
            <div className="space-y-2">
              <h3 className="font-semibold text-sm text-muted-foreground">
                Production Date
              </h3>
              <div className="flex items-center gap-2 p-3 bg-muted rounded-lg">
                <Calendar className="w-4 h-4 text-primary" />
                <span className="text-sm font-medium">
                  {(() => {
                    const d = new Date(location.productionDate);
                    return new Date(
                      Date.UTC(
                        d.getUTCFullYear(),
                        d.getUTCMonth(),
                        d.getUTCDate(),
                      ),
                    ).toLocaleDateString("en-US", {
                      year: "numeric",
                      month: "long",
                      day: "numeric",
                      timeZone: "UTC",
                    });
                  })()}
                </span>
              </div>
            </div>
          )}

          {/* Production Notes - full width */}
          {location.productionNotes && (
            <div className="col-span-2 space-y-2">
              <h3 className="font-semibold text-sm text-muted-foreground">
                Production Notes
              </h3>
              <p className="text-sm p-3 bg-muted rounded-lg whitespace-pre-wrap">
                {location.productionNotes}
              </p>
            </div>
          )}

          {/* Tags */}
          {location.userSave?.tags && location.userSave.tags.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-semibold text-sm text-muted-foreground">
                Tags
              </h3>
              <div className="flex flex-wrap gap-2">
                {location.userSave.tags.map((tag, index) => (
                  <Badge key={index} variant="outline">
                    {tag}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          {/* Indoor/Outdoor */}
          {location.indoorOutdoor && (
            <div className="space-y-2">
              <h3 className="font-semibold text-sm text-muted-foreground">
                Environment
              </h3>
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-muted-foreground" />
                <span className="capitalize">{location.indoorOutdoor}</span>
              </div>
            </div>
          )}

          {location.siteAssessment &&
            ([
              ["lighting", "Lighting"],
              ["power", "Power"],
              ["facilities", "Facilities"],
              ["camera", "Camera Department"],
              ["lodging", "Lodging"],
            ] as const).map(([field, label]) => {
              const value = location.siteAssessment?.[field];
              return value ? (
                <div key={field} className="space-y-2">
                  <h3 className="font-semibold text-sm text-muted-foreground">{label}</h3>
                  <p className="text-sm whitespace-pre-wrap">{value}</p>
                </div>
              ) : null;
            })}
          {/* Entry Point */}
          {entryPoint && (
            <div className="space-y-2">
              <h3 className="font-semibold text-sm text-muted-foreground">
                Entry Point
              </h3>
              <p className="text-sm">{entryPoint}</p>
            </div>
          )}

          {/* Parking */}
          {parking && (
            <div className="space-y-2">
              <h3 className="font-semibold text-sm text-muted-foreground">
                Parking
              </h3>
              <p className="text-sm">{parking}</p>
            </div>
          )}

          {/* Access */}
          {access && (
            <div className="space-y-2">
              <h3 className="font-semibold text-sm text-muted-foreground">
                Access
              </h3>
              <p className="text-sm">{access}</p>
            </div>
          )}

          {/* Operating Hours */}
          {operatingHours && (
            <div className="space-y-2">
              <h3 className="font-semibold text-sm text-muted-foreground">
                Operating Hours
              </h3>
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-muted-foreground" />
                <span className="text-sm">{operatingHours}</span>
              </div>
            </div>
          )}

          {/* Contact Person */}
          {location.contactPerson && (
            <div className="space-y-2">
              <h3 className="font-semibold text-sm text-muted-foreground">
                Contact Person
              </h3>
              <div className="flex items-center gap-2">
                <User className="w-4 h-4 text-muted-foreground" />
                <span className="text-sm">{location.contactPerson}</span>
              </div>
            </div>
          )}

          {/* Contact Phone */}
          {location.contactPhone && (
            <div className="space-y-2">
              <h3 className="font-semibold text-sm text-muted-foreground">
                Contact Phone
              </h3>
              <div className="flex items-center gap-2">
                <Phone className="w-4 h-4 text-muted-foreground" />
                <Tooltip>
                  <TooltipTrigger asChild>
                    <a
                      href={`tel:${location.contactPhone}`}
                      className="text-sm text-primary hover:underline"
                    >
                      {location.contactPhone}
                    </a>
                  </TooltipTrigger>
                  <TooltipContent
                    side="bottom"
                    className="bg-foreground text-background border-border"
                  >
                    <p>Call {location.contactPhone}</p>
                  </TooltipContent>
                </Tooltip>
              </div>
            </div>
          )}

          {sharedContacts && sharedContacts.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-semibold text-sm text-muted-foreground">Contacts</h3>
              {sharedContacts.map((contact, index) => (
                <div key={`${contact.name}-${index}`} className="space-y-1">
                  <p className="font-medium">{contact.name}</p>
                  {[contact.role, contact.email, contact.phone, contact.notes]
                    .filter(Boolean)
                    .map((value, valueIndex) => (
                      <p key={valueIndex} className="whitespace-pre-wrap">{value}</p>
                    ))}
                </div>
              ))}
            </div>
          )}

          {/* Permit Required */}
          {location.permitRequired !== undefined && (
            <div className="space-y-2">
              <h3 className="font-semibold text-sm text-muted-foreground">
                Permit Required
              </h3>
              <div className="flex items-center gap-2">
                <Key className="w-4 h-4 text-muted-foreground" />
                <span className="text-sm">
                  {location.permitRequired ? "Yes" : "No"}
                </span>
              </div>
            </div>
          )}

          {/* Permit Cost */}
          {location.permitCost !== undefined &&
            location.permitCost !== null &&
            location.permitCost > 0 && (
              <div className="space-y-2">
                <h3 className="font-semibold text-sm text-muted-foreground">
                  Permit Cost
                </h3>
                <div className="flex items-center gap-2">
                  <DollarSign className="w-4 h-4 text-muted-foreground" />
                  <span className="text-sm">${location.permitCost}</span>
                </div>
              </div>
            )}

          {/* Restrictions */}
          {location.restrictions && (
            <div className="space-y-2">
              <h3 className="font-semibold text-sm text-muted-foreground">
                Restrictions
              </h3>
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-warning mt-0.5" />
                <p className="text-sm">{location.restrictions}</p>
              </div>
            </div>
          )}

          {/* Best Time of Day */}
          {location.bestTimeOfDay && (
            <div className="space-y-2">
              <h3 className="font-semibold text-sm text-muted-foreground">
                Best Time of Day
              </h3>
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-muted-foreground" />
                <span className="text-sm">{location.bestTimeOfDay}</span>
              </div>
            </div>
          )}

          {/* Created */}
          {location.createdAt && (
            <div className="space-y-2">
              <h3 className="font-semibold text-sm text-muted-foreground">
                Created
              </h3>
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-muted-foreground" />
                <span className="text-sm">
                  {formatDate(location.createdAt)}
                </span>
              </div>
            </div>
          )}

          {/* Last Modified */}
          {location.lastModifiedAt && (
            <div className="space-y-2">
              <h3 className="font-semibold text-sm text-muted-foreground">
                Last Modified
              </h3>
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-muted-foreground" />
                <span className="text-sm">
                  {formatDate(location.lastModifiedAt)}
                </span>
              </div>
            </div>
          )}

          {/* Saved to Collection */}
          {location.userSave?.savedAt && (
            <div className="space-y-2">
              <h3 className="font-semibold text-sm text-muted-foreground">
                Saved
              </h3>
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-muted-foreground" />
                <span className="text-sm">
                  {formatDate(location.userSave.savedAt)}
                </span>
              </div>
            </div>
          )}

          {/* IDs */}
          <div className="col-span-2 pt-4 border-t space-y-2">
            <h3 className="font-semibold text-sm text-muted-foreground">IDs</h3>
            <div className="space-y-1 text-xs font-mono bg-muted p-3 rounded-lg">
              <p>
                <span className="text-muted-foreground">Location ID:</span>{" "}
                {location.id}
              </p>
              <p>
                <span className="text-muted-foreground">Place ID:</span>{" "}
                {location.placeId}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent className="border-destructive">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="w-5 h-5" />
              Delete Location
            </AlertDialogTitle>
            <AlertDialogDescription className="text-foreground">
              <span className="font-semibold">
                &ldquo;{location.name}&rdquo;
              </span>{" "}
              with all photos and data will be permanently removed. This cannot
              be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => {
                onDelete?.(location.userSave?.id || location.id);
              }}
            >
              Delete Permanently
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
