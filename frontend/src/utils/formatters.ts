const IST_PARTS_FORMATTER = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

const IST_DATE_FORMATTER = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "long",
  year: "numeric",
});

/**
 * Format a UTC ISO-8601 timestamp into readable India Standard Time.
 * Example: "2026-06-09T10:00:00Z" -> "9 June 2026, 3:30 PM IST"
 */
export function formatIstTimestamp(isoUtc: string): string {
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) {
    return "Unavailable";
  }

  const parts = IST_PARTS_FORMATTER.formatToParts(date);
  const lookup = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";

  const day = lookup("day");
  const month = lookup("month");
  const year = lookup("year");
  const hour = lookup("hour");
  const minute = lookup("minute");
  const dayPeriod = lookup("dayPeriod").toUpperCase();

  return `${day} ${month} ${year}, ${hour}:${minute} ${dayPeriod} IST`;
}

/**
 * Format a UTC ISO-8601 timestamp into a readable India calendar date.
 * Example: "2026-06-12T18:00:00Z" -> "12 June 2026"
 */
export function formatIstDateOnly(isoUtc: string): string {
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) {
    return "Unavailable";
  }
  return IST_DATE_FORMATTER.format(date);
}

/**
 * Format integer paise into Indian Rupee display string.
 * Example: 149900 -> "₹1,499", 84850 -> "₹848.50"
 */
export function formatMoneyPaise(paise: number): string {
  const rupees = paise / 100;
  const hasFraction = paise % 100 !== 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: hasFraction ? 2 : 0,
  }).format(rupees);
}
