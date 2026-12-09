"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Camera,
  MapPin,
  X,
  Tag,
  Navigation,
  Loader2,
  CheckCircle,
} from "lucide-react";
import { toast } from "sonner";
import { GoogleMap, Marker, useJsApiLoader } from "@react-google-maps/api";
import { PlacesAutocomplete } from "@/components/maps/PlacesAutocomplete";
import type { LocationData } from "@/lib/maps-utils";

// IMPORTANT: Keep libraries array outside component to prevent Google Maps reload warning
const GOOGLE_MAPS_LIBRARIES: ("places" | "maps")[] = ["places", "maps"];

// Utils and types
import { reverseGeocodeGPS } from "@/lib/photo-utils";
import { TYPE_COLOR_MAP, getAvailableTypes } from "@/lib/map-icon-colors";
import { DEFAULT_INDOOR_OUTDOOR } from "@/lib/form-constants";
import { useAuth } from "@/lib/auth-context";
import { ImageKitUploader } from "@/components/ui/ImageKitUploader";
import {
  firstPhotoCoordinates,
  locationPhotoPayload,
} from "@/lib/create-location-photos";
import {
  PhotoUploadError,
  photoAssociationErrorMessage,
  photoUploadErrorFromResponse,
} from "@/lib/photo-upload-client";
import { ERROR_MESSAGES, TOAST } from "@/lib/constants/messages";
import { sanitizeUserInput } from "@/lib/sanitize";
import { VALIDATION_CONFIG } from "@/lib/validation-config";
import {
  locationAdditionalFieldDefaults,
  locationAdditionalFieldsSchema,
  locationNotesSchema,
} from "@/lib/location-form-fields";
import { LocationAdditionalFields } from "@/components/locations/LocationAdditionalFields";
import type { CachedPhoto, UploadedPhotoData } from "@/types/photo-cache";

const createLocationSchema = z.object({
  placeId: z.string().min(1, "Place ID is required").max(255),
  name: z
    .string()
    .min(1, "Location name is required")
    .max(50, "Name must be 50 characters or less")
    .transform(sanitizeUserInput),
  address: z.string().max(500).optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  type: z.string().min(1, "Type is required"),
  ...locationAdditionalFieldsSchema.shape,
  street: z.string().max(200).optional(),
  number: z.string().max(50).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  zipcode: z.string().max(20).optional(),
  productionDate: z.string().optional(),
  productionNotes: locationNotesSchema("Production notes"),
  entryPoint: z
    .string()
    .max(200, "Entry point must be 200 characters or less")
    .transform(sanitizeUserInput)
    .optional(),
  parking: z
    .string()
    .max(200, "Parking info must be 200 characters or less")
    .transform(sanitizeUserInput)
    .optional(),
  access: z
    .string()
    .max(200, "Access info must be 200 characters or less")
    .transform(sanitizeUserInput)
    .optional(),
  isFavorite: z.boolean().optional(),
  personalRating: z.number().min(0).max(5).optional(),
  color: z.string().max(20).optional(),
});

type CreateLocationFormData = z.infer<typeof createLocationSchema>;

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
  const { user } = useAuth();
  const isAdmin =
    user?.isAdmin === true ||
    user?.role === "staffer" ||
    user?.role === "super_admin";
  const availableTypes = getAvailableTypes(isAdmin);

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
  const [tagInput, setTagInput] = useState("");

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
  const form = useForm<CreateLocationFormData>({
    resolver: zodResolver(createLocationSchema),
    defaultValues: {
      placeId: "",
      name: "",
      address: "",
      lat: 0,
      lng: 0,
      type: "",
      indoorOutdoor: DEFAULT_INDOOR_OUTDOOR,
      productionDate: "",
      isFavorite: false,
      personalRating: 0,
      ...locationAdditionalFieldDefaults(),
    },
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
    cachedPhotos.length &&
    !isProcessing &&
    hasLocation &&
    form.watch("name") &&
    form.watch("type"),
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
   * Handle tag add
   */
  const handleAddTag = () => {
    const trimmedTag = tagInput.trim();
    if (trimmedTag && tags.length < 10 && !tags.includes(trimmedTag)) {
      setTags([...tags, trimmedTag]);
      setTagInput("");
    }
  };

  /**
   * Handle form submission with deferred upload
   */
  const handleSubmit = async (data: CreateLocationFormData) => {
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
      const { lat, lng, ...rest } = data;
      const apiData = {
        ...rest,
        latitude: lat,
        longitude: lng,
        tags: tags.length > 0 ? tags : undefined,
        photos: photoData,
      };

      const response = await fetch("/api/locations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(apiData),
      });

      if (!response.ok) {
        if (response.status === 429) {
          throw await photoUploadErrorFromResponse(response);
        }
        const errorData = await response.json().catch(() => ({}));
        console.error("API Error:", errorData);
        throw new Error(
          photoAssociationErrorMessage(errorData.code) ||
            errorData.error ||
            ERROR_MESSAGES.LOCATION.SAVE_FAILED,
        );
      }

      toast.success(TOAST.LOCATION.CREATED_FROM_PHOTO, { id: toastId });

      if (onSuccess) {
        onSuccess();
      } else {
        router.push("/locations");
      }
    } catch (err) {
      console.error("Failed to save location:", err);
      const message =
        err instanceof PhotoUploadError
          ? err.message
          : `${TOAST.LOCATION.SAVE_FAILED}: ${err instanceof Error ? err.message : "Unknown error"}`;
      toast.error(message, { id: toastId });
    } finally {
      setIsSaving(false);
    }
  };

  const productionNotesCount = form.watch("productionNotes")?.length || 0;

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
      <Card className={!firstPhoto ? "opacity-50 pointer-events-none" : ""}>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Tag className="w-5 h-5 text-success" />
            <CardTitle className="text-lg">Location Details</CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={form.handleSubmit(handleSubmit)}
            className="space-y-4"
          >
            {/* Name */}
            <div>
              <Label htmlFor="name">Location Name *</Label>
              <Input
                id="name"
                {...form.register("name")}
                placeholder="e.g., Central Park"
                className="mt-1"
              />
              {form.formState.errors.name && (
                <p className="text-sm text-destructive mt-1">
                  {form.formState.errors.name.message}
                </p>
              )}
            </div>

            {/* Type and Production Date */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="type">Type *</Label>
                <Select
                  onValueChange={(value) => {
                    form.setValue("type", value);
                    form.setValue("color", TYPE_COLOR_MAP[value] || "");
                  }}
                  value={form.watch("type") || ""}
                >
                  <SelectTrigger className="mt-1">
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent>
                    {availableTypes.map((type) => (
                      <SelectItem key={type} value={type}>
                        <div className="flex items-center gap-2">
                          <div
                            className="w-3 h-3 rounded-full"
                            style={{ backgroundColor: TYPE_COLOR_MAP[type] }}
                          />
                          <span>{type}</span>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {form.formState.errors.type && (
                  <p className="text-xs text-destructive mt-1">
                    {form.formState.errors.type.message}
                  </p>
                )}
              </div>

              <div>
                <Label htmlFor="productionDate">Production Date</Label>
                <Input
                  id="productionDate"
                  type="date"
                  {...form.register("productionDate")}
                  className="mt-1"
                />
              </div>
            </div>

            {/* Address Display */}
            {addressData && (
              <div className="p-3 rounded-lg border bg-muted/30">
                <div className="flex items-start gap-2">
                  <MapPin className="w-4 h-4 mt-0.5 text-primary shrink-0" />
                  <div className="flex-1">
                    <p className="text-sm font-medium">{addressData.address}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <Navigation className="w-3 h-3 text-muted-foreground" />
                      <code className="text-xs font-mono text-muted-foreground">
                        {finalLat.toFixed(6)}, {finalLng.toFixed(6)}
                      </code>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Tags */}
            <div>
              <Label>Tags</Label>
              <div className="flex gap-2 mt-1">
                <Input
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  placeholder="Add a tag"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddTag();
                    }
                  }}
                />
                <Button type="button" variant="outline" onClick={handleAddTag}>
                  Add
                </Button>
              </div>
              {tags.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-2">
                  {tags.map((tag) => (
                    <Badge key={tag} variant="secondary" className="gap-1">
                      {tag}
                      <button
                        type="button"
                        onClick={() => setTags(tags.filter((t) => t !== tag))}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            {/* Production Notes */}
            <div>
              <div className="flex justify-between items-center">
                <Label htmlFor="productionNotes">Production Notes</Label>
                <span className="text-xs text-muted-foreground">
                  {productionNotesCount}/{VALIDATION_CONFIG.location.notes.max}
                </span>
              </div>
              <Textarea
                id="productionNotes"
                {...form.register("productionNotes")}
                placeholder="Special considerations..."
                className="mt-1"
                maxLength={VALIDATION_CONFIG.location.notes.max}
              />
              {form.formState.errors.productionNotes && (
                <p className="text-sm text-destructive">
                  {form.formState.errors.productionNotes.message}
                </p>
              )}
            </div>

            <LocationAdditionalFields
              register={(name, options) => form.register(name, options)}
              environment={form.watch("indoorOutdoor")}
              onEnvironmentChange={(value) =>
                form.setValue("indoorOutdoor", value, { shouldDirty: true })
              }
              detailsCount={form.watch("details")?.length || 0}
              errors={form.formState.errors}
            />
            <div>
              <Label htmlFor="parking">Parking</Label>
              <Input
                id="parking"
                {...form.register("parking")}
                placeholder="Parking info"
              />
              {form.formState.errors.parking && (
                <p className="text-sm text-destructive">
                  {form.formState.errors.parking.message}
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="entryPoint">Entry Point</Label>
              <Input
                id="entryPoint"
                {...form.register("entryPoint")}
                placeholder="Main entrance"
              />
              {form.formState.errors.entryPoint && (
                <p className="text-sm text-destructive">
                  {form.formState.errors.entryPoint.message}
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="access">Access</Label>
              <Input
                id="access"
                {...form.register("access")}
                placeholder="How to access"
              />
              {form.formState.errors.access && (
                <p className="text-sm text-destructive">
                  {form.formState.errors.access.message}
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="personalRating">Rating</Label>
              <Select
                value={String(form.watch("personalRating") ?? 0)}
                onValueChange={(value) =>
                  form.setValue("personalRating", Number(value))
                }
              >
                <SelectTrigger id="personalRating">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">No rating</SelectItem>
                  {[1, 2, 3, 4, 5].map((rating) => (
                    <SelectItem key={rating} value={String(rating)}>
                      {rating} {rating === 1 ? "star" : "stars"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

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
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
