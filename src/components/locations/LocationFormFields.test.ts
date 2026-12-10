import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FormProvider, useForm } from "react-hook-form";
import { describe, expect, it, vi } from "vitest";
import {
  createLocationFormDefaults,
  type CreateLocationFormValues,
} from "@/lib/location-form-fields";
import { LocationFormFields } from "./LocationFormFields";

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: 1 } }),
}));

function Fixture() {
  const form = useForm<CreateLocationFormValues>({
    defaultValues: createLocationFormDefaults({
      name: "Studio",
      address: "Test address",
      productionDate: "2026-12-10",
      productionNotes: "Notes",
      details: "Details",
      contactPerson: "Manager",
      permitCost: 0,
    }),
  });
  const providerProps = {
    ...form,
    children: createElement(LocationFormFields, {
      tags: ["studio"],
      onTagsChange: vi.fn(),
      coordinates: { lat: 0, lng: 0 },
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
      "Environment",
      "Location Details",
      "Operating Hours",
      "Contact Person",
      "Contact Phone",
      "Permit Required",
      "Permit Cost",
      "Restrictions",
      "Best Time of Day",
      "Parking",
      "Entry Point",
      "Access",
      "Rating",
    ]) {
      expect(markup).toContain(label);
    }
    expect(markup).toContain("Test address");
    expect(markup).toContain("5/2000 characters");
    expect(markup).not.toContain("<form");
  });
});
