import { describe, expect, test } from "vitest";
import {
  copyRightEyeToLeft,
  formatAxis,
  formatRxValue,
  validatePrescription,
  type PrescriptionInput
} from "./rx";

const validRx: PrescriptionInput = {
  rx_date: "2026-10-12",
  r_sph: 1.25,
  r_cyl: -0.5,
  r_axis: 90,
  r_add: 0,
  l_sph: 1,
  l_cyl: 0,
  l_axis: null,
  l_add: 0,
  pd_total: 62,
  r_pd: null,
  l_pd: null,
  r_prism: null,
  r_base: null,
  l_prism: null,
  l_base: null,
  r_va: null,
  l_va: null,
  purpose: "Distance",
  doctor_name: null,
  notes: null
};

describe("prescription validation", () => {
  test("accepts valid quarter-step values and zero CYL without AXIS", () => {
    expect(validatePrescription(validRx)).toEqual({});
  });

  test("requires AXIS when CYL is not zero", () => {
    const errors = validatePrescription({ ...validRx, r_axis: null });
    expect(errors.r_axis).toContain("required");
  });

  test("rejects out-of-range and non-quarter values", () => {
    const errors = validatePrescription({ ...validRx, r_sph: 20.25, l_cyl: 0.1 });
    expect(errors.r_sph).toContain("between");
    expect(errors.l_cyl).toContain("0.25");
  });

  test("checks AXIS, ADD, and PD edge cases", () => {
    const errors = validatePrescription({ ...validRx, r_axis: 180.5, l_add: 4.25, pd_total: 81 });
    expect(errors.r_axis).toContain("whole number");
    expect(errors.l_add).toContain("between");
    expect(errors.pd_total).toContain("20 and 80");
  });
});

describe("prescription formatting and copying", () => {
  test("formats signed values and blank axes", () => {
    expect(formatRxValue(1.25)).toBe("+1.25");
    expect(formatRxValue(-0.75)).toBe("−0.75");
    expect(formatRxValue(0, "PL")).toBe("PL");
    expect(formatAxis(null)).toBe("—");
  });

  test("copies the right eye fields to the left eye", () => {
    const copied = copyRightEyeToLeft(validRx);
    expect(copied.l_sph).toBe(validRx.r_sph);
    expect(copied.l_cyl).toBe(validRx.r_cyl);
    expect(copied.l_axis).toBe(validRx.r_axis);
    expect(copied.l_pd).toBe(validRx.r_pd);
    expect(copied.l_va).toBe(validRx.r_va);
  });
});
