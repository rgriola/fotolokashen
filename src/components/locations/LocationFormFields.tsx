"use client";

import { useFormContext, useWatch } from "react-hook-form";
import { MapPin, Navigation, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LocationAdditionalFields } from "./LocationAdditionalFields";
import { ProductionDatePicker } from "./ProductionDatePicker";
import { TagInput } from "./TagInput";
import { useAuth } from "@/lib/auth-context";
import { getAvailableTypes, TYPE_COLOR_MAP } from "@/lib/map-icon-colors";
import { VALIDATION_CONFIG } from "@/lib/validation-config";
import type { LocationFormValues } from "@/lib/location-form-fields";

interface Props {
  tags: string[];
  onTagsChange: (tags: string[]) => void;
  coordinates: { lat: number; lng: number };
  assessmentEnabled: boolean;
  assessmentError?: boolean;
}

// Used inside each workflow's FormProvider; workflow-specific controls stay outside.
export function LocationFormFields({
  tags,
  onTagsChange,
  coordinates,
  assessmentEnabled,
  assessmentError,
}: Props) {
  const { user } = useAuth();
  const availableTypes = getAvailableTypes(
    user?.isAdmin === true ||
      user?.role === "staffer" ||
      user?.role === "super_admin",
  );
  const form = useFormContext<LocationFormValues>();
  const values = useWatch({ control: form.control });
  const { errors } = form.formState;

  return (
    <div className="space-y-5 text-foreground">
      <div className="space-y-2">
        <Label htmlFor="name">Location Name *</Label>
        <div className="relative">
          <Input
            id="name"
            {...form.register("name")}
            placeholder="e.g., Central Park"
            className="pr-9"
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? "name-error" : undefined}
          />
          {values.name && (
            <button
              type="button"
              aria-label="Clear location name"
              onClick={() => form.setValue("name", "", { shouldDirty: true })}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        {errors.name && (
          <p id="name-error" className="text-sm text-destructive">
            {errors.name.message}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="type">Type *</Label>
          <Select
            value={values.type || ""}
            onValueChange={(value) => {
              form.setValue("type", value, {
                shouldDirty: true,
                shouldValidate: true,
              });
            }}
          >
            <SelectTrigger
              id="type"
              className="w-full"
              aria-invalid={Boolean(errors.type)}
              aria-describedby={errors.type ? "type-error" : undefined}
            >
              <SelectValue placeholder="Select type" />
            </SelectTrigger>
            <SelectContent>
              {availableTypes.map((type) => (
                <SelectItem key={type} value={type}>
                  <span className="flex items-center gap-2">
                    <span
                      className="h-3 w-3 rounded-full"
                      style={{ backgroundColor: TYPE_COLOR_MAP[type] }}
                    />
                    {type}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {errors.type && (
            <p id="type-error" className="text-sm text-destructive">
              {errors.type.message}
            </p>
          )}
        </div>
        <div className="pointer-events-auto space-y-2">
          <Label htmlFor="productionDate">Production Date</Label>
          <ProductionDatePicker
            value={values.productionDate || ""}
            onChange={(value) =>
              form.setValue("productionDate", value, {
                shouldDirty: true,
                shouldTouch: true,
                shouldValidate: true,
              })
            }
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label>Address</Label>
        <div className="flex items-start gap-2 rounded-lg border bg-muted/30 p-3">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0 space-y-2">
            <p className="text-sm font-medium">
              {values.address || "Address not available"}
            </p>
            <div className="flex items-center gap-2 text-muted-foreground">
              <Navigation className="h-3 w-3 shrink-0" />
              <code className="text-xs">
                {coordinates.lat.toFixed(6)}, {coordinates.lng.toFixed(6)}
              </code>
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="productionNotes">Production Notes</Label>
          <span className="text-xs text-muted-foreground">
            {values.productionNotes?.length || 0}/
            {VALIDATION_CONFIG.location.notes.max} characters
          </span>
        </div>
        <Textarea
          id="productionNotes"
          {...form.register("productionNotes")}
          placeholder="Special considerations..."
          rows={3}
          maxLength={VALIDATION_CONFIG.location.notes.max}
          aria-invalid={Boolean(errors.productionNotes)}
        />
        {errors.productionNotes && (
          <p className="text-sm text-destructive">
            {errors.productionNotes.message}
          </p>
        )}
      </div>

      <TagInput tags={tags} onTagsChange={onTagsChange} />
      <LocationAdditionalFields
        register={(name, options) => form.register(name, options)}
        errors={errors}
      />

      <h3>Site Assessment</h3>
      {assessmentError && (
        <p role="alert" className="text-destructive">
          Site assessment is unavailable. Reload to try again.
        </p>
      )}
      {assessmentEnabled &&
        (
          [
            ["lighting", "Lighting"],
            ["power", "Power"],
            ["facilities", "Facilities"],
            ["camera", "Camera Department"],
            ["lodging", "Lodging"],
          ] as const
        ).map(([name, label]) => {
          const error = errors.siteAssessment?.[name];
          return (
            <div key={name} className="space-y-2">
              <Label htmlFor={`site-${name}`}>{label}</Label>
              <Textarea
                id={`site-${name}`}
                {...form.register(`siteAssessment.${name}`)}
                maxLength={VALIDATION_CONFIG.location.notes.max}
                rows={3}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? `site-${name}-error` : undefined}
              />
              {error && (
                <p id={`site-${name}-error`} className="text-destructive">
                  {error.message}
                </p>
              )}
            </div>
          );
        })}

      {(
        [
          ["parking", "Parking", "Parking info"],
          ["entryPoint", "Entry Point", "Main entrance"],
          ["access", "Access", "How to access"],
          ["operatingHours", "Operating Hours", "Hours of operation"],
        ] as const
      ).map(([name, label, placeholder]) => (
        <div key={name} className="space-y-2">
          <Label htmlFor={name}>{label}</Label>
          <Textarea
            id={name}
            {...form.register(name)}
            placeholder={placeholder}
            aria-invalid={Boolean(errors[name])}
            maxLength={
              name === "operatingHours"
                ? VALIDATION_CONFIG.location.operatingHours.max
                : 200
            }
            rows={2}
          />
          {errors[name] && (
            <p className="text-sm text-destructive">{errors[name]?.message}</p>
          )}
        </div>
      ))}
    </div>
  );
}
