"use client";

import { useState, useEffect, useRef } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Camera } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ImageKitUploader } from "@/components/ui/ImageKitUploader";
import { LocationFormFields } from "./LocationFormFields";
import { TOAST } from "@/lib/constants/messages";
import { DEFAULT_INDOOR_OUTDOOR } from "@/lib/form-constants";
import { useSiteAssessmentAvailability } from "@/hooks/useSiteAssessmentAvailability";
import {
  createLocationFormDefaults,
  createLocationFormSchema,
  parsePermitCost,
  type CreateLocationFormValues,
} from "@/lib/location-form-fields";
import type { CachedPhoto, UploadedPhotoData } from "@/types/photo-cache";

type SaveLocationData = Omit<CreateLocationFormValues, "siteAssessment" | "permitCost"> & {
  permitCost: number;
  siteAssessment?: CreateLocationFormValues["siteAssessment"];
  tags?: string[];
  photos?: UploadedPhotoData[];
};

interface SaveLocationFormProps {
  initialData?: Partial<CreateLocationFormValues>;
  onSubmit: (data: SaveLocationData) => Promise<void>;
  isPending?: boolean;
  showPhotoUpload?: boolean;
  onUploadingStateChange?: (isUploading: boolean) => void;
}

// Map entry flow: location selection happens outside the shared form.
export function SaveLocationForm({
  initialData,
  onSubmit,
  isPending = false,
  showPhotoUpload = false,
  onUploadingStateChange,
}: SaveLocationFormProps) {
  const [tags, setTags] = useState<string[]>([]);
  const assessment = useSiteAssessmentAvailability();
  const [cachedPhotos, setCachedPhotos] = useState<CachedPhoto[]>([]);
  const uploadPhotosRef = useRef<(() => Promise<UploadedPhotoData[]>) | null>(
    null,
  );
  const clearCacheRef = useRef<(() => void) | null>(null);
  const form = useForm<CreateLocationFormValues>({
    resolver: zodResolver(createLocationFormSchema),
    defaultValues: createLocationFormDefaults(initialData),
  });
  const [name, type, lat, lng] = useWatch({
    control: form.control,
    name: ["name", "type", "lat", "lng"],
  });
  const busy = isPending || form.formState.isSubmitting;

  useEffect(() => {
    if (initialData) form.reset(createLocationFormDefaults(initialData));
  }, [initialData, form]);

  useEffect(() => {
    const timer = setTimeout(() => form.setFocus("name"), 100);
    return () => clearTimeout(timer);
  }, [form]);

  const handleSubmit = async (data: CreateLocationFormValues) => {
    if (!assessment.data && Object.values(data.siteAssessment).some(Boolean)) {
      toast.error("Site assessment is unavailable. Reload before saving these changes.");
      return;
    }
    let uploadedPhotos: UploadedPhotoData[] | undefined;
    if (showPhotoUpload && cachedPhotos.length > 0) {
      try {
        onUploadingStateChange?.(true);
        toast.info(TOAST.PHOTO.UPLOADING(cachedPhotos.length), {
          id: "location-photo-upload",
        });
        if (!uploadPhotosRef.current)
          throw new Error(TOAST.PHOTO.UPLOAD_FAILED);
        uploadedPhotos = await uploadPhotosRef.current();
        toast.success(TOAST.PHOTO.UPLOAD_SUCCESS(uploadedPhotos.length), {
          id: "location-photo-upload",
        });
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : TOAST.PHOTO.UPLOAD_FAILED,
          {
            id: "location-photo-upload",
          },
        );
        return;
      } finally {
        onUploadingStateChange?.(false);
      }
    }

    try {
      await onSubmit({
        ...data,
        permitRequired: undefined,
        permitCost: parsePermitCost(data.permitCost),
        details: undefined,
        bestTimeOfDay: undefined,
        personalRating: undefined,
        color: undefined,
        siteAssessment: assessment.data ? data.siteAssessment : undefined,
        indoorOutdoor: data.indoorOutdoor || DEFAULT_INDOOR_OUTDOOR,
        tags: tags.length > 0 ? tags : undefined,
        photos: uploadedPhotos?.length ? uploadedPhotos : undefined,
      });
      clearCacheRef.current?.();
    } catch (error) {
      // The save mutation reports the error; keep cached uploads available for retry.
      console.error("Save location error:", error);
    }
  };

  return (
    <FormProvider {...form}>
      <form
        id="save-location-form"
        onSubmit={form.handleSubmit(handleSubmit)}
        className="space-y-6"
      >
        <fieldset disabled={busy} className="min-w-0 space-y-6">
          {showPhotoUpload && (
            <div className="space-y-4 border-b pb-4">
              <div className="flex items-center gap-2">
                <Camera className="h-4 w-4 text-success" />
                <h3 className="text-sm font-semibold">Add Photos Here</h3>
                {cachedPhotos.length > 0 && (
                  <p className="ml-auto text-xs text-muted-foreground">
                    {cachedPhotos.length} photo(s) ready • Will upload when you
                    save
                  </p>
                )}
              </div>
              <ImageKitUploader
                uploadMode="deferred"
                disabled={busy}
                onCachedPhotosChange={setCachedPhotos}
                onUploadReady={(uploadFn) => {
                  uploadPhotosRef.current = uploadFn;
                }}
                onCacheControlsReady={(controls) => {
                  clearCacheRef.current = controls.clearCache;
                }}
              />
            </div>
          )}
          <LocationFormFields
            tags={tags}
            onTagsChange={setTags}
            coordinates={{ lat, lng }}
            assessmentEnabled={assessment.data === true}
            assessmentError={assessment.isError}
          />
          {Boolean(name?.trim() && type) && (
            <div className="border-t pt-4">
              <Button
                type="submit"
                className="bg-success text-white hover:bg-success/90"
                disabled={busy}
              >
                {busy ? "Saving Location..." : "Save Location"}
              </Button>
            </div>
          )}
        </fieldset>
      </form>
    </FormProvider>
  );
}
