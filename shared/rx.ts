import { z } from "zod";

export interface PrescriptionInput {
  rx_date: string;
  r_sph: number;
  r_cyl: number;
  r_axis?: number | null;
  r_add: number;
  l_sph: number;
  l_cyl: number;
  l_axis?: number | null;
  l_add: number;
  pd_total?: number | null;
  r_pd?: number | null;
  l_pd?: number | null;
  r_prism?: string | null;
  r_base?: string | null;
  l_prism?: string | null;
  l_base?: string | null;
  r_va?: string | null;
  l_va?: string | null;
  purpose?: string | null;
  doctor_name?: string | null;
  notes?: string | null;
}

export type PrescriptionErrors = Partial<Record<keyof PrescriptionInput | "prescription", string>>;

const optionalNumber = z.number().finite().nullable().optional();
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

export const prescriptionInputSchema = z.object({
  rx_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u, "Use YYYY-MM-DD"),
  r_sph: z.number().finite(),
  r_cyl: z.number().finite(),
  r_axis: optionalNumber,
  r_add: z.number().finite(),
  l_sph: z.number().finite(),
  l_cyl: z.number().finite(),
  l_axis: optionalNumber,
  l_add: z.number().finite(),
  pd_total: optionalNumber,
  r_pd: optionalNumber,
  l_pd: optionalNumber,
  r_prism: optionalText(40),
  r_base: optionalText(40),
  l_prism: optionalText(40),
  l_base: optionalText(40),
  r_va: optionalText(80),
  l_va: optionalText(80),
  purpose: optionalText(120),
  doctor_name: optionalText(160),
  notes: optionalText(2000)
});

const CORE_EYE_FIELDS = [
  ["r_sph", "R SPH", -20, 20],
  ["r_cyl", "R CYL", -10, 10],
  ["r_add", "R ADD", 0, 4],
  ["l_sph", "L SPH", -20, 20],
  ["l_cyl", "L CYL", -10, 10],
  ["l_add", "L ADD", 0, 4]
] as const;

function isQuarterStep(value: number): boolean {
  return Math.abs(value * 4 - Math.round(value * 4)) < 1e-8;
}

function isValidDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!match) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return date.getUTCFullYear() === Number(match[1]) && date.getUTCMonth() + 1 === Number(match[2]) && date.getUTCDate() === Number(match[3]);
}

function addRangeAndStepError(errors: PrescriptionErrors, key: keyof PrescriptionInput, label: string, value: number, min: number, max: number): void {
  if (value < min || value > max) {
    errors[key] = `${label} must be between ${min > 0 ? "+" : ""}${min.toFixed(2)} and +${max.toFixed(2)}`;
  } else if (!isQuarterStep(value)) {
    errors[key] = `${label} must use 0.25 steps`;
  }
}

function validateAxis(errors: PrescriptionErrors, key: "r_axis" | "l_axis", cyl: number, label: string, axis: number | null | undefined): void {
  if (cyl !== 0 && (axis === null || axis === undefined)) {
    errors[key] = `${label} is required when CYL is not zero`;
    return;
  }

  if (axis !== null && axis !== undefined && (!Number.isInteger(axis) || axis < 0 || axis > 180)) {
    errors[key] = `${label} must be a whole number from 0 to 180`;
  }
}

function validatePd(errors: PrescriptionErrors, key: "pd_total" | "r_pd" | "l_pd", value: number | null | undefined, label: string): void {
  if (value !== null && value !== undefined && (value < 20 || value > 80)) {
    errors[key] = `${label} must be between 20 and 80 mm`;
  }
}

export function validatePrescription(input: PrescriptionInput): PrescriptionErrors {
  const errors: PrescriptionErrors = {};

  if (!isValidDate(input.rx_date)) errors.rx_date = "Enter a valid prescription date";

  for (const [key, label, min, max] of CORE_EYE_FIELDS) {
    const value = input[key];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      errors[key] = `${label} is required`;
    } else {
      addRangeAndStepError(errors, key, label, value, min, max);
    }
  }

  validateAxis(errors, "r_axis", input.r_cyl, "R AXIS", input.r_axis);
  validateAxis(errors, "l_axis", input.l_cyl, "L AXIS", input.l_axis);
  validatePd(errors, "pd_total", input.pd_total, "PD");
  validatePd(errors, "r_pd", input.r_pd, "R PD");
  validatePd(errors, "l_pd", input.l_pd, "L PD");

  return errors;
}

export function normalizePrescription(input: PrescriptionInput): PrescriptionInput {
  return {
    ...input,
    r_axis: input.r_cyl === 0 ? null : input.r_axis ?? null,
    l_axis: input.l_cyl === 0 ? null : input.l_axis ?? null
  };
}

export function formatRxValue(value: number | null | undefined, zeroLabel = "0.00"): string {
  if (value === null || value === undefined || value === 0) return zeroLabel;
  return `${value > 0 ? "+" : "−"}${Math.abs(value).toFixed(2)}`;
}

export function formatAxis(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : String(value);
}

export function copyRightEyeToLeft(input: PrescriptionInput): PrescriptionInput {
  return {
    ...input,
    l_sph: input.r_sph,
    l_cyl: input.r_cyl,
    l_axis: input.r_axis,
    l_add: input.r_add,
    l_pd: input.r_pd,
    l_prism: input.r_prism ?? null,
    l_base: input.r_base ?? null,
    l_va: input.r_va ?? null
  };
}
