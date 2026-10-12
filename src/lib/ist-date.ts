import { BlazeError } from "blazefw";

export interface IstRange {
  from: string;
  to: string;
}

function validDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.getUTCFullYear() === Number(match[1]) && date.getUTCMonth() === Number(match[2]) - 1 && date.getUTCDate() === Number(match[3]);
}

export function istDateRange(fromValue: string, toValue = fromValue): IstRange {
  if (!validDate(fromValue) || !validDate(toValue)) throw new BlazeError(400, "Invalid report date", { code: "INVALID_DATE" });
  const from = new Date(`${fromValue}T00:00:00+05:30`);
  const to = new Date(`${toValue}T00:00:00+05:30`);
  if (from > to) throw new BlazeError(400, "The report date range is invalid", { code: "INVALID_DATE_RANGE" });
  to.setUTCDate(to.getUTCDate() + 1);
  return { from: from.toISOString(), to: to.toISOString() };
}
