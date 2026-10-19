export type CustomerTokenKind = "name" | "phone" | "phone_last4";

export interface CustomerSearchToken {
  token: string;
  kind: CustomerTokenKind;
}

export interface CustomerSearchParts {
  namePrefixes: string[];
  phonePrefixes: string[];
  phoneLast4: string[];
  valid: boolean;
}

const ASCII_ALPHANUMERIC = /[A-Za-z0-9]/u;
const ASCII_ALPHANUMERIC_RUN = /[A-Za-z0-9]+/gu;
const ASCII_LETTER = /[A-Za-z]/gu;
const DIGITS_ONLY = /^\d+$/u;

/** SQL-compatible lowercase name words: ASCII letters/digits separated by anything else. */
export function customerNameTokens(value: string): string[] {
  return value.match(ASCII_ALPHANUMERIC_RUN)?.map((token) => token.toLowerCase()) ?? [];
}

export function customerPhoneDigits(value: string | null | undefined): string {
  return value?.replace(/[^0-9]/gu, "") ?? "";
}

function addToken(tokens: Map<string, CustomerSearchToken>, candidate: CustomerSearchToken): void {
  const existing = tokens.get(candidate.token);
  const priority: Record<CustomerTokenKind, number> = { phone: 0, phone_last4: 1, name: 2 };
  if (!existing || priority[candidate.kind] < priority[existing.kind]) tokens.set(candidate.token, candidate);
}

export function customerSearchTokens(customer: { name: string; phone: string; alt_phone?: string | null }): CustomerSearchToken[] {
  const tokens = new Map<string, CustomerSearchToken>();
  for (const token of customerNameTokens(customer.name)) addToken(tokens, { token, kind: "name" });
  for (const phone of [customer.phone, customer.alt_phone]) {
    const digits = customerPhoneDigits(phone);
    if (!digits) continue;
    addToken(tokens, { token: digits, kind: "phone" });
    if (digits.length >= 4) addToken(tokens, { token: digits.slice(-4), kind: "phone_last4" });
  }
  return [...tokens.values()].sort((left, right) => left.token.localeCompare(right.token) || left.kind.localeCompare(right.kind));
}

export function parseCustomerSearch(value: string): CustomerSearchParts {
  const terms = value.match(ASCII_ALPHANUMERIC_RUN)?.map((term) => term.toLowerCase()) ?? [];
  if (!terms.length) return { namePrefixes: [], phonePrefixes: [], phoneLast4: [], valid: false };

  const namePrefixes: string[] = [];
  const phonePrefixes: string[] = [];
  const phoneLast4: string[] = [];
  const allDigits = terms.every((term) => DIGITS_ONLY.test(term));
  if (allDigits) {
    const digits = terms.join("");
    if (digits.length < 3) return { namePrefixes, phonePrefixes, phoneLast4, valid: false };
    phonePrefixes.push(digits);
    if (digits.length === 4) phoneLast4.push(digits);
    return { namePrefixes, phonePrefixes, phoneLast4, valid: true };
  }

  let letters = 0;
  for (const term of terms) {
    if (DIGITS_ONLY.test(term)) {
      if (term.length >= 3) {
        phonePrefixes.push(term);
        if (term.length === 4) phoneLast4.push(term);
      } else {
        return { namePrefixes, phonePrefixes, phoneLast4, valid: false };
      }
    } else {
      letters += term.match(ASCII_LETTER)?.length ?? 0;
      namePrefixes.push(term);
    }
  }
  return { namePrefixes, phonePrefixes, phoneLast4, valid: letters >= 2 };
}

export function isCustomerSearchToken(value: string): boolean {
  return ASCII_ALPHANUMERIC.test(value);
}
