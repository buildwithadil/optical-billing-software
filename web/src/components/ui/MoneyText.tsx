import { formatINR } from "../../../../shared/money";

export function MoneyText({ paise, className = "" }: { paise: number; className?: string }) {
  return <span className={`tabular-nums ${className}`} data-money>{formatINR(paise)}</span>;
}
