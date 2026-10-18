import { describe, expect, test, vi } from "vitest";
import { customerPatchSchema, shopPatchSchema } from "../../../shared/schemas";
import { catalogFormSchema, userEditFormSchema } from "./form-schemas";
import { diffFormRows, diffFormValues, firstErrorControl, focusFirstError, issuesToFields, phoneControlValue, trimFormValues } from "./form-validation";

const id = "00000000-0000-4000-8000-000000000001";
const otherId = "00000000-0000-4000-8000-000000000002";

describe("form trimming", () => {
  test("trims nested user text while preserving credentials and image data exactly", () => {
    const source = {
      name: "  Asha Rao  ",
      items: [{ lens_name: "  Blue cut  " }],
      notes: " \nFirst line\nSecond line\n ",
      current_password: " old password ", new_password: " new password ", confirm_password: " new password ",
      setup_token: " token ", logoDataUrl: " data:image/png;base64,YQ== ",
      phone: null, qty: 2, active: false
    };
    expect(trimFormValues(source)).toEqual({
      ...source, name: "Asha Rao", items: [{ lens_name: "Blue cut" }], notes: "First line\nSecond line"
    });
    expect(source.name).toBe("  Asha Rao  ");
    expect(source.items[0].lens_name).toBe("  Blue cut  ");
  });
});

describe("legacy edit PATCH values", () => {
  test("changes bill size without sending legacy-invalid shop fields or defaulting unrelated fields", () => {
    const baseline = { name: "Legacy Shop 123", phone: "old phone", email: "bad", gstin: "old", paper_format: "5X7" };
    const changes = diffFormValues(baseline, { ...baseline, paper_format: "A4" });
    expect(shopPatchSchema.parse(trimFormValues({ id, ...changes }))).toEqual({ id, paper_format: "A4" });
    expect(shopPatchSchema.parse({ id, ...diffFormValues(baseline, { ...baseline }) })).toEqual({ id });
  });

  test("edits a customer note while leaving an invalid name, phone, email and address untouched", () => {
    const baseline = { name: "Old Customer 1", phone: "unknown", email: "bad", address: "x".repeat(251), notes: "x".repeat(501) };
    const values = { ...baseline, notes: "  Call tomorrow  " };
    expect(customerPatchSchema.safeParse(values).success).toBe(false);
    expect(customerPatchSchema.parse(trimFormValues(diffFormValues(baseline, values)))).toEqual({ notes: "Call tomorrow" });
  });

  test("validates changed legacy fields and permits explicitly clearing an invalid optional field", () => {
    const baseline = { name: "Old123", email: "bad" as string | null };
    const invalid = customerPatchSchema.safeParse(diffFormValues(baseline, { ...baseline, name: "New123" }));
    expect(invalid.success).toBe(false);
    if (!invalid.success) expect(Object.keys(issuesToFields(invalid.error.issues))).toEqual(["name"]);
    expect(customerPatchSchema.parse(diffFormValues(baseline, { ...baseline, email: null }))).toEqual({ email: null });
  });

  test("ignores blur-only whitespace changes and edits reverted to their stored values", () => {
    const baseline = { name: "  Old123  ", notes: "Original" };
    expect(diffFormValues(baseline, { name: "Old123", notes: "Original" })).toEqual({});
    expect(customerPatchSchema.parse(trimFormValues(diffFormValues(baseline, { name: "Old123", notes: " Updated " })))).toEqual({ notes: "Updated" });
  });

  test("edits a user role or name without resending an unchanged invalid name or shop assignments", () => {
    const baseline = { name: "User123", role: "shopkeeper", shop_ids: [id] };
    const changes = diffFormValues(baseline, { ...baseline, role: "admin", shop_ids: [] });
    expect(userEditFormSchema.parse({ id, ...changes })).toEqual({ id, role: "admin", shop_ids: [] });
    const nameChanges = diffFormValues(baseline, { ...baseline, name: "Asha Rao", shop_ids: [...baseline.shop_ids] });
    expect(userEditFormSchema.parse({ id, ...nameChanges })).toEqual({ id, name: "Asha Rao" });
    expect(userEditFormSchema.parse({ id })).toEqual({ id });
  });

  test("hides and reorders catalog rows without validating unchanged legacy names", () => {
    const baseline = [
      { id, name: "", active: true, sort_order: 0 },
      { id: otherId, name: "x".repeat(41), active: true, sort_order: 1 }
    ];
    const rows = [{ ...baseline[1], sort_order: 0 }, { ...baseline[0], active: false, sort_order: 1 }];
    const changes = diffFormRows(baseline, rows);
    const parsed = catalogFormSchema.parse({ categories: changes, lens_names: changes });
    expect(parsed.categories).toEqual([{ id: otherId, sort_order: 0 }, { id, active: false, sort_order: 1 }]);
    expect(parsed.lens_names).toEqual(parsed.categories);
    expect(diffFormRows(baseline, baseline)).toEqual([{ id }, { id: otherId }]);
  });

  test("keeps unchanged row positions so a renamed row's error matches its visible input", () => {
    const baseline = [{ id, name: "Legacy", active: true }, { id: otherId, name: "Other", active: true }];
    const result = catalogFormSchema.safeParse({
      categories: diffFormRows(baseline, [baseline[0], { ...baseline[1], name: "X" }]), lens_names: []
    });
    expect(result.success).toBe(false);
    if (!result.success) expect(Object.keys(issuesToFields(result.error.issues))).toEqual(["categories.1.name"]);
  });
});

describe("phone control normalization", () => {
  test.each(["+91 98765-43210", "91-98765 43210", "0-98765 43210", " 98765-43210 "])("normalizes the entire paste before limiting digits: %s", (value) => {
    expect(phoneControlValue(value, 10)).toBe("9876543210");
  });

  test("allows partial edits and local numbers starting with 91", () => {
    expect(phoneControlValue("", 10)).toBe("");
    expect(phoneControlValue("9876", 10)).toBe("9876");
    expect(phoneControlValue("9123456789", 10)).toBe("9123456789");
  });

  test.each(["98765a43210", "+91 call 9876543210", "98765432100", "+1 9876543210", "(98765)43210"])("rejects letters, unsupported punctuation and overflow instead of truncating: %s", (value) => {
    expect(phoneControlValue(value, 10)).toBeNull();
  });
});

function control(name: string, disabled = false, aliases = "") {
  return {
    getAttribute: (attribute: string) => attribute === "name" ? name : attribute === "data-validation-field" ? aliases : null,
    matches: (selector: string) => selector === ":disabled" && disabled
  };
}

describe("first-error focus without a DOM runtime", () => {
  test("chooses visible form order, skips disabled controls and recognizes error aliases", () => {
    const disabled = control("disabled_name", true);
    const category = control("category_id", false, "name category_name");
    const price = control("unit_price_paise");
    expect(firstErrorControl([disabled, category, price], { unit_price_paise: "Invalid price", disabled_name: "Invalid name", category_name: "Choose a category" })).toBe(category);
    expect(firstErrorControl([disabled, category, price], {})).toBeUndefined();
  });

  test("opens a collapsed details group before focusing and scrolling to its first invalid control", () => {
    // Structural stand-ins exercise the focus adapter; no document/window or DOM package is needed.
    const root = { querySelectorAll: vi.fn() };
    const details = { tagName: "DETAILS", open: false, parentElement: root };
    const input = {
      ...control("email"), parentElement: details,
      focus: vi.fn(() => expect(details.open).toBe(true)), scrollIntoView: vi.fn()
    };
    root.querySelectorAll.mockReturnValue([input]);
    focusFirstError(root as unknown as HTMLElement, { email: "Invalid email" });
    expect(input.focus).toHaveBeenCalledOnce();
    expect(input.scrollIntoView).toHaveBeenCalledWith({ block: "nearest", behavior: "smooth" });
    expect(() => focusFirstError(null, { email: "Invalid email" })).not.toThrow();
  });

  test("maps nested and root issues while keeping the first message for each field", () => {
    expect(issuesToFields([
      { path: ["categories", 1, "name"], message: "Enter a name" },
      { path: ["categories", 1, "name"], message: "Another message" },
      { path: [], message: "Unable to save" }
    ])).toEqual({ "categories.1.name": "Enter a name", form: "Unable to save" });
  });
});
