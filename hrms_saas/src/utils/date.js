/**
 * Centralized HRMS date & time formatting utilities.
 * Global standard: en-IN locale, Asia/Kolkata (IST) timezone.
 *
 * - UTC timestamps (Z / explicit offset) convert to Asia/Kolkata.
 * - Pure date-only strings (YYYY-MM-DD) are treated as calendar dates and never shifted.
 * - Null, undefined, and invalid values safely return "--" (or "" for input helpers).
 */

export const COMPANY_TIMEZONE = "Asia/Kolkata";
export const COMPANY_LOCALE = "en-IN";

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function normalizeMeridiem(str) {
  return String(str).replace(/\b(am|pm)\b/gi, (m) => m.toUpperCase());
}

/**
 * Parses a Date, timestamp, ISO string, or pure YYYY-MM-DD calendar string safely.
 * Pure YYYY-MM-DD strings are anchored at 12:00:00Z so they never shift across
 * calendar days when formatted in Asia/Kolkata.
 */
export function parseDateSafe(value) {
  if (value === null || value === undefined || value === "") return null;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;

    const match = trimmed.match(DATE_ONLY_REGEX);
    if (match) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      const dt = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
      if (
        dt.getUTCFullYear() !== year ||
        dt.getUTCMonth() !== month - 1 ||
        dt.getUTCDate() !== day
      ) {
        return null;
      }
      return dt;
    }

    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  if (typeof value === "number") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  return null;
}

function formatWithIntl(value, options) {
  const date = parseDateSafe(value);
  if (!date) return "--";
  return new Intl.DateTimeFormat(COMPANY_LOCALE, {
    timeZone: COMPANY_TIMEZONE,
    ...options,
  }).format(date);
}

/**
 * Returns YYYY-MM-DD in Asia/Kolkata timezone (e.g. "2026-12-01").
 */
export function getCompanyLocalDate(dateInput = new Date()) {
  const date = parseDateSafe(dateInput);
  if (!date) return "";

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: COMPANY_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  const d = parts.find((p) => p.type === "day")?.value;
  return y && m && d ? `${y}-${m}-${d}` : "";
}

export function getCompanyWeekRange(dateInput) {
  const monday = parseDateSafe(getCompanyLocalDate(dateInput));
  if (!monday) return { startDate: "", endDate: "" };

  const daysSinceMonday = (monday.getUTCDay() + 6) % 7;
  monday.setUTCDate(monday.getUTCDate() - daysSinceMonday);
  const sunday = new Date(monday);
  sunday.setUTCDate(sunday.getUTCDate() + 6);
  return { startDate: getCompanyLocalDate(monday), endDate: getCompanyLocalDate(sunday) };
}

export function companyDateTimeInputToIso(value) {
  return new Date(`${value}+05:30`).toISOString();
}

/**
 * Alias for HTML <input type="date"> values (YYYY-MM-DD in Asia/Kolkata).
 */
export function formatDateForInput(value) {
  if (value === undefined || value === null || value === "") return "";
  return getCompanyLocalDate(value);
}

/**
 * Full date: "01 December 2026"
 */
export function formatDate(value) {
  return formatWithIntl(value, {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

/**
 * Short date: "01 Dec 2026"
 */
export function formatShortDate(value) {
  return formatWithIntl(value, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * Numeric date: "01/12/2026"
 */
export function formatNumericDate(value) {
  return formatWithIntl(value, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/**
 * Time: "09:00 AM"
 */
export function formatTime(value, options = {}) {
  const formatted = formatWithIntl(value, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    ...options,
  });
  return formatted === "--" ? "--" : normalizeMeridiem(formatted);
}

/**
 * Full datetime: "01 Dec 2026, 09:00 AM"
 */
export function formatDateTime(value) {
  const date = parseDateSafe(value);
  if (!date) return "--";
  return `${formatShortDate(date)}, ${formatTime(date)}`;
}

/**
 * Date with weekday: "Tuesday, 01 December 2026"
 */
export function formatDateWithWeekday(value) {
  return formatWithIntl(value, {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

/**
 * Month and year: "December 2026"
 */
export function formatMonthYear(value) {
  return formatWithIntl(value, {
    month: "long",
    year: "numeric",
  });
}

/**
 * Relative date: "Today" / "Yesterday" / "29 Nov 2026"
 */
export function formatRelativeDate(value, nowInput = new Date()) {
  const targetDate = parseDateSafe(value);
  if (!targetDate) return "--";
  const targetYmd = getCompanyLocalDate(targetDate);
  if (!targetYmd) return "--";

  const todayDate = parseDateSafe(nowInput) || new Date();
  const todayYmd = getCompanyLocalDate(todayDate);
  const yesterdayYmd = getCompanyLocalDate(new Date(todayDate.getTime() - 24 * 60 * 60 * 1000));

  if (targetYmd === todayYmd) return "Today";
  if (targetYmd === yesterdayYmd) return "Yesterday";
  return formatShortDate(value);
}

/**
 * Backward-compatible company date formatter (defaults to "01 Dec 2026",
 * or accepts custom Intl.DateTimeFormatOptions).
 */
export function formatCompanyDate(value, options) {
  if (!options) return formatShortDate(value);
  return formatWithIntl(value, options);
}

/**
 * Backward-compatible company datetime formatter: "01 Dec 2026, 09:00 AM".
 */
export function formatCompanyDateTime(value) {
  return formatDateTime(value);
}

/**
 * Backward-compatible company time formatter: "09:00 AM".
 */
export function formatCompanyTime(value, options = {}) {
  return formatTime(value, options);
}
