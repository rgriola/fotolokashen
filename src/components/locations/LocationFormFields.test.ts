import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FormProvider, useForm } from "react-hook-form";
import { describe, expect, it, vi } from "vitest";
import {
  createLocationFormDefaults,
  type CreateLocationFormValues,
} from "@/lib/location-form-fields";
import { LocationFormFields } from "./LocationFormFields";
import { productionDateValue } from "./ProductionDatePicker";

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: 1 } }),
}));

function Fixture({
  assessmentEnabled = true,
  assessmentError = false,
}: {
  assessmentEnabled?: boolean;
  assessmentError?: boolean;
}) {
  const form = useForm<CreateLocationFormValues>({
    defaultValues: createLocationFormDefaults({
      name: "Studio",
      address: "Test address",
      productionDate: "2026-12-10",
      productionNotes: "Notes",
      details: "Details",
      contactPerson: "Manager",
      permitCost: "0.00",
    }),
  });
  const providerProps = {
    ...form,
    children: createElement(LocationFormFields, {
      tags: ["studio"],
      onTagsChange: vi.fn(),
      coordinates: { lat: 0, lng: 0 },
      assessmentEnabled,
      assessmentError,
    }),
  };
  return createElement(FormProvider<CreateLocationFormValues>, providerProps);
}

describe("shared location form fields", () => {
  it("renders the common fields and current values without a nested form", () => {
    const markup = renderToStaticMarkup(createElement(Fixture));
    for (const label of [
      "Location Name",
      "Type",
      "Production Date",
      "Address",
      "Production Notes",
      "Tags",
      "Operating Hours",
      "Contact Person",
      "Contact Phone",
      "Permit Cost",
      "Restrictions",
      "Lighting",
      "Power",
      "Facilities",
      "Camera Department",
      "Lodging",
      "Parking",
      "Entry Point",
      "Access",
    ]) {
      expect(markup).toContain(label);
    }
    expect(markup).toContain("Test address");
    expect(markup).toContain("Dec 10, 2026");
    expect(markup).not.toContain("Environment");
    expect(markup).not.toContain("Permit Required");
    expect(markup).toContain("5/2000 characters");
    expect(markup).not.toContain("<form");
    expect(markup).not.toContain("Location Details");
    expect(markup).not.toContain(">Rating<");
  });

  it("hides private assessment inputs when unavailable and surfaces an error", () => {
    const markup = renderToStaticMarkup(
      createElement(Fixture, {
        assessmentEnabled: false,
        assessmentError: true,
      }),
    );
    expect(markup).not.toContain('id="site-lighting"');
    expect(markup).toContain("Site assessment is unavailable");
    expect(markup).toContain("Parking");
  });

  it("serializes the selected calendar day without a timezone conversion", () => {
    expect(productionDateValue(new Date(2024, 1, 29))).toBe("2024-02-29");
    expect(productionDateValue(new Date(2030, 0, 1))).toBe("2030-01-01");
  });
});
