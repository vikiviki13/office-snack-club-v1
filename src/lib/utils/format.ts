const DEFAULT_TZ = "Asia/Kolkata";

export function todayInTz(tz = DEFAULT_TZ): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
}

export function formatMoney(amount: number | string, currency = "INR"): string {
  const n = typeof amount === "string" ? Number(amount) : amount;
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en", {
    style: "currency",
    currency,
    maximumFractionDigits: Number.isInteger(n) ? 0 : 2,
  }).format(n);
}

export function formatDate(value: string | Date, tz = DEFAULT_TZ): string {
  return new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: tz }).format(new Date(value));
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

/** Convert a "datetime-local" value (wall clock in tz) to a UTC ISO string. Works for fixed-offset zones such as IST. */
export function zonedInputToIso(local: string, tz = DEFAULT_TZ): string {
  const asUtc = new Date(local + ":00Z");
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" }).formatToParts(asUtc);
  const off = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = off.match(/GMT([+-])(\d{2}):?(\d{2})?/);
  const minutes = m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : 0;
  return new Date(asUtc.getTime() - minutes * 60_000).toISOString();
}

export function isoToZonedInput(iso: string, tz = DEFAULT_TZ): string {
  const p = new Intl.DateTimeFormat("sv-SE", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  return p.replace(" ", "T");
}

export function csvEscape(v: unknown): string {
  const s = v == null ? "" : String(v);
  // neutralise spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
