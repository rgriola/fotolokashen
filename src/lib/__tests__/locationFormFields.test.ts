import { describe, expect, it } from "vitest";
import {
  locationAdditionalFieldDefaults,
  locationAdditionalFieldsSchema,
  locationNotesSchema,
  parsePermitCost,
} from "@/lib/location-form-fields";

describe("location form fields", () => {
  it("accepts 2,000 characters and rejects 2,001 for both notes fields", () => {
    for (const length of [2000, 2001]) {
      const text = "a".repeat(length);
      expect(
        locationNotesSchema("Production notes").safeParse(text).success,
      ).toBe(length === 2000);
      expect(
        locationAdditionalFieldsSchema.safeParse({ details: text }).success,
      ).toBe(length === 2000);
    }
  });

  it("preserves a free permit and accepts clearing optional fields", () => {
    const result = locationAdditionalFieldsSchema.parse({
      ...locationAdditionalFieldDefaults(),
      permitRequired: false,
      permitCost: 0,
      details: "",
    });
    expect(result.permitRequired).toBe(false);
    expect(result.permitCost).toBe(0);
    expect(result.details).toBe("");
    expect(
      locationAdditionalFieldsSchema.parse({ permitCost: null }).permitCost,
    ).toBeNull();
    expect(
      locationAdditionalFieldsSchema.safeParse({ permitCost: -1 }).success,
    ).toBe(false);
    expect(parsePermitCost("")).toBeNull();
    expect(parsePermitCost(null)).toBeNull();
    expect(parsePermitCost("0")).toBe(0);
  });

  it.each([
    ["operatingHours", 500],
    ["contactPerson", 100],
    ["contactPhone", 50],
    ["restrictions", 2000],
    ["bestTimeOfDay", 100],
  ])("matches the server limit for %s", (field, max) => {
    expect(
      locationAdditionalFieldsSchema.safeParse({ [field]: "x".repeat(max) })
        .success,
    ).toBe(true);
    expect(
      locationAdditionalFieldsSchema.safeParse({ [field]: "x".repeat(max + 1) })
        .success,
    ).toBe(false);
  });
});
