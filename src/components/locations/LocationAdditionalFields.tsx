"use client";

import type { UseFormRegisterReturn } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { VALIDATION_CONFIG } from "@/lib/validation-config";
import type { LocationAdditionalFields } from "@/lib/location-form-fields";

type FieldName = Exclude<keyof LocationAdditionalFields, "indoorOutdoor" | "permitRequired">;
type Register = (name: FieldName) => UseFormRegisterReturn;

interface Props {
  register: Register;
  errors: Partial<Record<FieldName, { message?: string }>>;
}

export function LocationAdditionalFields({
  register,
  errors,
}: Props) {
  return (
    <div className="space-y-5">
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
      <div className="space-y-2">
        <Label htmlFor="permitCost">Permit Cost</Label>
        <Input
          id="permitCost"
          type="text"
          inputMode="decimal"
          required
          aria-invalid={Boolean(errors.permitCost)}
          aria-describedby={errors.permitCost ? "permitCost-error" : undefined}
          {...register("permitCost")}
        />
        {errors.permitCost?.message && (
          <p id="permitCost-error" className="text-sm text-destructive">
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
    </div>
  );
}
