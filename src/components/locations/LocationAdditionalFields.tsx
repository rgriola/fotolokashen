"use client";

import type { UseFormRegisterReturn } from "react-hook-form";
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
import { VALIDATION_CONFIG } from "@/lib/validation-config";
import type { IndoorOutdoorType } from "@/lib/form-constants";
import { parsePermitCost } from "@/lib/location-form-fields";
import type { LocationAdditionalFields } from "@/lib/location-form-fields";

type FieldName = Exclude<keyof LocationAdditionalFields, "indoorOutdoor">;
type Register = (
  name: FieldName,
  options?: { setValueAs: (value: string) => number | null },
) => UseFormRegisterReturn;

interface Props {
  register: Register;
  environment: IndoorOutdoorType | undefined;
  onEnvironmentChange: (value: IndoorOutdoorType) => void;
  detailsCount: number;
  errors: Partial<Record<FieldName, { message?: string }>>;
}

export function LocationAdditionalFields({
  register,
  environment,
  onEnvironmentChange,
  detailsCount,
  errors,
}: Props) {
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="indoorOutdoor">Environment</Label>
        <Select
          value={environment}
          onValueChange={(value) => {
            if (value === "indoor" || value === "outdoor" || value === "both") {
              onEnvironmentChange(value);
            }
          }}
        >
          <SelectTrigger id="indoorOutdoor">
            <SelectValue placeholder="Select environment" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="indoor">Indoor</SelectItem>
            <SelectItem value="outdoor">Outdoor</SelectItem>
            <SelectItem value="both">Both</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <div className="flex justify-between">
          <Label htmlFor="details">Location Details</Label>
          <span className="text-xs text-muted-foreground">
            {detailsCount}/{VALIDATION_CONFIG.location.details.max} characters
          </span>
        </div>
        <Textarea
          id="details"
          {...register("details")}
          maxLength={VALIDATION_CONFIG.location.details.max}
          rows={3}
        />
        {errors.details?.message && (
          <p className="text-sm text-destructive">{errors.details.message}</p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="operatingHours">Operating Hours</Label>
        <Input
          id="operatingHours"
          {...register("operatingHours")}
          maxLength={VALIDATION_CONFIG.location.operatingHours.max}
        />
        {errors.operatingHours?.message && (
          <p className="text-sm text-destructive">
            {errors.operatingHours.message}
          </p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="contactPerson">Contact Person</Label>
        <Input
          id="contactPerson"
          {...register("contactPerson")}
          maxLength={VALIDATION_CONFIG.location.contactPerson.max}
        />
        {errors.contactPerson?.message && (
          <p className="text-sm text-destructive">
            {errors.contactPerson.message}
          </p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="contactPhone">Contact Phone</Label>
        <Input
          id="contactPhone"
          type="tel"
          {...register("contactPhone")}
          maxLength={VALIDATION_CONFIG.location.contactPhone.max}
        />
        {errors.contactPhone?.message && (
          <p className="text-sm text-destructive">
            {errors.contactPhone.message}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        <input
          id="permitRequired"
          type="checkbox"
          {...register("permitRequired")}
        />
        <Label htmlFor="permitRequired">Permit Required</Label>
      </div>
      <div className="space-y-2">
        <Label htmlFor="permitCost">Permit Cost</Label>
        <Input
          id="permitCost"
          type="number"
          min="0"
          step="0.01"
          {...register("permitCost", {
            setValueAs: parsePermitCost,
          })}
        />
        {errors.permitCost?.message && (
          <p className="text-sm text-destructive">
            {errors.permitCost.message}
          </p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="restrictions">Restrictions</Label>
        <Textarea
          id="restrictions"
          {...register("restrictions")}
          maxLength={VALIDATION_CONFIG.location.restrictions.max}
          rows={2}
        />
        {errors.restrictions?.message && (
          <p className="text-sm text-destructive">
            {errors.restrictions.message}
          </p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="bestTimeOfDay">Best Time of Day</Label>
        <Input
          id="bestTimeOfDay"
          {...register("bestTimeOfDay")}
          maxLength={VALIDATION_CONFIG.location.bestTimeOfDay.max}
        />
        {errors.bestTimeOfDay?.message && (
          <p className="text-sm text-destructive">
            {errors.bestTimeOfDay.message}
          </p>
        )}
      </div>
    </div>
  );
}
