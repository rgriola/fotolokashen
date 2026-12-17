"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Camera, MapPin, Tag, Loader2, CheckCircle } from "lucide-react";
import { toast } from "sonner";
import { GoogleMap, Marker, useJsApiLoader } from "@react-google-maps/api";
import { PlacesAutocomplete } from "@/components/maps/PlacesAutocomplete";
import type { LocationData } from "@/lib/maps-utils";

// IMPORTANT: Keep libraries array outside component to prevent Google Maps reload warning
const GOOGLE_MAPS_LIBRARIES: ("places" | "maps")[] = ["places", "maps"];

// Utils and types
import { reverseGeocodeGPS } from "@/lib/photo-utils";
import { useAuth } from "@/lib/auth-context";
import { ImageKitUploader } from "@/components/ui/ImageKitUploader";
import {
  firstPhotoCoordinates,
  locationPhotoPayload,
} from "@/lib/create-location-photos";
import { TOAST } from "@/lib/constants/messages";
import { saveLocationRequest } from "@/hooks/useSaveLocation";
import { useQueryClient } from "@tanstack/react-query";
import {
  createLocationFormDefaults,
  createLocationFormSchema,
  type CreateLocationFormValues,
} from "@/lib/location-form-fields";
import { LocationFormFields } from "@/components/locations/LocationFormFields";
import { useSiteAssessmentAvailability } from "@/hooks/useSiteAssessmentAvailability";
import type { CachedPhoto, UploadedPhotoData } from "@/types/photo-cache";

interface AddressData {
  address: string;
  name: string;
  street?: string;
  number?: string;
  city?: string;
  state?: string;
  zipcode?: string;
  placeId?: string;
}

interface CreateLocationWithPhotoProps {
  onSuccess?: () => void;
}

export function CreateLocationWithPhoto({
  onSuccess,
}: CreateLocationWithPhotoProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const assessment = useSiteAssessmentAvailability();

  // Photo state
  const [cachedPhotos, setCachedPhotos] = useState<CachedPhoto[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);

  // GPS/Location state
  const [photoLocation, setPhotoLocation] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [gpsSource, setGpsSource] = useState<"exif" | "manual" | null>(null);
  const [manualLocation, setManualLocation] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [userLocation, setUserLocation] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [isManualLocationMode, setIsManualLocationMode] = useState(false);
  const [addressData, setAddressData] = useState<AddressData | null>(null);

  // Form state
  const [isSaving, setIsSaving] = useState(false);
  const [tags, setTags] = useState<string[]>([]);

  // Photo cache manager for deferred upload
  const uploadPhotosRef = useRef<(() => Promise<UploadedPhotoData[]>) | null>(
    null,
  );
  const manualSelectionRef = useRef(false);
  const manualRequestRef = useRef(0);

  // Generate stable placeId
  const fallbackPlaceIdRef = useRef(`photo-${Date.now()}`);

  // Load Google Maps
  const { isLoaded: isMapsLoaded } = useJsApiLoader({
    googleMapsApiKey: process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "",
    libraries: GOOGLE_MAPS_LIBRARIES,
  });

  // Form setup
  const form = useForm<CreateLocationFormValues>({
    resolver: zodResolver(createLocationFormSchema),
    defaultValues: createLocationFormDefaults(),
  });
  const [name, type] = useWatch({
    control: form.control,
    name: ["name", "type"],
  });

  // Get user's current location for map centering
  useEffect(() => {
    if (isMapsLoaded && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setUserLocation({
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          });
        },
        (error) => {
          console.log("📍 Could not get user location for map:", error.message);
        },
        { enableHighAccuracy: false, timeout: 5000, maximumAge: 300000 },
      );
    }
  }, [isMapsLoaded]);

  // Computed: Is location ready (GPS from photo or manual selection)?
  const hasLocation = Boolean(photoLocation || manualLocation);

  // Computed: Final coordinates
  const finalLat = manualLocation?.lat ?? photoLocation?.lat ?? 0;
  const finalLng = manualLocation?.lng ?? photoLocation?.lng ?? 0;

  // Computed: Is form ready to save?
  const canSave = Boolean(
    cachedPhotos.length && !isProcessing && hasLocation && name?.trim() && type,
  );

  const firstPhoto = cachedPhotos[0];
  const firstPhotoId = firstPhoto?.id;
  const firstCoordinates = firstPhotoCoordinates(cachedPhotos);
  const firstLatitude = firstCoordinates?.lat;
  const firstLongitude = firstCoordinates?.lng;
  useEffect(() => {
    if (!firstPhotoId) {
      manualSelectionRef.current = false;
      manualRequestRef.current += 1;
      setManualLocation(null);
    }
    if (manualSelectionRef.current) return;
    let active = true;
    if (firstLatitude === undefined || firstLongitude === undefined) {
      setPhotoLocation(null);
      setGpsSource(null);
      setAddressData(null);
      setIsManualLocationMode(Boolean(firstPhotoId));
      form.setValue("placeId", fallbackPlaceIdRef.current);
      form.setValue("address", "");
      form.setValue("street", "");
      form.setValue("city", "");
      form.setValue("state", "");
      form.setValue("zipcode", "");
      return;
    }

    const lat = firstLatitude;
    const lng = firstLongitude;
    setPhotoLocation({ lat, lng });
    setGpsSource("exif");
    setIsManualLocationMode(false);
    form.setValue("lat", lat);
    form.setValue("lng", lng);
    form.setValue("placeId", fallbackPlaceIdRef.current);
    setAddressData(null);
    form.setValue("street", "");
    form.setValue("city", "");
    form.setValue("state", "");
    form.setValue("zipcode", "");
    if (!form.getValues("name")) form.setValue("name", "Photo Location");
    form.setValue(
      "address",
      `Location at ${lat.toFixed(6)}, ${lng.toFixed(6)}`,
    );
    if (!isMapsLoaded) return;
    void reverseGeocodeGPS(lat, lng)
      .then((address) => {
        if (!active || manualSelectionRef.current) return;
        setAddressData(address);
        form.setValue(
          "placeId",
          address?.placeId || fallbackPlaceIdRef.current,
        );
        if (form.getValues("name") === "Photo Location") {
          form.setValue("name", address?.name || "Photo Location");
        }
        form.setValue(
          "address",
          address?.address ||
            `Location at ${lat.toFixed(6)}, ${lng.toFixed(6)}`,
        );
        form.setValue("street", address?.street || "");
        form.setValue("city", address?.city || "");
        form.setValue("state", address?.state || "");
        form.setValue("zipcode", address?.zipcode || "");
      })
      .catch((error) => {
        console.error("Failed to reverse geocode photo location:", error);
      });
    return () => {
      active = false;
    };
  }, [firstPhotoId, firstLatitude, firstLongitude, form, isMapsLoaded]);

  /**
   * Handle manual location selection from Places Autocomplete
   */
  const handlePlaceSelected = useCallback(
    async (place: LocationData) => {
      if (isSaving) return;
      manualRequestRef.current += 1;
      const coordinates = { lat: place.latitude, lng: place.longitude };
      manualSelectionRef.current = true;
      setManualLocation(coordinates);
      setGpsSource("manual");

      // Update address data
      const newAddress: AddressData = {
        address: place.address || place.name,
        name: place.name,
        street: place.street,
        number: place.number,
        city: place.city,
        state: place.state,
        zipcode: place.zipcode,
        placeId: place.placeId,
      };
      setAddressData(newAddress);

      // Update form
      form.setValue("lat", place.latitude);
      form.setValue("lng", place.longitude);
      form.setValue("placeId", place.placeId || fallbackPlaceIdRef.current);
      form.setValue("name", place.name || "Photo Location");
      form.setValue("address", place.address || place.name);
      form.setValue("street", place.street || "");
      form.setValue("city", place.city || "");
      form.setValue("state", place.state || "");
      form.setValue("zipcode", place.zipcode || "");
    },
    [form, isSaving],
  );

  /**
   * Handle map click for manual location
   */
  const handleMapClick = useCallback(
    async (e: google.maps.MapMouseEvent) => {
      if (e.latLng && !isSaving) {
        const lat = e.latLng.lat();
        const lng = e.latLng.lng();
        const request = ++manualRequestRef.current;

        manualSelectionRef.current = true;
        setManualLocation({ lat, lng });
        setGpsSource("manual");
        form.setValue("lat", lat);
        form.setValue("lng", lng);
        form.setValue("placeId", fallbackPlaceIdRef.current);
        form.setValue(
          "address",
          `Location at ${lat.toFixed(6)}, ${lng.toFixed(6)}`,
        );
        setAddressData(null);
        form.setValue("street", "");
        form.setValue("city", "");
        form.setValue("state", "");
        form.setValue("zipcode", "");

        // Reverse geocode
        const address = await reverseGeocodeGPS(lat, lng);
        if (request !== manualRequestRef.current) return;
        setAddressData(address);

        // Update form
        form.setValue("lat", lat);
        form.setValue("lng", lng);
        form.setValue(
          "placeId",
          address?.placeId || fallbackPlaceIdRef.current,
        );
        form.setValue("name", address?.name || "Photo Location");
        form.setValue(
          "address",
          address?.address ||
            `Location at ${lat.toFixed(6)}, ${lng.toFixed(6)}`,
        );
        form.setValue("street", address?.street || "");
        form.setValue("city", address?.city || "");
        form.setValue("state", address?.state || "");
        form.setValue("zipcode", address?.zipcode || "");
      }
    },
    [form, isSaving],
  );

  /**
   * Handle form submission with deferred upload
   */
  const handleSubmit = async (data: CreateLocationFormValues) => {
    if (!assessment.data && Object.values(data.siteAssessment).some(Boolean)) {
      toast.error("Site assessment is unavailable. Reload before saving these changes.");
      return;
    }
    if (!user) {
      toast.error(TOAST.AUTH.NOT_AUTHENTICATED);
      return;
    }

    if (!hasLocation) {
      toast.error(TOAST.LOCATION.SELECT_ON_MAP);
      return;
    }

    if (cachedPhotos.length === 0 || isProcessing) {
      toast.error(TOAST.PHOTO.UPLOAD_REQUIRED);
      return;
    }

    setIsSaving(true);
    // One toast for the whole save: updated in place on success or failure.
    const toastId = toast.loading(TOAST.UPLOAD_STAGE.UPLOADING);

    try {
      // Step 1: Upload photo via deferred upload (secure endpoint)
      console.log(
        "[CreateLocationWithPhoto] Uploading photo via secure endpoint...",
      );

      let uploadedPhotos: UploadedPhotoData[] = [];
      if (uploadPhotosRef.current) {
        uploadedPhotos = await uploadPhotosRef.current();
      }

      if (uploadedPhotos.length === 0) {
        throw new Error("Photo upload failed");
      }

      // Step 2: Prepare photo data for API
      const photoData = locationPhotoPayload(uploadedPhotos);

      // Step 3: Save location with photo
      await saveLocationRequest({
        ...data,
        details: undefined,
        bestTimeOfDay: undefined,
        personalRating: undefined,
        color: undefined,
        siteAssessment: assessment.data ? data.siteAssessment : undefined,
        tags: tags.length > 0 ? tags : undefined,
        photos: photoData,
      });
      queryClient.invalidateQueries({ queryKey: ["locations"] });

      toast.success(TOAST.LOCATION.CREATED_FROM_PHOTO, { id: toastId });

      if (onSuccess) {
        onSuccess();
      } else {
        router.push("/locations");
      }
    } catch (err) {
      console.error("Failed to save location:", err);
      const message =
        err instanceof Error ? err.message : TOAST.LOCATION.SAVE_FAILED;
      toast.error(message, { id: toastId });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Photo Upload Section */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Camera className="w-5 h-5 text-success" />
            <CardTitle className="text-lg">Photos</CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          <ImageKitUploader
            uploadMode="deferred"
            onCachedPhotosChange={setCachedPhotos}
            onProcessingChange={setIsProcessing}
            onUploadReady={(uploadFn) => {
              uploadPhotosRef.current = uploadFn;
            }}
            disabled={isSaving}
          />
          {firstPhoto && (
            <p className="mt-2 text-sm text-muted-foreground">
              {gpsSource === "exif"
                ? "Location from the first photo. You can change it below."
                : gpsSource === "manual"
                  ? "Location selected manually."
                  : "The first photo has no GPS. Select the location below."}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Manual Location Selection (shown when no GPS) */}
      {firstPhoto && isManualLocationMode && isMapsLoaded && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <MapPin className="w-5 h-5 text-primary" />
              <CardTitle className="text-lg">Select Location</CardTitle>
            </div>
            <CardDescription>
              Search for an address or click on the map to set the location
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Address Search */}
            <PlacesAutocomplete onPlaceSelected={handlePlaceSelected} />

            {/* Interactive Map */}
            <div className="h-64 rounded-lg overflow-hidden border">
              <GoogleMap
                mapContainerStyle={{ width: "100%", height: "100%" }}
                center={
                  manualLocation ||
                  photoLocation ||
                  userLocation || { lat: 37.7749, lng: -122.4194 }
                }
                zoom={manualLocation || photoLocation ? 15 : 11}
                onClick={handleMapClick}
                options={{
                  fullscreenControl: true,
                  streetViewControl: false,
                  mapTypeControl: false,
                }}
              >
                {(manualLocation || photoLocation) && (
                  <Marker
                    position={(manualLocation || photoLocation)!}
                    animation={google.maps.Animation.DROP}
                  />
                )}
              </GoogleMap>
            </div>

            {/* Location Selected Confirmation */}
            {manualLocation && addressData && (
              <div className="p-3 bg-success/10 dark:bg-success/10 rounded-lg border border-success/20 dark:border-success">
                <p className="text-sm font-medium text-success dark:text-success flex items-center gap-2">
                  <CheckCircle className="w-4 h-4" />
                  Location Selected
                </p>
                <p className="text-sm text-success dark:text-success mt-1">
                  {addressData.address}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Location Preview Map (when location is set) */}
      {firstPhoto && hasLocation && isMapsLoaded && !isManualLocationMode && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <MapPin className="w-5 h-5 text-success" />
              <CardTitle className="text-lg">Location Preview</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <Button
              type="button"
              variant="outline"
              disabled={isSaving}
              onClick={() => setIsManualLocationMode(true)}
            >
              Change location
            </Button>
            <div className="h-48 rounded-lg overflow-hidden border">
              <GoogleMap
                mapContainerStyle={{ width: "100%", height: "100%" }}
                center={{ lat: finalLat, lng: finalLng }}
                zoom={15}
                options={{
                  disableDefaultUI: true,
                  zoomControl: true,
                }}
              >
                <Marker position={{ lat: finalLat, lng: finalLng }} />
              </GoogleMap>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Location Details Form */}
      <Card className={!firstPhoto ? "pointer-events-none" : ""}>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Tag className="w-5 h-5 text-success" />
            <CardTitle className="text-lg">Location Details</CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          <FormProvider {...form}>
            <form
              onSubmit={form.handleSubmit(handleSubmit)}
              className="space-y-4"
            >
              <fieldset disabled={isSaving} className="min-w-0 space-y-4">
                <LocationFormFields
                  tags={tags}
                  onTagsChange={setTags}
                  assessmentEnabled={assessment.data === true}
                  assessmentError={assessment.isError}
                  coordinates={{ lat: finalLat, lng: finalLng }}
                />

                {/* Submit Button */}
                <Button
                  type="submit"
                  className="w-full bg-success hover:bg-success/90"
                  disabled={!canSave || isSaving}
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Saving...
                    </>
                  ) : (
                    <>
                      <CheckCircle className="w-4 h-4 mr-2" />
                      Save Location
                    </>
                  )}
                </Button>
              </fieldset>
            </form>
          </FormProvider>
        </CardContent>
      </Card>
    </div>
  );
}
