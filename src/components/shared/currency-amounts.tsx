import { formatMoney } from "@/lib/utils/format";

export function CurrencyAmounts({ totals }: { totals: Record<string, number> }) {
  const entries = Object.entries(totals).filter(([, amount]) => amount !== 0).sort(([a], [b]) => a.localeCompare(b));
  if (!entries.length) return <>—</>;
  return <span className="flex flex-col gap-0.5">{entries.map(([currency, amount]) => <span key={currency}>{formatMoney(amount, currency)}</span>)}</span>;
}
