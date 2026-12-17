"use client";

import { useState, useEffect, useRef } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Map, Camera, AlertTriangle } from "lucide-react";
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
import { ImageKitUploader } from "@/components/ui/ImageKitUploader";
import { PhotoCarouselManager } from "@/components/ui/PhotoCarouselManager";
import type { CachedPhoto, UploadedPhotoData } from "@/types/photo-cache";
import { UnsavedChangesBanner } from "@/components/locations/UnsavedChangesBanner";
import { DEFAULT_INDOOR_OUTDOOR } from "@/lib/form-constants";
import { Location, UserSave } from "@/types/location";
import Image from "next/image";
import { toast } from "sonner";
import { TOAST } from "@/lib/constants/messages";
import { PHOTO_LIMITS } from "@/lib/constants/upload";
import { deletePhotoRecord } from "@/lib/photo-delete-client";
import {
  editLocationFormDefaults,
  editLocationFormSchemaFor,
  siteAssessmentChanges,
  type EditLocationFormValues,
} from "@/lib/location-form-fields";
import { LocationFormFields } from "@/components/locations/LocationFormFields";
import { useSiteAssessmentAvailability } from "@/hooks/useSiteAssessmentAvailability";

interface EditLocationFormProps {
  locationId: number;
  location: Location;
  userSave: UserSave;
  onSubmit: (data: any) => Promise<void>;
  isPending?: boolean;
  showPhotoUpload?: boolean;
  onPhotoUploadToggle?: () => void;
}

export function EditLocationForm({
  locationId,
  location,
  userSave,
  onSubmit,
  isPending = false,
  showPhotoUpload = false,
  onPhotoUploadToggle,
}: EditLocationFormProps) {
  const [tags, setTags] = useState<string[]>(userSave.tags || []);
  const assessment = useSiteAssessmentAvailability();
  const assessmentEnabled = assessment.data === true && location.siteAssessment !== undefined;
  const [photos, setPhotos] = useState<any[]>([]);
  const [photosToDelete, setPhotosToDelete] = useState<number[]>([]);
  const [hasChanges, setHasChanges] = useState(false);
  const [changes, setChanges] = useState<string[]>([]);

  // Deferred photo upload state (new photos staged but not yet uploaded)
  const [cachedPhotos, setCachedPhotos] = useState<CachedPhoto[]>([]);
  const [isUploadingPhotos, setIsUploadingPhotos] = useState(false);
  const uploadPhotosRef = useRef<(() => Promise<UploadedPhotoData[]>) | null>(
    null,
  );
  const cacheControlsRef = useRef<{
    removePhoto: (id: string) => void;
    updateCaption: (id: string, caption: string) => void;
    setPrimary: (id: string | null) => void;
    clearCache: () => void;
  } | null>(null);

  // Photo delete confirmation dialog state
  const [showPhotoDeleteDialog, setShowPhotoDeleteDialog] = useState(false);
  const pendingSubmitRef = useRef<{
    data: EditLocationFormValues;
    uploadedPhotos: UploadedPhotoData[];
  } | null>(null);
  const finalizeInProgressRef = useRef(false);

  const form = useForm<EditLocationFormValues>({
    resolver: zodResolver(editLocationFormSchemaFor(location)),
    defaultValues: editLocationFormDefaults(locationId, location, userSave),
  });
  const busy = isPending || isUploadingPhotos || form.formState.isSubmitting;

  // Watch form values using useWatch to avoid infinite loops
  const watchedName = useWatch({ control: form.control, name: "name" });
  const watchedType = useWatch({ control: form.control, name: "type" });
  const watchedProductionDate = useWatch({
    control: form.control,
    name: "productionDate",
  });
  const watchedProductionNotes = useWatch({
    control: form.control,
    name: "productionNotes",
  });
  const watchedIndoorOutdoor = useWatch({
    control: form.control,
    name: "indoorOutdoor",
  });
  const watchedParking = useWatch({ control: form.control, name: "parking" });
  const watchedEntryPoint = useWatch({
    control: form.control,
    name: "entryPoint",
  });
  const watchedAccess = useWatch({ control: form.control, name: "access" });
  const watchedAdditionalFields = useWatch({
    control: form.control,
    name: [
      "operatingHours",
      "contactPerson",
      "contactPhone",
      "permitRequired",
      "permitCost",
      "restrictions",
    ],
  });
  const watchedAssessment = useWatch({ control: form.control, name: "siteAssessment" });

  // Subscribe to formState to ensure reactivity
  const { isDirty, dirtyFields } = form.formState;

  // Reset form and state when location changes
  useEffect(() => {
    // Recalculate photos from current location data
    const newPhotos = (location.photos || []).map((photo: any) => ({
      id: photo.id,
      imagekitFileId: photo.imagekitFileId,
      imagekitFilePath: photo.imagekitFilePath,
      originalFilename: photo.originalFilename,
      fileSize: photo.fileSize || 0,
      mimeType: photo.mimeType || "image/jpeg",
      width: photo.width,
      height: photo.height,
      url: photo.url ?? photo.sizes?.full ?? "/blank-photo.png",
      sizes: photo.sizes,
      isPrimary: photo.isPrimary,
      caption: photo.caption,
    }));

    setPhotos(newPhotos);
    setTags(userSave.tags || []);

    form.reset(editLocationFormDefaults(locationId, location, userSave));
  }, [locationId, location, userSave, form]);

  // Track changes for unsaved changes banner
  useEffect(() => {
    console.log("[Change Tracking]", {
      isDirty,
      dirtyFieldsKeys: Object.keys(dirtyFields),
      watchedName,
      watchedType,
      hasChanges,
    });

    const changedFields: string[] = [];

    // Check form field changes
    if (dirtyFields.name) {
      changedFields.push(`Name: ${watchedName || "(empty)"}`);
    }
    if (dirtyFields.type) {
      changedFields.push(`Type: ${watchedType}`);
    }
    if (dirtyFields.productionDate) {
      changedFields.push("Production date updated");
    }
    if (dirtyFields.productionNotes) {
      changedFields.push("Production notes updated");
    }
    if (dirtyFields.parking) {
      changedFields.push("Parking info updated");
    }
    if (dirtyFields.entryPoint) {
      changedFields.push("Entry point updated");
    }
    if (dirtyFields.access) {
      changedFields.push("Access info updated");
    }
    if (dirtyFields.indoorOutdoor) {
      changedFields.push(`Setting: ${watchedIndoorOutdoor}`);
    }
    if (dirtyFields.operatingHours)
      changedFields.push("Operating hours updated");
    if (dirtyFields.contactPerson) changedFields.push("Contact person updated");
    if (dirtyFields.contactPhone) changedFields.push("Contact phone updated");
    if (dirtyFields.permitRequired)
      changedFields.push("Permit requirement updated");
    if (dirtyFields.permitCost) changedFields.push("Permit cost updated");
    if (dirtyFields.restrictions) changedFields.push("Restrictions updated");
    for (const [field, changed] of Object.entries(dirtyFields.siteAssessment ?? {})) {
      if (changed) changedFields.push(`${field[0].toUpperCase()}${field.slice(1)} updated`);
    }

    // Check if tags changed (compare arrays) - independent of form dirty state
    const currentTags = JSON.stringify([...tags].sort());
    const originalTags = JSON.stringify([...(userSave.tags || [])].sort());
    if (currentTags !== originalTags) {
      changedFields.push("Tags updated");
    }

    // Check if photos changed - independent of form dirty state
    if (photosToDelete.length > 0) {
      changedFields.push(`${photosToDelete.length} photo(s) pending deletion`);
    }

    // Check if photo captions or primary status changed
    const originalPhotos = (location.photos || []).map((photo: any) => ({
      id: photo.id,
      caption: photo.caption,
      isPrimary: photo.isPrimary,
    }));
    const currentPhotos = photos.map((photo) => ({
      id: photo.id,
      caption: photo.caption,
      isPrimary: photo.isPrimary,
    }));

    const photosChanged =
      JSON.stringify(originalPhotos) !== JSON.stringify(currentPhotos);
    if (photosChanged) {
      changedFields.push("Photo details updated");
    }

    // Check for new cached photos (not yet uploaded)
    if (cachedPhotos.length > 0) {
      changedFields.push(`${cachedPhotos.length} new photo(s) ready to upload`);
    }

    setChanges(changedFields);
    setHasChanges(changedFields.length > 0);
  }, [
    isDirty,
    dirtyFields,
    watchedName,
    watchedType,
    watchedProductionDate,
    watchedProductionNotes,
    watchedParking,
    watchedEntryPoint,
    watchedAccess,
    watchedIndoorOutdoor,
    JSON.stringify(watchedAdditionalFields),
    JSON.stringify(watchedAssessment),
    JSON.stringify(tags),
    JSON.stringify(userSave.tags || []),
    photosToDelete.length,
    cachedPhotos.length,
    JSON.stringify(
      photos.map((p) => ({
        id: p.id,
        caption: p.caption,
        isPrimary: p.isPrimary,
      })),
    ),
  ]);

  const handleDiscard = () => {
    // Reset form to original values
    form.reset(editLocationFormDefaults(locationId, location, userSave));

    // Reset tags
    setTags(userSave.tags || []);

    // Reset photos to delete
    setPhotosToDelete([]);

    // Clear cached photos (new uploads)
    cacheControlsRef.current?.clearCache();

    // Reset photos to original
    const originalPhotos = (location.photos || []).map((photo: any) => ({
      id: photo.id,
      imagekitFileId: photo.imagekitFileId,
      imagekitFilePath: photo.imagekitFilePath,
      originalFilename: photo.originalFilename,
      fileSize: photo.fileSize || 0,
      mimeType: photo.mimeType || "image/jpeg",
      width: photo.width,
      height: photo.height,
      url: photo.url ?? photo.sizes?.full ?? "/blank-photo.png",
      sizes: photo.sizes,
      isPrimary: photo.isPrimary,
      caption: photo.caption,
    }));
    setPhotos(originalPhotos);
  };

  const handleSubmit = async (data: EditLocationFormValues) => {
    if (dirtyFields.siteAssessment && !assessmentEnabled) {
      toast.error("Site assessment is unavailable. Reload before saving these changes.");
      return;
    }
    if (
      cachedPhotos.length > 0 &&
      photos.length - photosToDelete.length + cachedPhotos.length >
        PHOTO_LIMITS.MAX_PHOTOS_PER_LOCATION
    ) {
      toast.error(TOAST.PHOTO.MAX_PHOTOS(PHOTO_LIMITS.MAX_PHOTOS_PER_LOCATION));
      return;
    }

    let uploadedPhotos: UploadedPhotoData[] = [];

    // If there are cached photos (new uploads), upload them first
    if (cachedPhotos.length > 0 && uploadPhotosRef.current) {
      console.log(
        "[EditLocationForm] Starting photo upload for",
        cachedPhotos.length,
        "photos",
      );
      try {
        setIsUploadingPhotos(true);
        toast.info(TOAST.PHOTO.UPLOADING(cachedPhotos.length), {
          id: "location-photo-upload",
        });

        // Upload all cached photos to ImageKit using the function from ImageKitUploader
        uploadedPhotos = await uploadPhotosRef.current();

        console.log(
          "[EditLocationForm] Photos uploaded successfully:",
          uploadedPhotos.length,
        );
        toast.success(TOAST.PHOTO.UPLOAD_SUCCESS(uploadedPhotos.length), {
          id: "location-photo-upload",
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : TOAST.PHOTO.UPLOAD_FAILED;
        toast.error(message, { id: "location-photo-upload" });
        setIsUploadingPhotos(false);
        return; // Don't proceed with location save if photo upload fails
      } finally {
        setIsUploadingPhotos(false);
      }
    }

    // Show warning if photos are marked for deletion
    if (photosToDelete.length > 0) {
      // Save state and show confirmation dialog
      pendingSubmitRef.current = { data, uploadedPhotos };
      setShowPhotoDeleteDialog(true);
      return;
    }

    // No photos to delete — proceed directly
    await finalizeSubmit(data, uploadedPhotos);
  };

  const finalizeSubmit = async (
    data: EditLocationFormValues,
    uploadedPhotos: UploadedPhotoData[],
  ) => {
    if (finalizeInProgressRef.current) return;
    finalizeInProgressRef.current = true;
    try {
      // Delete marked photos from the server
      if (photosToDelete.length > 0) {
        for (const photoId of photosToDelete) {
          try {
            await deletePhotoRecord(photoId);
            setPhotos((previous) =>
              previous.filter((photo) => photo.id !== photoId),
            );
            setPhotosToDelete((previous) =>
              previous.filter((id) => id !== photoId),
            );
          } catch (error) {
            console.error("Error deleting photo:", error);
            toast.error(
              error instanceof Error
                ? error.message
                : TOAST.PHOTO.DELETE_FAILED,
            );
            return;
          }
        }
      }

      const finalIndoorOutdoor = data.indoorOutdoor || DEFAULT_INDOOR_OUTDOOR;

      // Combine existing photos with newly uploaded photos
      const hasExistingPrimary = photos.some(
        (photo) => photo.isPrimary && !photosToDelete.includes(photo.id),
      );
      const allPhotos = [
        ...photos,
        ...uploadedPhotos.map((photo) => ({
          ...photo,
          isPrimary: hasExistingPrimary ? false : photo.isPrimary,
        })),
      ];

      // Filter out deleted photos from the combined array
      const remainingPhotos = allPhotos.filter(
        (photo) => !photo.id || !photosToDelete.includes(photo.id),
      );

      const submitData = {
        id: data.id,
        name: data.name,
        type: data.type,
        indoorOutdoor: finalIndoorOutdoor,
        productionDate: data.productionDate || null,
        productionNotes: data.productionNotes,
        ...(dirtyFields.operatingHours && { operatingHours: data.operatingHours }),
        contactPerson: data.contactPerson,
        contactPhone: data.contactPhone,
        permitRequired: data.permitRequired,
        permitCost: data.permitCost,
        restrictions: data.restrictions,
        ...(dirtyFields.entryPoint && { entryPoint: data.entryPoint }),
        ...(dirtyFields.parking && { parking: data.parking }),
        ...(dirtyFields.access && { access: data.access }),
        tags,
        isFavorite: data.isFavorite,
        ...(assessmentEnabled && dirtyFields.siteAssessment
          ? { siteAssessment: siteAssessmentChanges(data.siteAssessment, dirtyFields.siteAssessment) }
          : {}),
        photos: remainingPhotos.length > 0 ? remainingPhotos : undefined,
      };

      try {
        await onSubmit(submitData);

        // Clear photo cache on successful save
        cacheControlsRef.current?.clearCache();
      } catch (error) {
        // Error handling is done by parent, but we keep photos cached
        console.error("Edit location error:", error);
      }
    } finally {
      finalizeInProgressRef.current = false;
    }
  };

  const handleRemovePhoto = (index: number) => {
    // Determine if this photo is from existing photos or cached photos
    const allPhotos = [...photos, ...cachedPhotos];
    const photoToRemove = allPhotos[index];

    if (index < photos.length) {
      // This is an existing photo (from database)
      if (photoToRemove.id) {
        // Toggle its deletion status
        setPhotosToDelete((prev) => {
          if (prev.includes(photoToRemove.id)) {
            // Already marked - unmark it
            return prev.filter((id) => id !== photoToRemove.id);
          } else {
            // Not marked - mark it for deletion
            return [...prev, photoToRemove.id];
          }
        });
      }
    } else {
      // This is a cached photo (not yet uploaded) - remove it from cache
      const cachedIndex = index - photos.length;
      const cachedPhoto = cachedPhotos[cachedIndex];
      if (cachedPhoto) {
        cacheControlsRef.current?.removePhoto(cachedPhoto.id);
      }
    }
  };

  const handlePhotoCaptionChange = (index: number, caption: string) => {
    if (index < photos.length) {
      setPhotos((previous) =>
        previous.map((photo, i) =>
          i === index ? { ...photo, caption } : photo,
        ),
      );
    } else {
      const cached = cachedPhotos[index - photos.length];
      if (cached) cacheControlsRef.current?.updateCaption(cached.id, caption);
    }
  };

  const handleSetPrimaryPhoto = (index: number) => {
    setPhotos((previous) =>
      previous.map((photo, i) => ({ ...photo, isPrimary: i === index })),
    );
    const cached = cachedPhotos[index - photos.length];
    cacheControlsRef.current?.setPrimary(cached?.id ?? null);
  };

  return (
    <FormProvider {...form}>
      <form
        id="edit-location-form"
        onSubmit={form.handleSubmit(handleSubmit, (errors) => {
          // Auto-focus the first error field (Location Name or Type)
          if (errors.name) {
            form.setFocus("name");
          } else if (errors.type) {
            form.setFocus("type");
          }
        })}
        className="space-y-4"
      >
        <fieldset
          disabled={busy || showPhotoDeleteDialog}
          className="min-w-0 space-y-4"
        >
          {/* Photo Section */}
          <div className="space-y-4 pb-2">
            {/* Photo Upload Toggle Button */}
            {onPhotoUploadToggle && (
              <Button
                type="button"
                size="sm"
                onClick={onPhotoUploadToggle}
                className="bg-success hover:bg-success/90 text-white flex items-center gap-2"
              >
                <Camera className="w-3.5 h-3.5" />
                {showPhotoUpload ? "Photo Upload" : "Add Photos"}
              </Button>
            )}

            {/* Photo Upload Section - Reveals beneath button when toggled */}
            <div className={showPhotoUpload ? "space-y-2" : "hidden"}>
              {cachedPhotos.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {cachedPhotos.length} photo(s) ready • Will upload when you
                  save
                </p>
              )}
              <ImageKitUploader
                uploadMode="deferred"
                disabled={busy || showPhotoDeleteDialog}
                onCachedPhotosChange={setCachedPhotos}
                onUploadReady={(uploadFn) => {
                  uploadPhotosRef.current = uploadFn;
                }}
                onCacheControlsReady={(controls) => {
                  cacheControlsRef.current = controls;
                }}
                existingPhotoCount={photos.length - photosToDelete.length}
                showPhotoGrid={false}
              />
            </div>

            {/* Photo Carousel (if photos exist) */}
            {photos.length > 0 || cachedPhotos.length > 0 ? (
              <PhotoCarouselManager
                photos={[
                  ...photos,
                  ...cachedPhotos.map((cached) => ({
                    ...cached,
                    id: undefined,
                    imagekitFileId: cached.imagekitFileId ?? "",
                    imagekitFilePath: cached.imagekitFilePath ?? "",
                    isPrimary:
                      cached.isPrimary &&
                      !photos.some(
                        (photo) =>
                          photo.isPrimary && !photosToDelete.includes(photo.id),
                      ),
                    url: cached.url || cached.preview, // Use preview URL for cached photos
                  })),
                ]}
                onCaptionChange={handlePhotoCaptionChange}
                onSetPrimary={handleSetPrimaryPhoto}
                onRemovePhoto={handleRemovePhoto}
                photosToDelete={photosToDelete}
                locationName={location.name}
              />
            ) : (
              /* Static Map Preview when no photos */
              <StaticMapPreview location={location} />
            )}
          </div>

          <LocationFormFields
            tags={tags}
            onTagsChange={setTags}
            coordinates={{ lat: location.lat, lng: location.lng }}
            assessmentEnabled={assessmentEnabled}
            assessmentError={assessment.isError || (assessment.data === true && location.siteAssessment === undefined)}
          />

          {/* Unsaved Changes Banner */}
          <UnsavedChangesBanner
            changes={hasChanges ? changes : []}
            onDiscard={handleDiscard}
          />
        </fieldset>

        {/* Photo Delete Confirmation Dialog */}
        <AlertDialog
          open={showPhotoDeleteDialog}
          onOpenChange={setShowPhotoDeleteDialog}
        >
          <AlertDialogContent className="border-destructive">
            <AlertDialogHeader>
              <AlertDialogTitle className="flex items-center gap-2 text-destructive">
                <AlertTriangle className="w-5 h-5" />
                Delete Photos
              </AlertDialogTitle>
              <AlertDialogDescription className="text-foreground">
                <span className="font-semibold">
                  {photosToDelete.length}{" "}
                  {photosToDelete.length === 1 ? "photo" : "photos"}
                </span>{" "}
                will be permanently deleted from{" "}
                <span className="font-semibold">
                  &ldquo;{location.name}&rdquo;
                </span>
                . This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel
                onClick={() => {
                  pendingSubmitRef.current = null;
                }}
              >
                Cancel
              </AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-white hover:bg-destructive/90"
                onClick={async () => {
                  const pending = pendingSubmitRef.current;
                  pendingSubmitRef.current = null;
                  if (pending) {
                    await finalizeSubmit(pending.data, pending.uploadedPhotos);
                  }
                }}
              >
                Delete Permanently
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </form>
    </FormProvider>
  );
}

// Static Map Preview Component
function StaticMapPreview({ location }: { location: Location }) {
  const [mapError, setMapError] = useState(false);
  const GOOGLE_MAPS_API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "";

  const mapImageUrl = `https://maps.googleapis.com/maps/api/staticmap?center=${location.lat},${location.lng}&zoom=15&size=600x300&markers=color:red%7C${location.lat},${location.lng}&key=${GOOGLE_MAPS_API_KEY}`;

  return (
    <div className="relative w-full h-48 rounded-lg overflow-hidden bg-muted">
      {!mapError && GOOGLE_MAPS_API_KEY ? (
        <Image
          src={mapImageUrl}
          alt={`Map of ${location.name}`}
          fill
          className="object-contain"
          onError={() => setMapError(true)}
          unoptimized
        />
      ) : (
        /* Placeholder when map fails to load */
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-linear-to-br from-primary/20 to-primary/10 dark:from-primary/10 dark:to-primary/10 border-2 border-dashed border-primary/30 dark:border-primary">
          <Map className="w-12 h-12 text-primary dark:text-primary" />
          <div className="text-center px-4">
            <p className="text-sm font-medium text-primary dark:text-primary">
              {location.name}
            </p>
            <p className="text-xs text-primary dark:text-primary mt-1">
              {location.lat.toFixed(4)}, {location.lng.toFixed(4)}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
