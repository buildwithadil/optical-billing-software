import { assertNonNegativePaise } from "./money";

export interface UpiLinkInput {
  vpa: string;
  name: string;
  amountPaise: number;
  note: string;
}

export function buildUpiLink(input: UpiLinkInput): string {
  const vpa = input.vpa.trim();
  const name = input.name.trim();
  const note = input.note.trim();
  if (!vpa) throw new Error("UPI ID is required");
  if (!name) throw new Error("UPI payee name is required");
  assertNonNegativePaise(input.amountPaise, "UPI amount");
  const amount = `${Math.floor(input.amountPaise / 100)}.${String(input.amountPaise % 100).padStart(2, "0")}`;
  const params = new URLSearchParams({
    pa: vpa,
    pn: name,
    am: amount,
    cu: "INR",
    tn: note
  });
  return `upi://pay?${params.toString()}`;
}
