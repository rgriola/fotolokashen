"use client";

import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
  isLocationVisibility,
  type LocationVisibility,
} from "@/lib/location-visibility";

interface ShareLocationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  location: Location | null;
}

type ShareMethodType = "link" | "users";

export function ShareLocationDialog({
  open,
  onOpenChange,
  location,
}: ShareLocationDialogProps) {
  const { user } = useAuth();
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
  const [savedSnapshot, setSavedSnapshot] = useState({
    visibility: currentVisibility,
    version: location?.userSave?.visibilityVersion,
    confirmed: isSavedVisibilityValid,
  });
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);

  // Track if visibility has changed from the saved value
  const hasChanged = visibility !== savedSnapshot.visibility;

  // Update visibility when location changes (after reload)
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

  if (!location) return null;

  // Link access follows the saved visibility, not the unsaved selection.
  const shareWarning = getShareVisibilityWarning(
    needsRefresh || !savedSnapshot.confirmed
      ? undefined
      : savedSnapshot.visibility,
  );

  // Generate shareable link
  const getShareLink = () => {
    if (typeof window === "undefined" || !user?.username) return "";
    const baseUrl = window.location.origin;
    return `${baseUrl}/${user.username}/locations/${location.id}`;
  };

  const handleCopyLink = async () => {
    const link = getShareLink();
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      toast.success(TOAST.SHARING.LINK_COPIED);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(TOAST.SHARING.COPY_FAILED);
    }
  };

  const handleUpdateVisibility = async () => {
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
          }),
        },
      );

      if (response.ok) {
        toast.success(
          TOAST.SHARING.VISIBILITY_UPDATED(
            visibility === "following" ? "People I Follow" : visibility,
          ),
        );
        // Reload the page to reflect changes
        window.location.reload();
        onOpenChange(false);
      } else {
        const errorData = await response.json();
        throw new Error(errorData.error || "Failed to update visibility");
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
      description: "Everyone Can See This",
    },
    {
      value: "following",
      icon: Users,
      label: "People I Follow",
      description: "People you follow can see this when signed in",
    },
    {
      value: "private",
      icon: Lock,
      label: "Private",
      description: "Only You Can See This",
    },
  ] as const;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-125">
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

          <TabsContent value="link" className="space-y-4 mt-4">
            <div className="space-y-3">
              <Label>Visibility</Label>
              <p className="text-sm text-muted-foreground">
                Who can see this location
              </p>
              <div className="flex gap-2">
                {visibilityOptions.map((option) => {
                  const Icon = option.icon;
                  const isSelected = visibility === option.value;
                  return (
                    <button
                      key={option.value}
                      onClick={() => setVisibility(option.value)}
                      aria-pressed={isSelected}
                      className={cn(
                        "flex min-w-0 flex-col items-center justify-center gap-2 p-3 rounded-lg border-2 transition-colors text-center",
                        isSelected
                          ? "border-success bg-success/10 dark:bg-success/10 flex-2"
                          : "border-border hover:border-primary/50 flex-1",
                      )}
                    >
                      <Icon
                        className={cn(
                          "w-5 h-5 shrink-0",
                          isSelected
                            ? "text-success dark:text-success"
                            : "text-muted-foreground",
                        )}
                      />
                      <div>
                        <div
                          className={cn(
                            "font-medium",
                            isSelected && "text-success dark:text-success",
                          )}
                        >
                          {option.label}
                        </div>
                        <div className="text-sm text-muted-foreground">
                          {option.description}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Share Link</Label>
              <div className="flex gap-2">
                <Input
                  value={getShareLink()}
                  readOnly
                  className="flex-1 font-mono text-xs"
                />
                <Button
                  onClick={handleCopyLink}
                  variant="outline"
                  size="icon"
                  className="shrink-0"
                >
                  {copied ? (
                    <Check className="w-4 h-4 text-success" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </Button>
              </div>
              {shareWarning ? (
                <div
                  role="note"
                  className="flex gap-2 rounded-lg border border-warning/20 bg-warning/10 p-3"
                >
                  <TriangleAlert
                    aria-hidden="true"
                    className="mt-0.5 h-4 w-4 shrink-0 text-warning"
                  />
                  <div className="text-sm">
                    <p className="font-semibold text-warning">
                      {shareWarning.title}
                    </p>
                    <p className="text-muted-foreground">
                      {shareWarning.message}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Your Visibility Settings Sets Link Access
                </p>
              )}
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

        <DialogFooter>
          {needsRefresh && (
            <p role="status" className="text-sm text-muted-foreground">
              Refresh visibility and review the current setting before retrying.
            </p>
          )}
          {shareMethod === "link" && (
            <Button
              onClick={handleUpdateVisibility}
              disabled={
                isUpdating ||
                (!hasChanged &&
                  !needsRefresh &&
                  savedSnapshot.version !== undefined)
              }
              className={cn(
                hasChanged && "bg-success hover:bg-success/90 text-white",
              )}
            >
              {needsRefresh || savedSnapshot.version === undefined
                ? "Refresh Visibility"
                : "Update Visibility"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
