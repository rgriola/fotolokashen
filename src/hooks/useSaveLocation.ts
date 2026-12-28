import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { TOAST } from "@/lib/constants/messages";
import {
  photoAssociationErrorMessage,
  rateLimitRetryMessage,
} from "@/lib/photo-upload-client";
import type { UploadedPhotoData } from "@/types/photo-cache";
import type { LocationAdditionalFields, SiteAssessmentFormValues } from "@/lib/location-form-fields";

interface SaveLocationData extends Omit<LocationAdditionalFields, "permitCost"> {
  permitCost?: number | null;
  placeId: string;
  name: string;
  address?: string;
  lat: number;
  lng: number;
  type?: string;
  street?: string;
  number?: string;
  city?: string;
  state?: string;
  zipcode?: string;
  productionDate?: string;
  productionNotes?: string;
  entryPoint?: string;
  parking?: string;
  access?: string;
  isPermanent?: boolean;
  caption?: string;
  tags?: string[];
  isFavorite?: boolean;
  personalRating?: number;
  color?: string;
  photos?: UploadedPhotoData[];
  siteAssessment?: SiteAssessmentFormValues;
}

export async function saveLocationRequest(data: SaveLocationData) {
  const { lat, lng, ...fields } = data;
  const response = await fetch("/api/locations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ ...fields, latitude: lat, longitude: lng }),
  });

  if (!response.ok) {
    if (response.status === 429) {
      throw new Error(rateLimitRetryMessage(response));
    }
    const error = await response.json();
    throw Object.assign(
      new Error(
        photoAssociationErrorMessage(error.code) ||
          error.error ||
          error.message ||
          "Failed to save location",
      ),
      { code: error.code },
    );
  }
  return response.json();
}

export function useSaveLocation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: saveLocationRequest,
    onSuccess: (data) => {
      // Invalidate and refetch locations
      queryClient.invalidateQueries({ queryKey: ["locations"] });
      toast.success(TOAST.LOCATION.CREATED);
    },
    onError: (error: any) => {
      // Show different message for "already saved" vs other errors
      if (error.code === "ALREADY_SAVED") {
        toast.warning(error.message || TOAST.LOCATION.ALREADY_SAVED);
      } else {
        toast.error(error.message || TOAST.LOCATION.SAVE_FAILED);
      }
    },
  });
}
