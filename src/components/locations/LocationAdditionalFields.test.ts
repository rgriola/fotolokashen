import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useForm } from "react-hook-form";
import { describe, expect, it } from "vitest";
import { LocationAdditionalFields } from "@/components/locations/LocationAdditionalFields";
import {
  locationAdditionalFieldDefaults,
  type LocationAdditionalFields as FieldValues,
} from "@/lib/location-form-fields";

function Fixture() {
  const form = useForm<FieldValues>({
    defaultValues: locationAdditionalFieldDefaults(),
  });
  return createElement(LocationAdditionalFields, {
    register: (name, options) => form.register(name, options),
    environment: locationAdditionalFieldDefaults().indoorOutdoor,
    onEnvironmentChange: (value) => form.setValue("indoorOutdoor", value),
    errors: {},
  });
}

describe("additional location fields", () => {
  it("renders the retained editable fields", () => {
    const markup = renderToStaticMarkup(createElement(Fixture));
    for (const label of [
      "Environment",
      "Contact Person",
      "Contact Phone",
      "Permit Required",
      "Permit Cost",
      "Restrictions",
    ]) {
      expect(markup).toContain(label);
    }
    expect(markup).toContain('maxLength="2000"');
    expect(markup).not.toContain("Location Details");
  });
});
