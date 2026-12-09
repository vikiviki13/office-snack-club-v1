const DEFAULT_TZ = "Asia/Kolkata";

export function formatMoney(amount: number | string, currency = "INR"): string {
  const n = typeof amount === "string" ? Number(amount) : amount;
  try {
    const locale = currency === "INR" ? "en-IN" : "en";
    // Use the ISO currency's minor-unit rules and include the code so symbols such as $ stay unambiguous.
    const standard = new Intl.NumberFormat(locale, { style: "currency", currency });
    const digits = standard.resolvedOptions().maximumFractionDigits;
    const formatted = Number.isInteger(n)
      ? new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(n)
      : new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: digits }).format(n);
    return `${formatted} ${currency}`;
  } catch {
    return `${String(amount)} ${currency}`;
  }
}

export function formatCurrencyTotals(totals: Record<string, number>): string {
  return Object.entries(totals).filter(([, amount]) => amount !== 0).sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, amount]) => formatMoney(amount, currency)).join(" · ") || "—";
}

export function formatDate(value: string | Date, tz = DEFAULT_TZ): string {
  const dateOnly = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const instant = dateOnly ? new Date(`${value}T12:00:00Z`) : new Date(value);
  // event_date is a calendar date in the org, so formatting it must not shift it to the prior/next day.
  return new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: dateOnly ? "UTC" : tz }).format(instant);
}

export function formatTime(value: string | Date, tz = DEFAULT_TZ): string {
  return new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz }).format(new Date(value)).toUpperCase();
}

export function formatDateTime(value: string | Date, tz = DEFAULT_TZ): string {
  return `${formatDate(value, tz)}, ${formatTime(value, tz)}`;
}

export function timeAgo(value: string | Date, now = new Date()): string {
  const s = Math.round((now.getTime() - new Date(value).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

/** Convert a "datetime-local" wall clock to UTC, resolving the zone's offset on that calendar date. */
export function zonedInputToIso(local: string, tz = DEFAULT_TZ): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!match) throw new RangeError("Expected a local date and time");
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const normalized = new Date(wall);
  if (normalized.getUTCFullYear() !== year || normalized.getUTCMonth() !== month - 1 || normalized.getUTCDate() !== day || hour > 23 || minute > 59) {
    throw new RangeError("Invalid local date and time");
  }
  const formatter = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const wallKey = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}`;
  const offsets = new Set<number>();
  for (let h = -36; h <= 36; h += 6) {
    const probe = new Date(wall + h * 3_600_000);
    const p = Object.fromEntries(formatter.formatToParts(probe).map((x) => [x.type, x.value]));
    const represented = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
    offsets.add(represented - probe.getTime());
  }
  const candidates = [...offsets].map((offset) => wall - offset).filter((ms) => {
    const p = Object.fromEntries(formatter.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}` === wallKey;
  }).sort((a, b) => a - b);
  if (!candidates.length) throw new RangeError("That local time does not exist because of a daylight-saving change");
  // During a fall-back overlap, choose the earlier occurrence consistently.
  return new Date(candidates[0]).toISOString();
}

export function isoToZonedInput(iso: string, tz = DEFAULT_TZ): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

export function csvEscape(v: unknown): string {
  const s = v == null ? "" : String(v);
  // neutralise spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
