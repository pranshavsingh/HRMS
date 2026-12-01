import test from "node:test";
import assert from "node:assert/strict";
import {
  formatDate,
  formatShortDate,
  formatNumericDate,
  formatTime,
  formatDateTime,
  formatDateWithWeekday,
  formatMonthYear,
  formatRelativeDate,
  formatDateForInput,
  formatCompanyDate,
  formatCompanyDateTime,
  formatCompanyTime,
} from "../../../hrms_saas/src/utils/date.js";

test("1. ISO UTC timestamps convert to Asia/Kolkata", () => {
  assert.equal(formatDate("2026-12-01T03:30:00.000Z"), "01 December 2026");
  assert.equal(formatShortDate("2026-12-01T03:30:00.000Z"), "01 Dec 2026");
  assert.equal(formatNumericDate("2026-12-01T03:30:00.000Z"), "01/12/2026");
  assert.equal(formatTime("2026-12-01T03:30:00.000Z"), "09:00 AM");
  assert.equal(formatDateTime("2026-12-01T03:30:00.000Z"), "01 Dec 2026, 09:00 AM");
  assert.equal(formatDateWithWeekday("2026-12-01T03:30:00.000Z"), "Tuesday, 01 December 2026");
  assert.equal(formatMonthYear("2026-12-01T03:30:00.000Z"), "December 2026");

  // Late-night UTC crosses to next calendar day in IST
  assert.equal(formatDate("2026-12-01T20:30:00.000Z"), "02 December 2026");
  assert.equal(formatDateTime("2026-12-01T20:30:00.000Z"), "02 Dec 2026, 02:00 AM");
});

test("2. Explicit IST (+05:30) timestamp conversion", () => {
  assert.equal(formatDate("2026-12-01T09:00:00+05:30"), "01 December 2026");
  assert.equal(formatTime("2026-12-01T09:00:00+05:30"), "09:00 AM");
  assert.equal(formatDateTime("2026-12-01T09:00:00+05:30"), "01 Dec 2026, 09:00 AM");
});

test("3. Date-only values are treated as calendar dates and never shifted", () => {
  assert.equal(formatDate("2026-12-01"), "01 December 2026");
  assert.equal(formatShortDate("2026-12-01"), "01 Dec 2026");
  assert.equal(formatNumericDate("2026-12-01"), "01/12/2026");
  assert.equal(formatDateWithWeekday("2026-12-01"), "Tuesday, 01 December 2026");
  assert.equal(formatMonthYear("2026-12-01"), "December 2026");
  assert.equal(formatDateForInput("2026-12-01"), "2026-12-01");
  assert.equal(formatCompanyDate("2026-12-01"), "01 Dec 2026");
});

test("4. Null, undefined, and empty values return safe fallback", () => {
  for (const val of [null, undefined, ""]) {
    assert.equal(formatDate(val), "--");
    assert.equal(formatShortDate(val), "--");
    assert.equal(formatTime(val), "--");
    assert.equal(formatDateTime(val), "--");
    assert.equal(formatRelativeDate(val), "--");
    assert.equal(formatDateForInput(val), "");
  }
});

test("5. Invalid dates return safe fallback without Invalid Date or raw ISO", () => {
  for (const val of ["not-a-date", "2026-02-30", "2026-13-01", NaN]) {
    assert.equal(formatDate(val), "--");
    assert.equal(formatDateTime(val), "--");
    assert.equal(formatTime(val), "--");
    assert.equal(formatDateForInput(val), "");
  }
});

test("6. Midnight timestamps", () => {
  assert.equal(formatDateTime("2026-12-01T00:00:00.000Z"), "01 Dec 2026, 05:30 AM");
  assert.equal(formatDateTime("2026-11-30T18:30:00.000Z"), "01 Dec 2026, 12:00 AM");
});

test("7. Month-end boundary", () => {
  assert.equal(formatDate("2026-11-30"), "30 November 2026");
  assert.equal(formatDateTime("2026-11-30T20:00:00.000Z"), "01 Dec 2026, 01:30 AM");
});

test("8. Year-end boundary", () => {
  assert.equal(formatDate("2026-12-31"), "31 December 2026");
  assert.equal(formatDateTime("2026-12-31T20:00:00.000Z"), "01 Jan 2027, 01:30 AM");
});

test("9. Leap-year dates", () => {
  assert.equal(formatDate("2024-02-29"), "29 February 2024");
  assert.equal(formatDateTime("2024-02-29T18:30:00.000Z"), "01 Mar 2024, 12:00 AM");
  assert.equal(formatDate("2025-02-29"), "--");
});

test("10. Relative dates and backward-compatible aliases", () => {
  const now = "2026-12-01T10:00:00+05:30";
  assert.equal(formatRelativeDate("2026-12-01T03:30:00.000Z", now), "Today");
  assert.equal(formatRelativeDate("2026-11-30T10:00:00+05:30", now), "Yesterday");
  assert.equal(formatRelativeDate("2026-11-29", now), "29 Nov 2026");
  assert.equal(formatCompanyTime("2026-12-01T03:30:00.000Z"), "09:00 AM");
  assert.equal(formatCompanyDateTime("2026-12-01T03:30:00.000Z"), "01 Dec 2026, 09:00 AM");
});
