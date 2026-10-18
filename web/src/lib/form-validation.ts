import { normalizePhone } from "../../../shared/schemas";

export type FormErrors = Record<string, string>;

/** Trim user text without changing passwords, tokens, or stored image data. */
export function trimFormValues(value: unknown, key = ""): unknown {
  if (typeof value === "string") return /password|token|logo|data_url/iu.test(key) ? value : value.trim();
  if (Array.isArray(value)) return value.map((item) => trimFormValues(item, key));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, trimFormValues(item, name)]));
  return value;
}

function sameValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((value, index) => sameValue(value, right[index]));
  }
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  const entries = Object.entries(left);
  return entries.length === Object.keys(right).length && entries.every(([key, value]) => Object.hasOwn(right, key) && sameValue(value, (right as Record<string, unknown>)[key]));
}

/** Compare form representations before validating: legacy fields that did not change stay out of PATCH. */
export function diffFormValues<T extends object>(baseline: T, values: T): Partial<T> {
  const previous = trimFormValues(baseline) as T;
  const current = trimFormValues(values) as T;
  const changes: Partial<T> = {};
  for (const key of Object.keys(values) as Array<keyof T>) {
    if (!sameValue(previous[key], current[key])) changes[key] = values[key];
  }
  return changes;
}

/** Keep row positions stable for inline error paths, even when most rows are unchanged. */
export function diffFormRows<T extends { id: string }>(baseline: readonly T[], values: readonly T[]): Array<Partial<T> & { id: string }> {
  const originals = new Map(baseline.map((row) => [row.id, row]));
  return values.map((row) => {
    const original = originals.get(row.id);
    return { ...(original ? diffFormValues(original, row) : row), id: row.id };
  });
}

/** Input affordance only; the shared phone schema still validates the saved mobile number. */
export function phoneControlValue(raw: string, maximum: number): string | null {
  const normalized = normalizePhone(raw);
  return /^\d*$/u.test(normalized) && normalized.length <= maximum ? normalized : null;
}

export function issuesToFields(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): FormErrors {
  const fields: FormErrors = {};
  for (const issue of issues) {
    const name = issue.path.map(String).join(".") || "form";
    fields[name] ??= issue.message;
  }
  return fields;
}

export function firstErrorControl<T extends { getAttribute(name: string): string | null; matches(selector: string): boolean }>(controls: Iterable<T>, errors: FormErrors): T | undefined {
  for (const control of controls) {
    const names = [...(control.getAttribute("data-validation-field")?.split(/\s+/u) ?? []), control.getAttribute("name")];
    if (names.some((name) => name && errors[name]) && !control.matches(":disabled")) return control;
  }
  return undefined;
}

export function focusFirstError(root: HTMLElement | null, errors: FormErrors): void {
  if (!root) return;
  // DOM order, rather than schema order, follows the layout the user sees.
  const control = firstErrorControl(root.querySelectorAll<HTMLElement>("[name], [data-validation-field]"), errors);
  if (!control) return;
  for (let parent = control.parentElement; parent && parent !== root; parent = parent.parentElement) {
    if (parent.tagName === "DETAILS") (parent as HTMLDetailsElement).open = true;
  }
  control.focus();
  control.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
}
