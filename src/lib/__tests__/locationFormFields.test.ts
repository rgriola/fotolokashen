import { describe, expect, it } from "vitest";
import {
  locationAdditionalFieldDefaults,
  locationAdditionalFieldsSchema,
  locationNotesSchema,
  parsePermitCost,
  createLocationFormDefaults,
  createLocationFormSchema,
  editLocationFormDefaults,
  editLocationFormSchema,
  editLocationFormSchemaFor,
  siteAssessmentChanges,
  siteAssessmentFormSchema,
} from "@/lib/location-form-fields";
import type { Location, UserSave } from "@/types/location";

describe("location form fields", () => {
  it("only sends edited assessment fields, including explicit clears", () => {
    expect(
      siteAssessmentChanges(
        { lighting: "", power: "Existing", facilities: "New" },
        { lighting: true, facilities: true },
      ),
    ).toEqual({ lighting: "", facilities: "New" });
  });

  it.each(["lighting", "power", "facilities", "camera", "lodging"] as const)(
    "validates the %s limit and preserves multiline content",
    (field) => {
      expect(
        siteAssessmentFormSchema.parse({ [field]: "First line\nSecond line" }),
      ).toEqual({ [field]: "First line\nSecond line" });
      expect(
        siteAssessmentFormSchema.safeParse({ [field]: "a".repeat(2000) })
          .success,
      ).toBe(true);
      expect(
        siteAssessmentFormSchema.safeParse({ [field]: "a".repeat(2001) })
          .success,
      ).toBe(false);
    },
  );

  it("accepts 2,000 characters and rejects 2,001 for both notes fields", () => {
    for (const length of [2000, 2001]) {
      const text = "a".repeat(length);
      expect(
        locationNotesSchema("Production notes").safeParse(text).success,
      ).toBe(length === 2000);
      expect(
        locationAdditionalFieldsSchema.safeParse({ ...locationAdditionalFieldDefaults(), details: text }).success,
      ).toBe(length === 2000);
    }
  });

  it("requires a decimal permit cost between zero and 99999.99", () => {
    const defaults = locationAdditionalFieldDefaults();
    expect(defaults.permitCost).toBe("0.00");
    for (const permitCost of ["0", "0.00", "1.5", "12,34", "99999.99"]) {
      expect(locationAdditionalFieldsSchema.safeParse({ ...defaults, permitCost }).success).toBe(true);
    }
    for (const permitCost of ["", "-1", "1.234", "100000", "1e2", "1.", "12x", "$1"]) {
      expect(locationAdditionalFieldsSchema.safeParse({ ...defaults, permitCost }).success).toBe(false);
    }
    expect(locationAdditionalFieldsSchema.safeParse({ ...defaults, permitCost: null }).success).toBe(false);
    expect(parsePermitCost("12,34")).toBe(12.34);
    expect(parsePermitCost("99999.99")).toBe(99999.99);
    expect(() => parsePermitCost("")).toThrow();
  });

  it.each([
    ["operatingHours", 500],
    ["contactPerson", 100],
    ["contactPhone", 50],
    ["restrictions", 2000],
    ["bestTimeOfDay", 100],
  ])("matches the server limit for %s", (field, max) => {
    expect(
      locationAdditionalFieldsSchema.safeParse({ ...locationAdditionalFieldDefaults(), [field]: "x".repeat(max) })
        .success,
    ).toBe(true);
    expect(
      locationAdditionalFieldsSchema.safeParse({ ...locationAdditionalFieldDefaults(), [field]: "x".repeat(max + 1) })
        .success,
    ).toBe(false);
  });

  it("uses the same validation for map creation, photo creation, and editing", () => {
    const create = {
      ...createLocationFormDefaults(),
      placeId: "place-1",
      name: "Studio",
      address: "Address",
      type: "Studio",
      lat: 0,
      lng: 0,
      productionNotes: "n".repeat(2000),
      details: "d".repeat(2000),
      permitRequired: false,
      permitCost: "0.00",
    };
    const edit = { ...create, id: 1 };
    expect(createLocationFormSchema.parse(create)).toMatchObject(create);
    expect(editLocationFormSchema.parse(edit)).toMatchObject({
      name: "Studio",
      permitRequired: false,
      permitCost: "0.00",
    });
    for (const field of [
      "productionNotes",
      "details",
      "contactPhone",
      "parking",
    ]) {
      const max =
        field === "contactPhone" ? 50 : field === "parking" ? 200 : 2000;
      const invalid = { [field]: "x".repeat(max + 1) };
      expect(
        createLocationFormSchema.safeParse({ ...create, ...invalid }).success,
      ).toBe(false);
      if (field !== "details") {
        expect(
          editLocationFormSchema.safeParse({ ...edit, ...invalid }).success,
        ).toBe(false);
      }
    }
    expect(
      createLocationFormSchema.safeParse({ ...create, placeId: "" }).success,
    ).toBe(false);
    expect(
      editLocationFormSchema.safeParse({ ...edit, placeId: "" }).success,
    ).toBe(true);
  });

  it("prepares edit and discard defaults without losing dates, contacts, false or zero", () => {
    const location: Location = {
      id: 1,
      placeId: "place-1",
      name: "Studio",
      address: "Address",
      lat: 0,
      lng: 0,
      type: "Studio",
      street: null,
      number: null,
      city: null,
      state: null,
      zipcode: null,
      productionNotes: null,
      details: null,
      entryPoint: null,
      parking: null,
      access: null,
      photoUrls: null,
      rating: null,
      isPermanent: false,
      indoorOutdoor: "both",
      productionDate: new Date("2026-12-10T00:00:00Z"),
      contactPerson: "Manager",
      contactPhone: null,
      operatingHours: null,
      restrictions: null,
      bestTimeOfDay: null,
      permitRequired: false,
      permitCost: 0,
      createdBy: 1,
      lastModifiedBy: null,
      lastModifiedAt: null,
      createdAt: new Date("2026-12-10T00:00:00Z"),
      updatedAt: new Date("2026-12-10T00:00:00Z"),
    };
    const userSave: UserSave = {
      id: 7,
      userId: 1,
      locationId: 1,
      savedAt: new Date("2026-12-10T00:00:00Z"),
      personalRating: 0,
      caption: "Personal note",
      isFavorite: false,
      tags: [],
      visitedAt: null,
      color: null,
      visibility: "private",
    };
    const defaults = editLocationFormDefaults(7, location, userSave);
    expect(defaults).toMatchObject({
      id: 7,
      productionDate: "2026-12-10",
      contactPerson: "Manager",
      indoorOutdoor: "both",
      permitRequired: false,
      permitCost: "0.00",
      personalRating: 0,
      details: "",
      siteAssessment: {
        lighting: "",
        power: "",
        facilities: "",
        camera: "",
        lodging: "",
      },
    });
    const edited = {
      ...defaults,
      productionDate: "",
      contactPerson: "",
      permitCost: "",
    };
    expect(editLocationFormSchema.safeParse(edited).success).toBe(false);
    expect(editLocationFormSchema.parse({ ...edited, permitCost: "0.00" })).toMatchObject({
      productionDate: "",
      contactPerson: "",
      permitCost: "0.00",
    });
    expect(editLocationFormDefaults(7, location, userSave)).toEqual(defaults);
    const withAssessment = {
      ...location,
      siteAssessment: {
        lighting: "Morning light",
        power: null,
        facilities: null,
        camera: null,
        parking: null,
        lodging: null,
        access: null,
        entryPoint: null,
        operatingHours: null,
      },
    };
    expect(
      editLocationFormDefaults(7, withAssessment, userSave).siteAssessment,
    ).toMatchObject({ lighting: "Morning light", power: "" });
    const longLocation = { ...location, parking: "x".repeat(250) };
    const longDefaults = editLocationFormDefaults(7, longLocation, userSave);
    expect(
      editLocationFormSchemaFor(longLocation).safeParse(longDefaults).success,
    ).toBe(true);
    expect(
      editLocationFormSchemaFor(longLocation).safeParse({
        ...longDefaults,
        parking: "y".repeat(250),
      }).success,
    ).toBe(false);
    expect(createLocationFormDefaults({ lat: 0, lng: 0 }).lat).toBe(0);

    const previousTimeZone = process.env.TZ;
    try {
      for (const timeZone of [
        "America/New_York",
        "Pacific/Kiritimati",
        "UTC",
      ]) {
        process.env.TZ = timeZone;
        const yearEnd = {
          ...location,
          productionDate: new Date("2026-12-31T00:00:00Z"),
        };
        expect(
          editLocationFormDefaults(7, yearEnd, userSave).productionDate,
        ).toBe("2026-12-31");
      }
    } finally {
      if (previousTimeZone === undefined) delete process.env.TZ;
      else process.env.TZ = previousTimeZone;
    }
  });
});
