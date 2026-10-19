import { describe, expect, test } from "vitest";
import { canStartSaleSave, restoreSaleDraft, wizardPreviousStep, wizardStepAfterContinue } from "./SaleWizardPage";

const draftWithPayment = {
  id: "00000000-0000-4000-8000-000000000001",
  shop_id: "00000000-0000-4000-8000-000000000002",
  customer: null,
  items: [],
  prescription_id: null,
  prescription: null,
  discount: { type: "amount", amount_paise: 0 },
  delivery_date: null,
  notes: "",
  payment: { mode: "advance", method: "upi", amountText: "1250.00", upiRef: "" }
};

describe("sale wizard navigation draft", () => {
  test("keeps the payment choice and amount through Payment -> Prescription -> Continue -> Payment", () => {
    const restored = restoreSaleDraft(draftWithPayment);
    expect(restored?.payment).toEqual(draftWithPayment.payment);

    const prescription = wizardPreviousStep("payment", true);
    expect(prescription).toBe("prescription");
    expect(wizardStepAfterContinue(prescription!, true)).toBe("payment");
    expect(restored?.payment?.method).toBe("upi");
    expect(restored?.payment?.amountText).toBe("1250.00");
  });

  test("does not treat an already-saving sale as another save attempt", () => {
    expect(canStartSaleSave(true)).toBe(false);
    expect(canStartSaleSave(false)).toBe(true);
  });
});
