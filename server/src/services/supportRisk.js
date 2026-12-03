import AcademicRecord from "../models/AcademicRecord.js";
import AcademicSettings from "../models/AcademicSettings.js";
import AttendanceRecord from "../models/AttendanceRecord.js";
import SemesterResult from "../models/SemesterResult.js";
import StudentAcademicSummary from "../models/StudentAcademicSummary.js";
import SupportRiskAssessment from "../models/SupportRiskAssessment.js";

export const DEFAULT_SUPPORT_RISK_RULES = Object.freeze({
  attendance: [
    { min: 85, points: 0 },
    { min: 75, points: 10 },
    { min: 60, points: 25 },
    { min: 0, points: 40 },
  ],
  internalAssessment: [
    { min: 70, points: 0 },
    { min: 50, points: 10 },
    { min: 35, points: 20 },
    { min: 0, points: 30 },
  ],
  assignment: [
    { min: 80, points: 0 },
    { min: 50, points: 10 },
    { min: 0, points: 15 },
  ],
  backlog: [
    { min: 2, points: 10 },
    { min: 1, points: 5 },
    { min: 0, points: 0 },
  ],
});

const componentDetails = {
  attendance: {
    label: "Attendance",
    metric: "attendancePercentage",
    unit: "%",
    whyItMatters: "Attendance is one recorded indicator used to decide whether a supportive check-in may be useful.",
    missingReason: "No usable attendance percentage can be calculated from the recorded class sessions.",
    correctionRoles: "Admin, Principal, the department HOD, or the student's assigned mentor",
    suggestions: [
      "Review attendance records with the student and correct any inaccuracies.",
      "Schedule a mentoring check-in to understand attendance barriers.",
    ],
    steadySuggestion: "Continue periodic attendance check-ins.",
  },
  internalAssessment: {
    label: "Internal assessment",
    metric: "internalAssessmentPercentage",
    unit: "%",
    whyItMatters: "Recorded internal marks are compared with their recorded maximum marks across available academic records.",
    missingReason: "Internal marks or their maximum marks are missing or incomplete in the academic records.",
    correctionRoles: "Admin, Principal, or the department HOD",
    suggestions: [
      "Review subject-wise marks with the student and correct inaccurate records.",
      "Agree on an academic guidance plan with practical next steps.",
    ],
    steadySuggestion: "Continue academic progress check-ins.",
  },
  assignment: {
    label: "Assignment completion",
    metric: "assignmentCompletionPercentage",
    unit: "%",
    whyItMatters: "Completion is calculated only from assignment totals recorded with the student's academic records.",
    missingReason: "Assignment totals or completion counts are missing or incomplete in the academic records.",
    correctionRoles: "Admin, Principal, or the department HOD",
    suggestions: [
      "Review missing assignments and help plan manageable completion dates.",
      "Check whether the student needs subject or time-management support.",
    ],
    steadySuggestion: "Continue checking assignment progress.",
  },
  backlog: {
    label: "Backlogs",
    metric: "backlogCount",
    unit: "",
    whyItMatters: "Recorded backlog information helps staff and students plan subject-specific academic support.",
    missingReason: "No verified backlog count or complete set of subject backlog flags is available.",
    correctionRoles: "Admin, Principal, or the department HOD",
    suggestions: [
      "Review backlog details and connect the student with appropriate academic support.",
      "Schedule a follow-up to track the agreed recovery plan.",
    ],
    steadySuggestion: "Continue periodic academic check-ins.",
  },
};

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function validateRules(rules) {
  for (const component of Object.keys(componentDetails)) {
    const componentRules = rules[component];
    if (!Array.isArray(componentRules) || componentRules.length === 0) {
      throw new TypeError(`Support-risk rules for ${component} must be a non-empty array.`);
    }
    let previousMinimum = Infinity;
    for (const rule of componentRules) {
      if (!isFiniteNumber(rule.min) || !isFiniteNumber(rule.points) ||
        rule.points < 0 || rule.min < 0 ||
        (component !== "backlog" && rule.min > 100) ||
        (component === "backlog" && !Number.isInteger(rule.min))) {
        throw new TypeError(`Support-risk rules for ${component} contain an invalid threshold or point value.`);
      }
      if (rule.min >= previousMinimum) {
        throw new TypeError(`Support-risk thresholds for ${component} must be strictly descending.`);
      }
      previousMinimum = rule.min;
    }
    if (componentRules.at(-1).min !== 0) {
      throw new TypeError(`Support-risk rules for ${component} must include a zero minimum threshold.`);
    }
  }
}

export function getSupportRiskRules(environment = process.env) {
  let overrides = {};
  if (environment.SUPPORT_RISK_RULES_JSON) {
    try {
      overrides = JSON.parse(environment.SUPPORT_RISK_RULES_JSON);
    } catch (error) {
      throw new Error("SUPPORT_RISK_RULES_JSON must contain valid JSON.", { cause: error });
    }
    if (!overrides || typeof overrides !== "object" || Array.isArray(overrides)) {
      throw new TypeError("SUPPORT_RISK_RULES_JSON must contain an object.");
    }
    const unknownRule = Object.keys(overrides).find(
      (key) => !Object.hasOwn(DEFAULT_SUPPORT_RISK_RULES, key),
    );
    if (unknownRule) throw new TypeError(`Unknown support-risk rule: ${unknownRule}.`);
  }
  const rules = Object.fromEntries(
    Object.keys(DEFAULT_SUPPORT_RISK_RULES).map((component) => [
      component,
      overrides[component] ?? DEFAULT_SUPPORT_RISK_RULES[component],
    ]),
  );
  validateRules(rules);
  const version = environment.SUPPORT_RISK_RULE_VERSION ?? "phase8-v1";
  if (typeof version !== "string" || !version.trim() || version.length > 40) {
    throw new TypeError("SUPPORT_RISK_RULE_VERSION must be a non-empty string of at most 40 characters.");
  }
  return { ...rules, version: version.trim() };
}

function validateMetrics(metrics) {
  for (const [component, details] of Object.entries(componentDetails)) {
    const value = metrics[details.metric];
    if (value == null) continue;
    if (!isFiniteNumber(value)) {
      throw new TypeError(`${details.metric} must be a finite number or null.`);
    }
    if (component === "backlog") {
      if (!Number.isInteger(value) || value < 0) {
        throw new RangeError("backlogCount must be a non-negative integer.");
      }
    } else if (value < 0 || value > 100) {
      throw new RangeError(`${details.metric} must be between 0 and 100.`);
    }
  }
}

function pointsFor(value, rules) {
  return rules.find((rule) => value >= rule.min)?.points;
}

function categoryFor(score) {
  if (score <= 20) return "Low Support Need";
  if (score <= 45) return "Moderate Support Need";
  if (score <= 70) return "High Support Need";
  return "Very High Support Need";
}

export function calculateSupportRisk(metrics, rules = getSupportRiskRules()) {
  validateMetrics(metrics);
  validateRules(rules);

  const factors = Object.entries(componentDetails).map(([component, details]) => {
    const value = metrics[details.metric] ?? null;
    const points = value == null ? null : pointsFor(value, rules[component]);
    const dataStatus = value == null
      ? metrics.sourceDetails?.[component]?.dataStatus ?? "missing"
      : metrics.sourceDetails?.[component]?.dataStatus ?? "available";
    return {
      component,
      label: details.label,
      value,
      unit: details.unit,
      points,
      maximumPoints: Math.max(...rules[component].map((rule) => rule.points)),
      thresholds: rules[component].map((rule) => ({
        minimum: rule.min,
        points: rule.points,
      })),
      dataStatus,
      details: metrics.sourceDetails?.[component]?.details ?? {},
      whyItMatters: details.whyItMatters,
      missingReason: details.missingReason,
      correctionRoles: details.correctionRoles,
      explanation: value == null
        ? dataStatus === "incomplete"
          ? "Some source records exist, but required fields are incomplete or inconsistent; this factor has not been scored."
          : "Required source data is not available; this factor has not been scored."
        : `${details.label}: ${value}${details.unit} contributes ${points} support-risk points.`,
      suggestions: value == null || points > 0
        ? [...details.suggestions]
        : [details.steadySuggestion],
    };
  });
  const missingComponents = factors
    .filter((factor) => factor.value == null)
    .map((factor) => factor.component);
  const maximumScore = maximumAssessmentScore(rules);
  const completeness = getCompleteness(factors);
  if (missingComponents.length) {
    return {
      score: null,
      maximumScore,
      category: "Insufficient Data",
      status: "insufficient",
      contributingFactors: factors,
      missingComponents,
      incompleteComponents: factors
        .filter((factor) => factor.dataStatus === "incomplete")
        .map((factor) => factor.component),
      completeness,
      calculatedAt: new Date(),
      ruleVersion: rules.version ?? "phase8-v1",
    };
  }

  const score = Math.min(100, factors.reduce((total, factor) => total + factor.points, 0));
  return {
    score,
    maximumScore,
    category: categoryFor(score),
    status: "available",
    contributingFactors: factors,
    missingComponents: [],
    incompleteComponents: [],
    completeness,
    calculatedAt: new Date(),
    ruleVersion: rules.version ?? "phase8-v1",
  };
}

function maximumAssessmentScore(rules) {
  return Math.min(
    100,
    Object.keys(componentDetails).reduce(
      (total, component) =>
        total + Math.max(...rules[component].map((rule) => rule.points)),
      0,
    ),
  );
}

function getCompleteness(factors) {
  const available = factors.filter((factor) => factor.dataStatus === "available").length;
  return {
    availableFactors: available,
    totalFactors: factors.length,
    percentage: Math.round((available / factors.length) * 100),
  };
}

function idOf(value) {
  return value?._id?.toString?.() ?? value?.toString?.() ?? null;
}

function safeSubject(subject) {
  const populated = subject && typeof subject === "object" ? subject : null;
  return {
    code: populated?.code ?? null,
    name: populated?.name ?? null,
  };
}

function subjectLabel(subject) {
  const { code, name } = safeSubject(subject);
  return code && name ? `${code} · ${name}` : code ?? name ?? "Subject details unavailable";
}

function buildAcademicRecordDetails(records, fields) {
  return records.map((record) => ({
    subject: safeSubject(record.subject),
    subjectLabel: subjectLabel(record.subject),
    semester: record.semester ?? null,
    ...fields(record),
  }));
}

function validMarkRecord(record) {
  return isFiniteNumber(record.internalMarks) &&
    isFiniteNumber(record.maxMarks) &&
    record.maxMarks > 0 &&
    record.internalMarks >= 0 &&
    record.internalMarks <= record.maxMarks;
}

function validAttendanceRecord(record) {
  return typeof record.attended === "boolean" &&
    record.sessionDate != null &&
    Number.isFinite(new Date(record.sessionDate).getTime());
}

function validAssignmentRecord(record) {
  return Number.isInteger(record.assignmentsCompleted) &&
    Number.isInteger(record.assignmentsTotal) &&
    record.assignmentsTotal > 0 &&
    record.assignmentsCompleted >= 0 &&
    record.assignmentsCompleted <= record.assignmentsTotal;
}

export async function collectSupportRiskData(studentId, models = {}) {
  const Attendance = models.AttendanceRecord ?? AttendanceRecord;
  const Academic = models.AcademicRecord ?? AcademicRecord;
  const Semester = models.SemesterResult ?? SemesterResult;
  const Summary = models.StudentAcademicSummary ?? StudentAcademicSummary;
  const Settings = models.AcademicSettings ?? AcademicSettings;
  let attendanceQuery = Attendance.find({ student: studentId })
    .select("attended subject sessionDate");
  let academicQuery = Academic.find({ student: studentId })
    .select("subject semester internalMarks maxMarks assignmentsCompleted assignmentsTotal backlog");
  if (typeof attendanceQuery.populate === "function") {
    attendanceQuery = attendanceQuery.populate("subject", "code name");
  }
  if (typeof academicQuery.populate === "function") {
    academicQuery = academicQuery.populate("subject", "code name");
  }
  const [attendance, academicRecords, academicSummary, academicSettings, semesterResults] = await Promise.all([
    attendanceQuery,
    academicQuery,
    Summary.findOne({ student: studentId }).select("backlogCount"),
    Settings.findOne().sort({ updatedAt: -1 })
      .select("minimumAttendancePercentage academicYear semester")
      .lean(),
    Semester.find({ student: studentId })
      .select("academicYear semester percentage result updatedAt")
      .sort({ academicYear: 1, semester: 1 }),
  ]);

  const validAttendance = attendance.filter(validAttendanceRecord);
  const invalidAttendanceCount = attendance.length - validAttendance.length;
  const completeAttendance = attendance.length > 0 && invalidAttendanceCount === 0;
  const attendedCount = validAttendance.filter((record) => record.attended).length;
  const attendancePercentage = completeAttendance
    ? Math.round((attendedCount / attendance.length) * 10000) / 100
    : null;
  const validAttendanceDates = validAttendance
    .map((record) => new Date(record.sessionDate))
    .filter((date) => Number.isFinite(date.getTime()));
  const attendanceDateRange = validAttendanceDates.reduce(
    (range, date) => ({
      start: !range.start || date < range.start ? date : range.start,
      end: !range.end || date > range.end ? date : range.end,
    }),
    { start: null, end: null },
  );
  const attendanceBySubject = new Map();
  for (const record of validAttendance) {
    const subjectId = idOf(record.subject);
    if (!subjectId) continue;
    const current = attendanceBySubject.get(subjectId) ?? {
      ...safeSubject(record.subject),
      totalSessions: 0,
      attendedSessions: 0,
    };
    current.totalSessions += 1;
    if (record.attended) current.attendedSessions += 1;
    attendanceBySubject.set(subjectId, current);
  }

  const validMarkRecords = academicRecords.filter(validMarkRecord);
  const invalidMarkRecords = academicRecords.filter((record) => !validMarkRecord(record));
  const completeMarks = academicRecords.length > 0 && invalidMarkRecords.length === 0;
  const validAssignmentRecords = academicRecords.filter(validAssignmentRecord);
  const invalidAssignmentRecords = academicRecords.filter(
    (record) => !validAssignmentRecord(record),
  );
  const completeAssignments = academicRecords.length > 0 &&
    invalidAssignmentRecords.length === 0;
  const totalMarks = completeMarks
    ? academicRecords.reduce((total, record) => total + record.internalMarks, 0)
    : null;
  const maximumMarks = completeMarks
    ? academicRecords.reduce((total, record) => total + record.maxMarks, 0)
    : null;
  const semesterMarkTotals = new Map();
  for (const record of validMarkRecords) {
    if (!Number.isInteger(record.semester)) continue;
    const semester = semesterMarkTotals.get(record.semester) ?? { marks: 0, maximum: 0 };
    semester.marks += record.internalMarks;
    semester.maximum += record.maxMarks;
    semesterMarkTotals.set(record.semester, semester);
  }
  const semesterTrend = completeMarks
    ? [...semesterMarkTotals.entries()]
      .sort(([left], [right]) => left - right)
      .map(([semester, totals]) => ({
        semester,
        percentage: Math.round((totals.marks / totals.maximum) * 10000) / 100,
      }))
    : [];
  const recordedSemesterResults = semesterResults.map((result) => ({
    academicYear: result.academicYear ?? null,
    semester: result.semester ?? null,
    percentage: isFiniteNumber(result.percentage) &&
      result.percentage >= 0 && result.percentage <= 100
      ? result.percentage
      : null,
    result: typeof result.result === "string" ? result.result : null,
    updatedAt: result.updatedAt ?? null,
  }));
  const semesterResultTrend = recordedSemesterResults
    .filter((result) => result.percentage != null)
    .map(({ academicYear, semester, percentage }) => ({
      academicYear,
      semester,
      percentage,
    }));
  const assignmentsCompleted = completeAssignments
    ? academicRecords.reduce((total, record) => total + record.assignmentsCompleted, 0)
    : null;
  const assignmentsTotal = completeAssignments
    ? academicRecords.reduce((total, record) => total + record.assignmentsTotal, 0)
    : null;
  const validSummaryBacklog = Number.isInteger(academicSummary?.backlogCount) &&
    academicSummary.backlogCount >= 0;
  const completeBacklogFlags = academicRecords.length > 0 &&
    academicRecords.every((record) => typeof record.backlog === "boolean");
  const invalidSummaryBacklog = academicSummary?.backlogCount != null &&
    !validSummaryBacklog;
  const derivedBacklogCount = completeBacklogFlags
    ? academicRecords.filter((record) => record.backlog).length
    : null;
  const backlogConflict = validSummaryBacklog && completeBacklogFlags &&
    academicSummary.backlogCount !== derivedBacklogCount;
  const backlogCount = backlogConflict || invalidSummaryBacklog
    ? null
    : validSummaryBacklog
      ? academicSummary.backlogCount
      : derivedBacklogCount;
  const backlogSource = backlogConflict || invalidSummaryBacklog
    ? null
    : validSummaryBacklog
      ? "studentAcademicSummary"
      : completeBacklogFlags ? "academicRecords" : null;
  const backlogBySemester = new Map();
  for (const record of academicRecords.filter((item) => item.backlog === true)) {
    const semester = record.semester ?? null;
    const key = semester == null ? "unknown" : String(semester);
    const current = backlogBySemester.get(key) ?? { semester, subjects: [] };
    current.subjects.push(subjectLabel(record.subject));
    backlogBySemester.set(key, current);
  }
  const configuredAttendanceMinimum = isFiniteNumber(
    academicSettings?.minimumAttendancePercentage,
  ) && academicSettings.minimumAttendancePercentage >= 1 &&
    academicSettings.minimumAttendancePercentage <= 100
    ? academicSettings.minimumAttendancePercentage
    : null;

  const sourceDetails = {
    attendance: {
      dataStatus: attendance.length === 0
        ? "missing"
        : completeAttendance ? "available" : "incomplete",
      details: {
        recordCount: attendance.length,
        validRecordCount: validAttendance.length,
        incompleteRecordCount: invalidAttendanceCount,
        attendedCount,
        absentCount: validAttendance.length - attendedCount,
        subjectCount: attendanceBySubject.size,
        unlinkedSubjectRecordCount: validAttendance.filter((record) => !idOf(record.subject)).length,
        periodStart: attendanceDateRange.start,
        periodEnd: attendanceDateRange.end,
        subjects: [...attendanceBySubject.values()],
        minimumAttendancePercentage: configuredAttendanceMinimum,
        academicYear: academicSettings?.academicYear ?? null,
        semester: academicSettings?.semester ?? null,
      },
    },
    internalAssessment: {
      dataStatus: academicRecords.length === 0
        ? "missing"
        : completeMarks ? "available" : "incomplete",
      details: {
        recordCount: academicRecords.length,
        completeRecordCount: validMarkRecords.length,
        incompleteRecordCount: invalidMarkRecords.length,
        missingFields: invalidMarkRecords.map((record) => ({
          subject: subjectLabel(record.subject),
          semester: record.semester ?? null,
          fields: [
            ...(isFiniteNumber(record.internalMarks) && record.internalMarks >= 0
              ? [] : ["internalMarks"]),
            ...(isFiniteNumber(record.maxMarks) && record.maxMarks > 0 ? [] : ["maxMarks"]),
            ...(isFiniteNumber(record.internalMarks) && isFiniteNumber(record.maxMarks) &&
              record.maxMarks > 0 && record.internalMarks > record.maxMarks
              ? ["internalMarks exceed maxMarks"]
              : []),
          ],
        })),
        semesters: [...new Set(
          academicRecords.map((record) => record.semester).filter(Number.isInteger),
        )].sort((left, right) => left - right),
        semesterTrend,
        semesterResults: recordedSemesterResults,
        semesterResultTrend,
        subjects: buildAcademicRecordDetails(academicRecords, (record) => ({
          internalMarks: isFiniteNumber(record.internalMarks) ? record.internalMarks : null,
          maximumMarks: isFiniteNumber(record.maxMarks) ? record.maxMarks : null,
          percentage: validMarkRecord(record)
            ? Math.round((record.internalMarks / record.maxMarks) * 10000) / 100
            : null,
        })),
      },
    },
    assignment: {
      dataStatus: academicRecords.length === 0
        ? "missing"
        : completeAssignments ? "available" : "incomplete",
      details: {
        recordCount: academicRecords.length,
        completeRecordCount: validAssignmentRecords.length,
        incompleteRecordCount: invalidAssignmentRecords.length,
        completed: assignmentsCompleted,
        total: assignmentsTotal,
        pending: assignmentsTotal == null || assignmentsCompleted == null
          ? null
          : assignmentsTotal - assignmentsCompleted,
        dueDateTrackingAvailable: false,
        missingFields: invalidAssignmentRecords.map((record) => ({
          subject: subjectLabel(record.subject),
          semester: record.semester ?? null,
          fields: [
            ...(Number.isInteger(record.assignmentsCompleted) && record.assignmentsCompleted >= 0
              ? [] : ["assignmentsCompleted"]),
            ...(Number.isInteger(record.assignmentsTotal) && record.assignmentsTotal > 0
              ? []
              : ["assignmentsTotal"]),
            ...(Number.isInteger(record.assignmentsCompleted) &&
              Number.isInteger(record.assignmentsTotal) &&
              record.assignmentsCompleted > record.assignmentsTotal
              ? ["assignmentsCompleted exceeds assignmentsTotal"]
              : []),
          ],
        })),
        subjects: buildAcademicRecordDetails(academicRecords, (record) => ({
          assignmentsCompleted: Number.isInteger(record.assignmentsCompleted)
            ? record.assignmentsCompleted
            : null,
          assignmentsTotal: Number.isInteger(record.assignmentsTotal)
            ? record.assignmentsTotal
            : null,
          pending: Number.isInteger(record.assignmentsCompleted) &&
            Number.isInteger(record.assignmentsTotal) &&
            record.assignmentsTotal >= record.assignmentsCompleted
            ? record.assignmentsTotal - record.assignmentsCompleted
            : null,
        })),
      },
    },
    backlog: {
      dataStatus: backlogConflict || invalidSummaryBacklog
        ? "incomplete"
        : backlogCount == null ? "missing" : "available",
      details: {
        source: backlogSource,
        summaryCount: validSummaryBacklog ? academicSummary.backlogCount : null,
        derivedCount: derivedBacklogCount,
        recordCount: academicRecords.length,
        completeRecordFlags: completeBacklogFlags,
        conflict: backlogConflict,
        affectedBySemester: [...backlogBySemester.values()],
      },
    },
  };
  const metrics = {
    attendancePercentage,
    internalAssessmentPercentage: completeMarks && maximumMarks > 0
      ? Math.round((totalMarks / maximumMarks) * 10000) / 100
      : null,
    assignmentCompletionPercentage: completeAssignments && assignmentsTotal > 0
      ? Math.round((assignmentsCompleted / assignmentsTotal) * 10000) / 100
      : null,
    backlogCount,
  };

  return { metrics, sourceDetails };
}

export async function collectSupportRiskMetrics(studentId, models = {}) {
  return (await collectSupportRiskData(studentId, models)).metrics;
}

export async function recalculateSupportRiskAssessment(
  student,
  models = {},
  rules = getSupportRiskRules(),
) {
  const Assessment = models.SupportRiskAssessment ?? SupportRiskAssessment;
  const studentId = student?._id ?? student;
  const { metrics, sourceDetails } = await collectSupportRiskData(studentId, models);
  const calculated = calculateSupportRisk({ ...metrics, sourceDetails }, rules);
  try {
    return await Assessment.findOneAndUpdate(
      { student: studentId },
      { $set: { ...calculated, student: studentId } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    return Assessment.findOneAndUpdate(
      { student: studentId },
      { $set: { ...calculated, student: studentId } },
      { new: true, runValidators: true },
    );
  }
}

export function safeSupportRiskAssessment(assessment) {
  if (!assessment) return null;
  return {
    score: assessment.score ?? null,
    maximumScore: assessment.maximumScore ?? null,
    category: assessment.category,
    status: assessment.status,
    completeness: assessment.completeness ?? null,
    contributingFactors: assessment.contributingFactors.map((factor) => ({
      component: factor.component,
      label: factor.label,
      value: factor.value ?? null,
      unit: factor.unit,
      points: factor.points ?? null,
      maximumPoints: factor.maximumPoints ?? null,
      thresholds: factor.thresholds ?? [],
      dataStatus: factor.dataStatus ?? (factor.value == null ? "missing" : "available"),
      details: factor.details ?? {},
      whyItMatters: factor.whyItMatters ?? "",
      missingReason: factor.missingReason ?? "",
      correctionRoles: factor.correctionRoles ?? "",
      explanation: factor.explanation,
      suggestions: factor.suggestions,
    })),
    missingComponents: assessment.missingComponents ?? [],
    incompleteComponents: assessment.incompleteComponents ?? [],
    calculatedAt: assessment.calculatedAt,
    ruleVersion: assessment.ruleVersion,
  };
}
