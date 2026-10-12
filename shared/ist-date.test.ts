import { describe, expect, test } from "vitest";
import { istDateRange } from "../src/lib/ist-date";

describe("IST report date ranges", () => {
  test("uses the India midnight boundary", () => {
    expect(istDateRange("2026-10-12")).toEqual({ from: "2026-10-11T18:30:00.000Z", to: "2026-10-12T18:30:00.000Z" });
  });

  test("rejects invalid and reversed dates", () => {
    expect(() => istDateRange("2026-02-30")).toThrow();
    expect(() => istDateRange("2026-10-13", "2026-10-12")).toThrow();
  });
});
