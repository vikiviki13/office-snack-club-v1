const DEFAULT_TIME_ZONE = "Asia/Kolkata";

function validTimeZone(timeZone: string): string {
  try {
    new Intl.DateTimeFormat("en", { timeZone }).format(0);
    return timeZone;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

/** Returns a stable YYYY-MM-DD key for an instant in the organization's IANA time zone. */
export function dateKeyInTimeZone(instant: Date, timeZone = DEFAULT_TIME_ZONE): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: validTimeZone(timeZone), year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(instant);
  const part = (type: "year" | "month" | "day") => parts.find((p) => p.type === type)?.value ?? "00";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Event dates are stored as organization-local calendar dates, not UTC instants. */
export function classifyEventDate(eventDate: string, now: Date, timeZone = DEFAULT_TIME_ZONE): "upcoming" | "today" | "past" {
  const today = dateKeyInTimeZone(now, timeZone);
  return eventDate < today ? "past" : eventDate > today ? "upcoming" : "today";
}

/** Calendar arithmetic on date-only values; independent of host time zone and DST. */
export function addCalendarDays(dateKey: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match || !Number.isInteger(days)) throw new RangeError("Expected a YYYY-MM-DD date and whole-day offset");
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}
