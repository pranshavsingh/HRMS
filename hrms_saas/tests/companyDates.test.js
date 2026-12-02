import assert from "node:assert/strict";
import { test } from "node:test";
import { companyDateTimeInputToIso, getCompanyLocalDate, getCompanyWeekRange } from "../src/utils/date.js";

test("weekly roster ranges span exactly Monday through Sunday across month and year boundaries", () => {
  assert.deepEqual(getCompanyWeekRange("2026-12-01"), { startDate: "2026-11-30", endDate: "2026-12-06" });
  assert.deepEqual(getCompanyWeekRange("2027-01-03"), { startDate: "2026-12-28", endDate: "2027-01-03" });
  assert.deepEqual(getCompanyWeekRange("2026-12-06T19:00:00Z"), { startDate: "2026-12-07", endDate: "2026-12-13" });
});

test("holiday publication and leave defaults use the IST calendar", () => {
  assert.equal(companyDateTimeInputToIso("2026-12-02T09:00"), "2026-12-02T03:30:00.000Z");
  assert.equal(getCompanyLocalDate("2026-12-01T20:30:00Z"), "2026-12-02");
});
