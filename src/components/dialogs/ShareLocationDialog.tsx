"use client";

import { useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Copy,
  Check,
  Users,
  Link2,
  Globe,
  Lock,
  UserPlus,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import { TOAST } from "@/lib/constants/messages";
import type { Location } from "@/types/location";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth-context";
import {
  getShareVisibilityWarning,
  followingVisibilityCopy,
  isLocationVisibility,
  isLocationVisibilityPolicy,
  type LocationVisibility,
  type LocationVisibilityPolicy,
} from "@/lib/location-visibility";

interface ShareLocationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  location: Location | null;
}

type ShareMethodType = "link" | "users";

interface ShareLinkSummary {
  shareId: number;
  createdAt: string;
  expiresAt: string;
}

interface ShareLinkState {
  shares: ShareLinkSummary[];
  canCreateShare: boolean | undefined;
  visibilityPolicy: LocationVisibilityPolicy | null;
}

async function fetchShareLinkState(
  locationId: number,
  signal?: AbortSignal,
): Promise<ShareLinkState> {
  const response = await fetch(`/api/locations/${locationId}/share`, {
    cache: "no-store",
    signal,
  });
  const data = (await response.json()) as {
    shares?: ShareLinkSummary[];
    error?: string;
    visibilityPolicy?: unknown;
    canCreateShare?: unknown;
  };
  if (!response.ok || !Array.isArray(data.shares)) {
    throw new Error(data.error || "Failed to load share links.");
  }

  return {
    shares: data.shares,
    canCreateShare:
      typeof data.canCreateShare === "boolean"
        ? data.canCreateShare
        : undefined,
    visibilityPolicy: isLocationVisibilityPolicy(data.visibilityPolicy)
      ? data.visibilityPolicy
      : null,
  };
}

export function ShareLocationDialog(props: ShareLocationDialogProps) {
  const { user } = useAuth();
  if (!props.open || !props.location) return null;

  return (
    <ShareLocationDialogContent
      key={`${user?.id}:${props.location.id}:${props.location.userSave?.id}`}
      {...props}
    />
  );
}

function ShareLocationDialogContent({
  open,
  onOpenChange,
  location,
}: ShareLocationDialogProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  // Initialize visibility from the location's current visibility (from userSave)
  const savedVisibility = location?.userSave?.visibility;
  const isSavedVisibilityValid = isLocationVisibility(savedVisibility);
  const currentVisibility = isSavedVisibilityValid
    ? savedVisibility
    : "private";
  const [visibility, setVisibility] =
    useState<LocationVisibility>(currentVisibility);
  const [shareMethod, setShareMethod] = useState<ShareMethodType>("link");
  const [copied, setCopied] = useState(false);
  const [shareLinks, setShareLinks] = useState<ShareLinkSummary[]>([]);
  const [shareUrl, setShareUrl] = useState("");
  const [currentShareId, setCurrentShareId] = useState<number | null>(null);
  const [isLoadingShares, setIsLoadingShares] = useState(true);
  const [isCreatingShare, setIsCreatingShare] = useState(false);
  const [revokingShareId, setRevokingShareId] = useState<number | null>(null);
  const [shareLinksError, setShareLinksError] = useState<string | null>(null);
  const [canCreateShare, setCanCreateShare] = useState<boolean | undefined>();
  const [visibilityPolicy, setVisibilityPolicy] = useState<LocationVisibilityPolicy | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState({
    visibility: currentVisibility,
    version: location?.userSave?.visibilityVersion,
    confirmed: isSavedVisibilityValid,
  });
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const locationId = location?.id;
  const canManageShareLinks = !!user && location?.userSave?.userId === user.id;

  // Track if visibility has changed from the saved value
  const hasChanged = visibility !== savedSnapshot.visibility;

  // Keep the dialog in sync when refreshed location data arrives.
  useEffect(() => {
    setVisibility(currentVisibility);
    setSavedSnapshot({
      visibility: currentVisibility,
      version: location?.userSave?.visibilityVersion,
      confirmed: isSavedVisibilityValid,
    });
    setNeedsRefresh(false);
  }, [
    currentVisibility,
    isSavedVisibilityValid,
    location?.id,
    location?.userSave?.visibilityVersion,
  ]);

  useEffect(() => {
    if (!open || locationId === undefined || !canManageShareLinks) return;
    const requestedLocationId = locationId;
    let cancelled = false;
    const controller = new AbortController();

    async function loadShareLinks() {
      setIsLoadingShares(true);
      setShareLinksError(null);
      setCanCreateShare(undefined);
      setVisibilityPolicy(null);
      try {
        const data = await fetchShareLinkState(
          requestedLocationId,
          controller.signal,
        );
        if (!cancelled) {
          setShareLinks(data.shares);
          setCanCreateShare(data.canCreateShare);
          setVisibilityPolicy(data.visibilityPolicy);
        }
      } catch (error) {
        if (!cancelled) {
          setCanCreateShare(undefined);
          setShareLinksError(
            error instanceof Error
              ? error.message
              : "Failed to load share links.",
          );
        }
      } finally {
        if (!cancelled) setIsLoadingShares(false);
      }
    }

    void loadShareLinks();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [open, locationId, canManageShareLinks]);

  if (!location) return null;

  // Describe the saved visibility, not the unsaved selection.
  const shareWarning = getShareVisibilityWarning(
    needsRefresh || !savedSnapshot.confirmed
      ? undefined
      : savedSnapshot.visibility,
    visibilityPolicy,
  );

  const followingCopy = followingVisibilityCopy(visibilityPolicy);

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      toast.success(TOAST.SHARING.LINK_COPIED);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(TOAST.SHARING.COPY_FAILED);
    }
  };

  const handleCreateShareLink = async () => {
    if (!canManageShareLinks) return;
    setIsCreatingShare(true);
    setShareLinksError(null);
    try {
      const response = await fetch(`/api/locations/${location.id}/share`, {
        method: "POST",
      });
      const data = (await response.json()) as {
        shareId?: number;
        shareUrl?: string;
        expiresAt?: string;
        error?: string;
      };
      if (!response.ok)
        throw new Error(data.error || "Failed to create a share link.");
      if (
        typeof data.shareId !== "number" ||
        !Number.isSafeInteger(data.shareId) ||
        typeof data.shareUrl !== "string" ||
        typeof data.expiresAt !== "string"
      ) {
        throw new Error("The server returned an invalid share link.");
      }
      const parsedUrl = new URL(data.shareUrl);
      if (
        parsedUrl.origin !== window.location.origin ||
        !/^\/s\/[A-Za-z0-9_-]{22}$/.test(parsedUrl.pathname)
      ) {
        throw new Error("The server returned an invalid share link.");
      }
      const created = {
        shareId: data.shareId,
        createdAt: new Date().toISOString(),
        expiresAt: data.expiresAt,
      };
      setCurrentShareId(created.shareId);
      setShareUrl(parsedUrl.toString());
      setShareLinks((links) => [created, ...links]);
      setCopied(false);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to create a share link.";
      setShareLinksError(message);
      toast.error(message);
    } finally {
      setIsCreatingShare(false);
    }
  };

  const handleRevokeShareLink = async (shareId: number) => {
    if (!canManageShareLinks) return;
    setRevokingShareId(shareId);
    try {
      const response = await fetch(
        `/api/locations/${location.id}/share/${shareId}`,
        { method: "DELETE" },
      );
      const data = (await response.json()) as { error?: string };
      if (!response.ok)
        throw new Error(data.error || "Failed to revoke share link.");
      setShareLinks((links) =>
        links.filter((share) => share.shareId !== shareId),
      );
      if (currentShareId === shareId) {
        setCurrentShareId(null);
        setShareUrl("");
      }
      toast.success("Share link revoked.");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to revoke share link.";
      toast.error(message);
    } finally {
      setRevokingShareId(null);
    }
  };

  const handleUpdateVisibility = async () => {
    if (!visibilityPolicy || !canManageShareLinks) return;
    setIsUpdating(true);
    try {
      const userSaveId = location.userSave?.id;
      if (!userSaveId) {
        throw new Error("Cannot update visibility without a saved location.");
      }
      if (needsRefresh || savedSnapshot.version === undefined) {
        const refreshed = await fetch(`/api/locations/${userSaveId}`, {
          cache: "no-store",
        });
        const data = await refreshed.json();
        if (!refreshed.ok)
          throw new Error(data.error || "Failed to refresh visibility.");
        const save = data.userSave;
        if (
          !isLocationVisibility(save?.visibility) ||
          !Number.isSafeInteger(save?.visibilityVersion) ||
          save.visibilityVersion < 0
        ) {
          throw new Error("Could not load the current visibility version.");
        }
        setSavedSnapshot({
          visibility: save.visibility,
          version: save.visibilityVersion,
          confirmed: true,
        });
        setVisibility(save.visibility);
        setNeedsRefresh(false);
        toast.info(
          "Visibility refreshed. Review it and select your change again.",
        );
        return;
      }

      const response = await fetch(
        `/api/v1/locations/${userSaveId}/visibility`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            visibility,
            expectedVisibilityVersion: savedSnapshot.version,
            expectedVisibilityPolicy: visibilityPolicy,
          }),
        },
      );

      const data = (await response.json()) as {
        visibility?: unknown;
        visibilityVersion?: unknown;
        error?: string;
        code?: string;
      };
      if (!response.ok) {
        if (data.code === "VISIBILITY_POLICY_CHANGED") {
          setVisibilityPolicy(null);
        }
        throw new Error(data.error || "Failed to update visibility");
      }
      if (
        !isLocationVisibility(data.visibility) ||
        typeof data.visibilityVersion !== "number" ||
        !Number.isSafeInteger(data.visibilityVersion) ||
        data.visibilityVersion < 0
      ) {
        throw new Error("Could not confirm the saved visibility.");
      }

      setSavedSnapshot({
        visibility: data.visibility,
        version: data.visibilityVersion,
        confirmed: true,
      });
      setVisibility(data.visibility);
      setNeedsRefresh(false);
      void queryClient.invalidateQueries({ queryKey: ["locations"] });
      toast.success(
        TOAST.SHARING.VISIBILITY_UPDATED(
          data.visibility === "following" ? followingCopy.label : data.visibility,
        ),
      );
      setIsLoadingShares(true);
      setShareLinksError(null);
      setCanCreateShare(undefined);
      setVisibilityPolicy(null);
      try {
        const shareState = await fetchShareLinkState(location.id);
        setShareLinks(shareState.shares);
        setCanCreateShare(shareState.canCreateShare);
        setVisibilityPolicy(shareState.visibilityPolicy);
      } catch (error) {
        setCanCreateShare(undefined);
        setShareLinksError(
          error instanceof Error
            ? error.message
            : "Failed to load share links.",
        );
      } finally {
        setIsLoadingShares(false);
      }
    } catch (error) {
      // A timeout may already have committed. Refresh only on an explicit action,
      // then require another selection; never replay a privacy change automatically.
      setNeedsRefresh(true);
      const errorMessage =
        error instanceof Error
          ? error.message
          : TOAST.SHARING.VISIBILITY_FAILED;
      toast.error(errorMessage);
      console.error("Visibility update error:", error);
    } finally {
      setIsUpdating(false);
    }
  };

  const visibilityOptions = [
    {
      value: "public",
      icon: Globe,
      label: "Public",
      description: visibilityPolicy === "people_i_follow"
        ? "Everyone Can See This"
        : "Visible to everyone, subject to the creator's visibility",
    },
    {
      value: "following",
      icon: Users,
      label: followingCopy.label,
      description: followingCopy.description,
    },
    {
      value: "private",
      icon: Lock,
      label: "Private",
      description: "Only you can see your saved copy",
    },
  ] as const;
  const selectedVisibilityDescription = visibilityOptions.find(
    (option) => option.value === visibility,
  )?.description;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] gap-2 overflow-y-auto p-4 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Share Location</DialogTitle>
          <DialogDescription>&quot;{location.name}&quot;</DialogDescription>
        </DialogHeader>

        <Tabs
          defaultValue="link"
          value={shareMethod}
          onValueChange={(v) => setShareMethod(v as ShareMethodType)}
          className="w-full"
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="link" className="flex items-center gap-2">
              <Link2 className="w-4 h-4" />
              Link
            </TabsTrigger>
            <TabsTrigger
              value="users"
              disabled
              className="flex items-center gap-2 opacity-50 cursor-not-allowed"
            >
              <UserPlus className="w-4 h-4" />
              Friends
            </TabsTrigger>
          </TabsList>

          <TabsContent value="link" className="mt-2 space-y-3">
            <div className="space-y-2">
              <Label>Visibility</Label>
              {canManageShareLinks && visibilityPolicy === null && (
                <p role={isLoadingShares ? "status" : "alert"} className="text-sm text-muted-foreground">
                  {isLoadingShares
                    ? "Checking the visibility policy..."
                    : "Could not confirm the visibility policy. Close and reopen this dialog before changing visibility."}
                </p>
              )}
              {needsRefresh && visibilityPolicy !== null && (
                <p role="status" className="text-sm text-muted-foreground">
                  Refresh visibility and review the current setting before
                  retrying.
                </p>
              )}
              <div className="flex items-center gap-2">
                <div
                  role="group"
                  aria-label="Location access level"
                  className="flex min-w-0 flex-1 gap-1"
                >
                  {visibilityOptions.map((option) => {
                    const Icon = option.icon;
                    const isSelected = visibility === option.value;
                    return (
                      <button
                        key={option.value}
                        onClick={() => setVisibility(option.value)}
                        disabled={
                          !canManageShareLinks || visibilityPolicy === null
                        }
                        aria-pressed={isSelected}
                        title={option.label}
                        className={cn(
                          "flex min-w-0 flex-1 items-center justify-center gap-1 rounded-md border px-2 py-2 text-xs transition-colors",
                          isSelected
                            ? "border-success bg-success/10 font-medium text-success"
                            : "border-border text-muted-foreground hover:border-primary/50",
                        )}
                      >
                        <Icon
                          aria-hidden="true"
                          className="h-4 w-4 shrink-0"
                        />
                        <span className="truncate">{option.label}</span>
                      </button>
                    );
                  })}
                </div>
                <Button
                  onClick={handleUpdateVisibility}
                  disabled={
                    isUpdating ||
                    isLoadingShares ||
                    !canManageShareLinks ||
                    visibilityPolicy === null ||
                    (!hasChanged &&
                      !needsRefresh &&
                      savedSnapshot.version !== undefined)
                  }
                  size="sm"
                  className={cn(
                    "shrink-0",
                    hasChanged && "bg-success text-white hover:bg-success/90",
                  )}
                  aria-label={
                    needsRefresh || savedSnapshot.version === undefined
                      ? "Refresh visibility"
                      : "Save location visibility"
                  }
                >
                  {isUpdating
                    ? "Saving..."
                    : needsRefresh || savedSnapshot.version === undefined
                      ? "Refresh"
                      : "Save"}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {selectedVisibilityDescription}
              </p>
              {canCreateShare !== undefined &&
                hasChanged &&
                visibility === "private" && (
                  <p role="note" className="text-sm text-warning">
                    Private locations cannot be shared.
                  </p>
                )}
            </div>

            <div className="space-y-2">
              <Button
                onClick={handleCreateShareLink}
                disabled={
                  !canManageShareLinks ||
                  isCreatingShare ||
                  isUpdating ||
                  isLoadingShares ||
                  canCreateShare === false ||
                  hasChanged
                }
              >
                {isCreatingShare
                  ? "Creating Link..."
                  : shareUrl
                    ? "Create Another Link"
                    : "Create Share Link"}
              </Button>
              {shareUrl && (
                <div className="flex gap-2">
                  <Input
                    value={shareUrl}
                    readOnly
                    aria-label="New temporary share link"
                    className="flex-1 font-mono text-xs"
                  />
                  <Button
                    onClick={handleCopyLink}
                    variant="outline"
                    size="icon"
                    className="shrink-0"
                    aria-label="Copy new share link"
                  >
                    {copied ? (
                      <Check className="w-4 h-4 text-success" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </Button>
                </div>
              )}
              {hasChanged && (
                <p className="text-sm text-muted-foreground">
                  Save the visibility change before creating a link.
                </p>
              )}
              <div
                role="note"
                className="flex gap-2 rounded-lg border border-warning/20 bg-warning/10 p-2"
              >
                <TriangleAlert
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 text-warning"
                />
                <div className="text-sm">
                  <p className="font-semibold text-warning">
                    {canCreateShare === false
                      ? "Sharing unavailable"
                      : shareWarning?.title ?? "Everyone with link"}
                  </p>
                  <p className="text-muted-foreground">
                    {canCreateShare === false
                      ? "Private Accounts Locations or Locations set to Private cannot be shared; Change the visibility to enable sharing."
                      : shareWarning?.message ??
                      "Everyone with this link can view this location. The link expires in 7 days unless revoked sooner."}
                    {" "}
                    {canCreateShare === false
                      ? "Links last 7 days."
                      : "Photo URLs are signed for 1 hour."}
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <Label>Manage Active Links</Label>
              {!canManageShareLinks ? (
                <p className="text-sm text-muted-foreground">
                  Only the owner can manage share links for this location.
                </p>
              ) : (
                <>
                  {isLoadingShares && (
                    <p role="status" className="text-sm text-muted-foreground">
                      Loading links...
                    </p>
                  )}
                  {shareLinksError && (
                    <p role="alert" className="text-sm text-destructive">
                      {shareLinksError}
                    </p>
                  )}
                  {!isLoadingShares && !shareLinksError && shareLinks.length === 0 && (
                    <p className="text-sm text-muted-foreground">
                      No active share links.
                    </p>
                  )}
                  {shareLinks.map((share) => (
                <div
                  key={share.shareId}
                  className="flex items-center justify-between gap-2 rounded-lg border p-2"
                >
                  <div className="min-w-0 text-sm">
                    <p className="font-medium">
                      {share.shareId === currentShareId
                        ? "New link"
                        : "Share link"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Expires {new Date(share.expiresAt).toLocaleString()}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleRevokeShareLink(share.shareId)}
                    disabled={!canManageShareLinks || revokingShareId !== null}
                    aria-label={`Revoke share link ${share.shareId}`}
                  >
                    {revokingShareId === share.shareId
                      ? "Revoking..."
                      : "Revoke"}
                  </Button>
                </div>
                  ))}
                </>
              )}
              <p className="text-xs text-muted-foreground">
                Existing link URLs cannot be shown again. Create a new link to
                share another copy.
              </p>
            </div>
          </TabsContent>

          <TabsContent value="users" className="space-y-4 mt-4">
            <div className="text-center py-8">
              <UserPlus className="w-12 h-12 mx-auto text-muted-foreground mb-4" />
              <h3 className="font-semibold text-lg mb-2">Share with Friends</h3>
              <p className="text-sm text-muted-foreground mb-4">
                This feature will be available in Phase 2C
              </p>
              <p className="text-xs text-muted-foreground">
                Coming soon: Share with individual friends, groups, or teams
              </p>
            </div>
          </TabsContent>
        </Tabs>

      </DialogContent>
    </Dialog>
  );
}
