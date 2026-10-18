import { prescriptionInputSchema, type PrescriptionInput } from "./schemas";

// Compatibility exports; schemas.ts is the single source of input rules.
export { prescriptionInputSchema, type PrescriptionInput } from "./schemas";

export type PrescriptionErrors = Partial<Record<keyof PrescriptionInput | "prescription", string>>;

export function validatePrescription(input: PrescriptionInput): PrescriptionErrors {
  const result = prescriptionInputSchema.safeParse(input);
  const errors: PrescriptionErrors = {};
  if (!result.success) {
    for (const issue of result.error.issues) {
      const field = (issue.path[0] ?? "prescription") as keyof PrescriptionErrors;
      errors[field] ??= issue.message;
    }
  }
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
