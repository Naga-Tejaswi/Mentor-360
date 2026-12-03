import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateAttendanceMetrics,
  parseAttendanceDate,
  parseAttendancePagination,
} from "./attendanceDashboard.js";

test("calculates attendance totals and percentage without inventing a threshold", () => {
  assert.deepEqual(calculateAttendanceMetrics({
    totalClasses: 0,
    attendedClasses: 0,
    thresholdPercentage: null,
  }), {
    totalClasses: 0,
    attendedClasses: 0,
    absentClasses: 0,
    percentage: null,
    thresholdPercentage: null,
    eligibilityStatus: "no_records",
    additionalClassesRequired: null,
  });
  assert.deepEqual(calculateAttendanceMetrics({
    totalClasses: 8,
    attendedClasses: 6,
    thresholdPercentage: null,
  }), {
    totalClasses: 8,
    attendedClasses: 6,
    absentClasses: 2,
    percentage: 75,
    thresholdPercentage: null,
    eligibilityStatus: "unconfigured",
    additionalClassesRequired: null,
  });
});

test("evaluates configured eligibility and calculates future classes without promising schedules", () => {
  const shortage = calculateAttendanceMetrics({
    totalClasses: 10,
    attendedClasses: 6,
    thresholdPercentage: 75,
  });
  assert.equal(shortage.eligibilityStatus, "shortage");
  assert.equal(shortage.additionalClassesRequired, 6);

  const eligible = calculateAttendanceMetrics({
    totalClasses: 4,
    attendedClasses: 4,
    thresholdPercentage: 75,
  });
  assert.equal(eligible.eligibilityStatus, "eligible");
  assert.equal(eligible.additionalClassesRequired, 0);

  const strictTarget = calculateAttendanceMetrics({
    totalClasses: 4,
    attendedClasses: 3,
    thresholdPercentage: 100,
  });
  assert.equal(strictTarget.eligibilityStatus, "shortage");
  assert.equal(strictTarget.additionalClassesRequired, null);

  const roundedDisplayBoundary = calculateAttendanceMetrics({
    totalClasses: 3,
    attendedClasses: 2,
    thresholdPercentage: 66.67,
  });
  assert.equal(roundedDisplayBoundary.percentage, 66.67);
  assert.equal(roundedDisplayBoundary.eligibilityStatus, "shortage");
  assert.equal(roundedDisplayBoundary.additionalClassesRequired, 1);
});

test("validates date and pagination filters", () => {
  assert.equal(parseAttendanceDate("2026-02-28").toISOString(), "2026-02-28T00:00:00.000Z");
  assert.equal(parseAttendanceDate("2026-02-30"), null);
  assert.equal(parseAttendanceDate("2026/02/28"), null);
  assert.deepEqual(parseAttendancePagination({}), { page: 1, pageSize: 20 });
  assert.deepEqual(parseAttendancePagination({ page: "3", pageSize: "50" }), { page: 3, pageSize: 50 });
  assert.match(parseAttendancePagination({ page: "0" }).error, /positive integer/);
  assert.match(parseAttendancePagination({ pageSize: "101" }).error, /between 1 and 100/);
});
