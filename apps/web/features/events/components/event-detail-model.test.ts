import { describe, expect, it } from "vitest";
import {
  buildDetailFields,
  formatDetailValue,
  humanizeKey,
  isInternalKey,
  isSkippedKey,
  unitFor,
  type DetailLabels,
} from "./event-detail-model";

/**
 * Pure-model test (no React, no i18n imports, no API mocks): every label comes from this small
 * stub `DetailLabels`, exactly as the dialog passes its `useTranslations` closures in.
 */
const labels: DetailLabels = {
  field: (key) => (key === "doseAmount" ? "Dose amount" : null),
  extra: (key) => (key === "medicineName" ? "Medicine" : key === "name" ? "Name" : null),
  option: (group, value) => (group === "route" && value === "IM" ? "Muscle (IM)" : null),
  condition: (value) => (value === "MASTITIS" ? "Mastitis" : null),
  type: (type) => (type === "VACCINATION" ? "Vaccination" : null),
  yes: "Yes",
  no: "No",
  unit: (key) => ({ kg: "kg", litres: "L", degrees: "°", days: "days" })[key],
  price: (amount) => `৳${amount}`,
  number: (value) => String(value),
  dateTime: (iso) => `DATE:${iso}`,
  humanize: humanizeKey,
};

describe("skip list", () => {
  it("marks ids, audit stamps and row chrome as internal", () => {
    for (const key of ["id", "cattleId", "medicineId", "animalEventId", "farm_id", "batchID", "_hidden"]) {
      expect(isInternalKey(key), key).toBe(true);
    }
    for (const key of ["doseAmount", "route", "notes_", "ideation"]) {
      expect(isInternalKey(key), key).toBe(false);
    }
  });

  it("buildDetailFields leaves internal keys, audit stamps and row chrome out entirely", () => {
    const fields = buildDetailFields(
      {
        id: "ev1",
        animalEventId: 7,
        medicineId: "m1",
        createdAt: "2026-07-01T00:00:00Z",
        updatedAt: "2026-07-01T00:00:00Z",
        status: "ACTIVE",
        type: "VACCINATION",
        group: "HEALTH",
        provenance: "RECORDED",
        payload: { nested: true },
        detail: { deep: true },
        cattle: {},
        createdBy: { name: "Dr. Karim" },
        voidedAt: null,
        // one real field so the list is not empty
        doseAmount: 2,
      },
      null,
      labels,
    );
    expect(fields).toEqual([{ key: "doseAmount", label: "Dose amount", value: "2" }]);
  });
});

describe("merge order", () => {
  it("detail wins over payload for the same key, payload-only keys survive", () => {
    const fields = buildDetailFields(
      { doseAmount: 1, nextDoseDays: 30 },
      { doseAmount: 2 },
      labels,
    );
    expect(fields).toEqual([
      { key: "doseAmount", label: "Dose amount", value: "2" },
      { key: "nextDoseDays", label: "Next Dose Days", value: "30 days" },
    ]);
  });

  it("handles null payload and null detail", () => {
    expect(buildDetailFields(null, null, labels)).toEqual([]);
    expect(buildDetailFields({ doseAmount: 2 }, null, labels)).toHaveLength(1);
    expect(buildDetailFields(null, { doseAmount: 2 }, labels)).toHaveLength(1);
  });
});

describe("units and price", () => {
  it("maps the weight/temperature/day keys", () => {
    expect(unitFor("weightKg")).toBe("kg");
    expect(unitFor("yieldL")).toBe("litres");
    expect(unitFor("temperature")).toBe("degrees");
    expect(unitFor("withdrawalDays")).toBe("days");
    expect(unitFor("price")).toBe("price");
    expect(unitFor("doseAmount")).toBeNull();
  });

  it("appends the unit suffix", () => {
    expect(formatDetailValue("weightKg", 312, labels)).toBe("312 kg");
    expect(formatDetailValue("yieldL", 12, labels)).toBe("12 L");
    expect(formatDetailValue("temperature", 38.5, labels)).toBe("38.5 °");
    expect(formatDetailValue("withdrawalDays", 4, labels)).toBe("4 days");
  });

  it("formats a price as ৳", () => {
    expect(formatDetailValue("vetCost", 500, labels)).toBe("৳500");
    // Prisma Decimals arrive as strings.
    expect(formatDetailValue("price", "1200.5", labels)).toBe("৳1200.5");
  });

  it("formats numbers from strings but keeps non-numeric text verbatim", () => {
    expect(formatDetailValue("doseAmount", "2", labels)).toBe("2");
    expect(formatDetailValue("batchNo", "A-12", labels)).toBe("A-12");
  });
});

describe("enum translation", () => {
  it("uses events.options first, then the condition map, then the type map", () => {
    expect(formatDetailValue("route", "IM", labels)).toBe("Muscle (IM)");
    expect(formatDetailValue("condition", "MASTITIS", labels)).toBe("Mastitis");
    expect(formatDetailValue("subType", "VACCINATION", labels)).toBe("Vaccination");
  });

  it("humanizes an enum value with no known label", () => {
    expect(formatDetailValue("route", "SUBCUTANEOUS", labels)).toBe("SUBCUTANEOUS");
  });

  it("translates booleans to yes/no and dates through dateTime", () => {
    expect(formatDetailValue("standingHeat", true, labels)).toBe("Yes");
    expect(formatDetailValue("standingHeat", false, labels)).toBe("No");
    expect(formatDetailValue("treatmentDate", "2026-07-01", labels)).toBe("DATE:2026-07-01");
    expect(formatDetailValue("checkedAt", "2026-07-01T08:00:00.000Z", labels)).toBe(
      "DATE:2026-07-01T08:00:00.000Z",
    );
  });

  it("returns nothing for null, blank or unsupported values", () => {
    expect(formatDetailValue("doseAmount", null, labels)).toBeNull();
    expect(formatDetailValue("doseAmount", undefined, labels)).toBeNull();
    expect(formatDetailValue("remark", "   ", labels)).toBeNull();
    expect(formatDetailValue("payload", { nested: true }, labels)).toBeNull();
  });
});

describe("humanize fallback", () => {
  it("splits camelCase and UPPER_SNAKE into readable text", () => {
    expect(humanizeKey("milkYieldPerDay")).toBe("Milk Yield Per Day");
    expect(humanizeKey("MILK_FEVER")).toBe("MILK FEVER");
    expect(humanizeKey("already spaced")).toBe("Already spaced");
    expect(humanizeKey("")).toBe("");
  });

  it("falls back to a humanized label when no field map knows the key", () => {
    const fields = buildDetailFields({ milkYieldPerDay: 12 }, null, labels);
    expect(fields).toEqual([{ key: "milkYieldPerDay", label: "Milk Yield Per Day", value: "12" }]);
  });
});
