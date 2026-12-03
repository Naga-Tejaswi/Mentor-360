export function calculateAttendanceMetrics({ totalClasses, attendedClasses, thresholdPercentage }) {
  if (
    !Number.isInteger(totalClasses) ||
    totalClasses < 0 ||
    !Number.isInteger(attendedClasses) ||
    attendedClasses < 0 ||
    attendedClasses > totalClasses
  ) {
    throw new TypeError("Attendance totals must be valid non-negative integers.");
  }
  if (
    thresholdPercentage !== null &&
    (typeof thresholdPercentage !== "number" ||
      !Number.isFinite(thresholdPercentage) ||
      thresholdPercentage < 1 ||
      thresholdPercentage > 100)
  ) {
    throw new TypeError("Attendance threshold must be between 1 and 100 percent or null.");
  }

  const absentClasses = totalClasses - attendedClasses;
  const percentage = totalClasses === 0
    ? null
    : Math.round((attendedClasses / totalClasses) * 10000) / 100;
  const meetsThreshold = totalClasses > 0 &&
    thresholdPercentage !== null &&
    (attendedClasses / totalClasses) * 100 >= thresholdPercentage;
  let eligibilityStatus = "no_records";
  let additionalClassesRequired = null;
  if (totalClasses > 0) {
    if (thresholdPercentage === null) {
      eligibilityStatus = "unconfigured";
    } else if (meetsThreshold) {
      eligibilityStatus = "eligible";
      additionalClassesRequired = 0;
    } else {
      eligibilityStatus = "shortage";
      if (thresholdPercentage < 100) {
        additionalClassesRequired = Math.ceil(
          (thresholdPercentage * totalClasses / 100 - attendedClasses) /
            (1 - thresholdPercentage / 100),
        );
      }
    }
  }

  return {
    totalClasses,
    attendedClasses,
    absentClasses,
    percentage,
    thresholdPercentage,
    eligibilityStatus,
    additionalClassesRequired,
  };
}

export function parseAttendanceDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value
    ? null
    : date;
}

export function parseAttendancePagination(query) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const pageSize = query.pageSize === undefined ? 20 : Number(query.pageSize);
  if (!Number.isInteger(page) || page < 1 || page > 100000) {
    return { error: "page must be a positive integer." };
  }
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    return { error: "pageSize must be an integer between 1 and 100." };
  }
  return { page, pageSize };
}
