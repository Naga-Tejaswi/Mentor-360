import { Router } from "express";
import mongoose from "mongoose";
import AcademicRecord from "../models/AcademicRecord.js";
import AttendanceRecord from "../models/AttendanceRecord.js";
import AcademicSettings from "../models/AcademicSettings.js";
import AuditLog from "../models/AuditLog.js";
import Department from "../models/Department.js";
import MentorAssignment from "../models/MentorAssignment.js";
import SemesterResult from "../models/SemesterResult.js";
import Student from "../models/Student.js";
import StudentAcademicSummary from "../models/StudentAcademicSummary.js";
import Subject from "../models/Subject.js";
import User from "../models/User.js";
import {
  recalculateSupportRiskAssessment,
  safeSupportRiskAssessment,
} from "../services/supportRisk.js";
import {
  notifyAcademicConcern,
  notifyAttendanceShortage,
} from "../services/notifications.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCsrf } from "../middleware/csrf.js";
import {
  canAccessStudent,
  hasPermission,
  normalizeRole,
} from "../middleware/rbac.js";
import { parseCsv } from "./profiles.js";
import {
  calculateAttendanceMetrics,
  parseAttendancePagination,
} from "../services/attendanceDashboard.js";

const router = Router();
const academicRecordFields = [
  "internalMarks",
  "maxMarks",
  "assignmentMarks",
  "assignmentMaxMarks",
  "assignmentsCompleted",
  "assignmentsTotal",
  "practicalMarks",
  "practicalMaxMarks",
  "backlog",
  "academicRemarks",
  "improvementRecommendations",
  "previousPerformance",
];
const previousPerformanceFields = [
  "internalMarks",
  "maxMarks",
  "assignmentsCompleted",
  "assignmentsTotal",
];

router.use((request, response, next) => {
  const isPhaseFivePath =
    /^\/subjects(?:\/|$)/.test(request.path) ||
    /^\/attendance\/management(?:\/|$)/.test(request.path) ||
    /^\/students\/[^/]+\/(?:360|attendance(?:\/.*)?|academics(?:\/.*)?)$/.test(request.path);
  if (!isPhaseFivePath) return next();
  return requireAuth(request, response, next);
});

function fail(response, status, message, extra = {}) {
  response.status(status).json({ status: "error", message, ...extra });
}

function idOf(value) {
  return value?._id?.toString?.() ?? value?.toString?.() ?? null;
}

function sameId(left, right) {
  return left != null && right != null && idOf(left) === idOf(right);
}

function validObjectId(value) {
  return mongoose.isValidObjectId(value);
}

export function calculateAttendanceSummary(records, thresholdPercentage = null) {
  const conductedSessions = records.length;
  const attendedSessions = records.filter((record) => record.attended === true).length;
  const metrics = calculateAttendanceMetrics({
    totalClasses: conductedSessions,
    attendedClasses: attendedSessions,
    thresholdPercentage,
  });
  return {
    conductedSessions,
    attendedSessions,
    percentage: metrics.percentage,
    missingData: conductedSessions === 0,
    thresholdPercentage,
    belowThreshold: metrics.eligibilityStatus === "shortage",
    eligibilityStatus: metrics.eligibilityStatus,
    additionalClassesRequired: metrics.additionalClassesRequired,
  };
}

export async function resolveStudentProfile(studentId, StudentModel = Student) {
  if (!validObjectId(studentId)) return null;
  const profile = await StudentModel.findById(studentId);
  return profile ?? StudentModel.findOne({ user: studentId });
}

export async function canAccessAcademicStudent(user, student, assignmentModel = MentorAssignment) {
  return canAccessStudent(user, student, assignmentModel);
}

export async function canEditAcademic(user, student, assignmentModel = MentorAssignment) {
  const role = normalizeRole(user.role);
  if (role === "ADMIN") return true;
  if (role === "HOD") {
    return hasPermission(user, "academic:department:manage") &&
      sameId(user.department, student.department);
  }
  return role === "MENTOR" &&
    hasPermission(user, "academic:assigned:manage") &&
    await canAccessStudent(user, student, assignmentModel);
}

export async function canRecordAttendance(user, student, assignmentModel = MentorAssignment) {
  const role = normalizeRole(user.role);
  if (role === "ADMIN") return true;
  if (role === "HOD") {
    return hasPermission(user, "attendance:department:manage") &&
      sameId(user.department, student.department);
  }
  return role === "MENTOR" &&
    hasPermission(user, "attendance:assigned:manage") &&
    await canAccessStudent(user, student, assignmentModel);
}

async function getAuthorizedStudent(request, response) {
  const student = await resolveStudentProfile(request.params.studentId);
  if (!student) {
    fail(response, 404, "Student not found.");
    return null;
  }
  if (!(await canAccessAcademicStudent(request.authUser, student))) {
    fail(response, 403, "You do not have access to this student.");
    return null;
  }
  return student;
}

function safeStudent(student) {
  return {
    id: idOf(student),
    userId: idOf(student.user),
    departmentId: idOf(student.department),
    studentId: student.studentId,
    fullName: student.fullName,
    institutionalEmail: student.institutionalEmail,
    academicYear: student.academicYear,
    semester: student.semester,
    section: student.section,
    enrollmentStatus: student.enrollmentStatus,
    profileInfo: student.profileInfo ?? {},
    status: student.status,
    createdAt: student.createdAt,
    updatedAt: student.updatedAt,
  };
}

function safeSubject(subject) {
  if (!subject) return null;
  return { id: idOf(subject), code: subject.code, name: subject.name };
}

function safeAcademicRecord(record) {
  return {
    id: idOf(record),
    subjectId: idOf(record.subject),
    subject: safeSubject(record.subject),
    semester: record.semester,
    internalMarks: record.internalMarks ?? null,
    maxMarks: record.maxMarks ?? null,
    assignmentMarks: record.assignmentMarks ?? null,
    assignmentMaxMarks: record.assignmentMaxMarks ?? null,
    assignmentsCompleted: record.assignmentsCompleted ?? null,
    assignmentsTotal: record.assignmentsTotal ?? null,
    practicalMarks: record.practicalMarks ?? null,
    practicalMaxMarks: record.practicalMaxMarks ?? null,
    backlog: record.backlog ?? null,
    academicRemarks: record.academicRemarks ?? null,
    improvementRecommendations: record.improvementRecommendations ?? null,
    previousPerformance: record.previousPerformance
      ? Object.fromEntries(
          previousPerformanceFields.map((field) => [
            field,
            record.previousPerformance[field] ?? null,
          ]),
        )
      : null,
  };
}

function safeSemesterResult(result) {
  return {
    id: idOf(result),
    semester: result.semester,
    academicYear: result.academicYear,
    percentage: result.percentage ?? null,
    result: result.result ?? null,
    sgpa: result.sgpa ?? null,
    cgpa: result.cgpa ?? null,
    remarks: result.remarks ?? null,
  };
}

async function academicData(student) {
  const [records, semesterResults, summary] = await Promise.all([
    AcademicRecord.find({ student: student._id })
      .populate("subject", "code name")
      .sort({ semester: 1 }),
    SemesterResult.find({ student: student._id }).sort({ academicYear: 1, semester: 1 }),
    StudentAcademicSummary.findOne({ student: student._id }),
  ]);
  return {
    records: records.map(safeAcademicRecord),
    semesterResults: semesterResults.map(safeSemesterResult),
    backlogCount: summary?.backlogCount ?? null,
  };
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value
    ? null
    : date;
}

function dateOnly(value) {
  return value.toISOString().slice(0, 10);
}

function validSessionCode(value) {
  if (typeof value !== "string") return null;
  const sessionCode = value.trim().toUpperCase();
  return /^[A-Z0-9][A-Z0-9 ._-]{0,39}$/.test(sessionCode)
    ? sessionCode
    : null;
}

async function findActiveSubject(subjectId, departmentId) {
  if (!validObjectId(subjectId)) return null;
  return Subject.findOne({
    _id: subjectId,
    department: departmentId,
    status: "active",
  });
}

function safeAttendance(record) {
  return {
    id: idOf(record),
    studentId: idOf(record.student),
    subjectId: idOf(record.subject),
    subject: safeSubject(record.subject),
    sessionDate: dateOnly(record.sessionDate),
    sessionCode: record.sessionCode ?? "DEFAULT",
    attended: record.attended,
    status: record.attended ? "present" : "absent",
    recorderId: idOf(record.recorder),
  };
}

function numericValue(value, { integer = false, min = 0, max = Infinity } = {}) {
  return value === null ||
    (typeof value === "number" &&
      Number.isFinite(value) &&
      (!integer || Number.isInteger(value)) &&
      value >= min &&
      value <= max);
}

function validatePerformance(performance, label) {
  if (performance === null) return null;
  if (!performance || typeof performance !== "object" || Array.isArray(performance)) {
    return `${label} must be an object or null.`;
  }
  const unsupported = Object.keys(performance).find(
    (field) => !previousPerformanceFields.includes(field),
  );
  if (unsupported) return `${label}.${unsupported} is not supported.`;
  for (const field of previousPerformanceFields) {
    if (performance[field] === undefined || performance[field] === null) continue;
    const isCount = field === "assignmentsCompleted" || field === "assignmentsTotal";
    if (!numericValue(performance[field], { integer: isCount })) {
      return `${label}.${field} must be ${isCount ? "a non-negative integer" : "a non-negative number"} or null.`;
    }
    if (field === "maxMarks" && performance[field] === 0) {
      return `${label}.maxMarks must be greater than zero.`;
    }
  }
  if (
    performance.internalMarks != null &&
    performance.maxMarks != null &&
    performance.internalMarks > performance.maxMarks
  ) return `${label}.internalMarks cannot exceed maxMarks.`;
  if (
    performance.assignmentsCompleted != null &&
    performance.assignmentsTotal != null &&
    performance.assignmentsCompleted > performance.assignmentsTotal
  ) return `${label}.assignmentsCompleted cannot exceed assignmentsTotal.`;
  return null;
}

export function validateAcademicPayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "A JSON object is required." };
  }
  const fields = ["records", "semesterResults", "backlogCount"];
  const unsupported = Object.keys(body).find((field) => !fields.includes(field));
  if (unsupported) return { error: `Unsupported field: ${unsupported}.` };
  if (!Array.isArray(body.records) || body.records.length > 200) {
    return { error: "records must be an array containing no more than 200 records." };
  }
  if (!Array.isArray(body.semesterResults) || body.semesterResults.length > 40) {
    return { error: "semesterResults must be an array containing no more than 40 results." };
  }
  const records = [];
  const recordKeys = new Set();
  for (let index = 0; index < body.records.length; index += 1) {
    const record = body.records[index];
    if (!record || typeof record !== "object" || Array.isArray(record)) {
      return { error: `records[${index}] must be an object.` };
    }
    const allowed = ["subjectId", "semester", ...academicRecordFields];
    const extra = Object.keys(record).find((field) => !allowed.includes(field));
    if (extra) return { error: `records[${index}].${extra} is not supported.` };
    if (!validObjectId(record.subjectId)) {
      return { error: `records[${index}].subjectId must be a valid subject ID.` };
    }
    if (!Number.isInteger(record.semester) || record.semester < 1 || record.semester > 20) {
      return { error: `records[${index}].semester must be an integer from 1 to 20.` };
    }
    const key = `${record.subjectId}:${record.semester}`;
    if (recordKeys.has(key)) return { error: "records cannot contain duplicate subject and semester pairs." };
    recordKeys.add(key);
    for (const field of academicRecordFields.filter((item) => item !== "previousPerformance")) {
      if (record[field] === undefined || record[field] === null) continue;
      const isBoolean = field === "backlog";
      const isInteger = field === "assignmentsCompleted" || field === "assignmentsTotal";
      const isText = field === "academicRemarks" || field === "improvementRecommendations";
      if (isText && (typeof record[field] !== "string" || record[field].length > 1000)) {
        return { error: `records[${index}].${field} must be a string of 1000 characters or fewer or null.` };
      }
      if (!isText && (isBoolean
        ? typeof record[field] !== "boolean"
        : !numericValue(record[field], { integer: isInteger }))) {
        return {
          error: `records[${index}].${field} must be ${isBoolean ? "a boolean" : isInteger ? "a non-negative integer" : "a non-negative number"} or null.`,
        };
      }
      if (["maxMarks", "assignmentMaxMarks", "practicalMaxMarks"].includes(field) && record[field] === 0) {
        return { error: `records[${index}].${field} must be greater than zero.` };
      }
    }
    for (const [marksField, maximumField] of [
      ["internalMarks", "maxMarks"],
      ["assignmentMarks", "assignmentMaxMarks"],
      ["practicalMarks", "practicalMaxMarks"],
    ]) {
      if (
        record[marksField] != null &&
        record[maximumField] != null &&
        record[marksField] > record[maximumField]
      ) return { error: `records[${index}].${marksField} cannot exceed ${maximumField}.` };
    }
    if (
      record.assignmentsCompleted != null &&
      record.assignmentsTotal != null &&
      record.assignmentsCompleted > record.assignmentsTotal
    ) return { error: `records[${index}].assignmentsCompleted cannot exceed assignmentsTotal.` };
    const performanceError = record.previousPerformance === undefined
      ? null
      : validatePerformance(record.previousPerformance, `records[${index}].previousPerformance`);
    if (performanceError) return { error: performanceError };
    records.push({ ...record });
  }
  const semesterResults = [];
  const resultKeys = new Set();
  for (let index = 0; index < body.semesterResults.length; index += 1) {
    const result = body.semesterResults[index];
    if (!result || typeof result !== "object" || Array.isArray(result)) {
      return { error: `semesterResults[${index}] must be an object.` };
    }
    const allowed = ["semester", "academicYear", "percentage", "result", "sgpa", "cgpa", "remarks"];
    const extra = Object.keys(result).find((field) => !allowed.includes(field));
    if (extra) return { error: `semesterResults[${index}].${extra} is not supported.` };
    if (!Number.isInteger(result.semester) || result.semester < 1 || result.semester > 20) {
      return { error: `semesterResults[${index}].semester must be an integer from 1 to 20.` };
    }
    if (!Number.isInteger(result.academicYear) || result.academicYear < 1 || result.academicYear > 10) {
      return { error: `semesterResults[${index}].academicYear must be an integer from 1 to 10.` };
    }
    if (
      result.percentage !== undefined &&
      result.percentage !== null &&
      !numericValue(result.percentage, { min: 0, max: 100 })
    ) return { error: `semesterResults[${index}].percentage must be from 0 to 100 or null.` };
    for (const field of ["sgpa", "cgpa"]) {
      if (
        result[field] !== undefined &&
        result[field] !== null &&
        !numericValue(result[field], { min: 0, max: 10 })
      ) return { error: `semesterResults[${index}].${field} must be from 0 to 10 or null.` };
    }
    if (
      result.result !== undefined &&
      result.result !== null &&
      (typeof result.result !== "string" || !result.result.trim() || result.result.trim().length > 40)
    ) return { error: `semesterResults[${index}].result must contain 1 to 40 characters or be null.` };
    if (
      result.remarks !== undefined &&
      result.remarks !== null &&
      (typeof result.remarks !== "string" || result.remarks.length > 500)
    ) return { error: `semesterResults[${index}].remarks must be 500 characters or fewer or null.` };
    const key = `${result.academicYear}:${result.semester}`;
    if (resultKeys.has(key)) return { error: "semesterResults cannot contain duplicate academicYear and semester pairs." };
    resultKeys.add(key);
    semesterResults.push({
      ...result,
      result: typeof result.result === "string" ? result.result.trim() : result.result,
      remarks: typeof result.remarks === "string" ? result.remarks.trim() : result.remarks,
    });
  }
  if (
    body.backlogCount !== undefined &&
    body.backlogCount !== null &&
    !numericValue(body.backlogCount, { integer: true })
  ) return { error: "backlogCount must be a non-negative integer or null." };
  return {
    records,
    semesterResults,
    ...(body.backlogCount !== undefined ? { backlogCount: body.backlogCount } : {}),
  };
}

export function validateSubjectPayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "A JSON object is required." };
  }
  const unsupported = Object.keys(body).find(
    (field) => !["departmentId", "code", "name"].includes(field),
  );
  if (unsupported) return { error: `Unsupported field: ${unsupported}.` };
  if (
    body.departmentId !== undefined &&
    !validObjectId(body.departmentId)
  ) return { error: "departmentId must be a valid department ID." };
  if (
    typeof body.code !== "string" ||
    !/^[a-z0-9][a-z0-9._-]{0,39}$/i.test(body.code.trim())
  ) return { error: "code must contain 1 to 40 letters, numbers, dots, underscores, or hyphens." };
  if (
    typeof body.name !== "string" ||
    !body.name.trim() ||
    body.name.trim().length > 120
  ) return { error: "name must contain 1 to 120 characters." };
  return {
    departmentId: body.departmentId,
    code: body.code.trim().toUpperCase(),
    name: body.name.trim(),
  };
}

function academicRecordValues(record) {
  return {
    subjectId: idOf(record.subject ?? record.subjectId),
    semester: record.semester,
    internalMarks: record.internalMarks ?? null,
    maxMarks: record.maxMarks ?? null,
    assignmentMarks: record.assignmentMarks ?? null,
    assignmentMaxMarks: record.assignmentMaxMarks ?? null,
    assignmentsCompleted: record.assignmentsCompleted ?? null,
    assignmentsTotal: record.assignmentsTotal ?? null,
    practicalMarks: record.practicalMarks ?? null,
    practicalMaxMarks: record.practicalMaxMarks ?? null,
    backlog: record.backlog ?? null,
    academicRemarks: record.academicRemarks ?? null,
    improvementRecommendations: record.improvementRecommendations ?? null,
    previousPerformance: record.previousPerformance
      ? Object.fromEntries(
          previousPerformanceFields.map((field) => [
            field,
            record.previousPerformance[field] ?? null,
          ]),
        )
      : null,
  };
}

function semesterResultValues(result) {
  return {
    semester: result.semester,
    academicYear: result.academicYear,
    percentage: result.percentage ?? null,
    result: result.result ?? null,
    sgpa: result.sgpa ?? null,
    cgpa: result.cgpa ?? null,
    remarks: result.remarks ?? null,
  };
}

function sameJson(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function buildAcademicChangeEvents({
  studentId,
  existingRecords,
  records,
  existingSemesterResults,
  semesterResults,
  existingBacklogCount,
  backlogCount,
}) {
  const events = [];
  const existingRecordMap = new Map(
    existingRecords.map((record) => {
      const value = academicRecordValues(record);
      return [`${value.subjectId}:${value.semester}`, record];
    }),
  );
  const newRecordMap = new Map(records.map((record) => [
    `${record.subjectId}:${record.semester}`,
    record,
  ]));
  for (const [key, record] of existingRecordMap) {
    if (!newRecordMap.has(key)) {
      events.push({
        action: "academic.record.delete",
        entityType: "AcademicRecord",
        entityId: idOf(record) ?? `${studentId}:${key}`,
        summary: "Removed a subject academic record.",
        metadata: { before: academicRecordValues(record), after: null },
      });
    }
  }
  for (const [key, record] of newRecordMap) {
    const current = existingRecordMap.get(key);
    if (!current) {
      events.push({
        action: "academic.record.create",
        entityType: "AcademicRecord",
        entityId: `${studentId}:${key}`,
        summary: "Added a subject academic record.",
        metadata: { before: null, after: academicRecordValues(record) },
      });
    } else if (!sameJson(academicRecordValues(current), academicRecordValues(record))) {
      events.push({
        action: "academic.record.update",
        entityType: "AcademicRecord",
        entityId: idOf(current),
        summary: "Updated a subject academic record.",
        metadata: {
          before: academicRecordValues(current),
          after: academicRecordValues(record),
        },
      });
    }
  }
  const existingResultMap = new Map(
    existingSemesterResults.map((result) => {
      const value = semesterResultValues(result);
      return [`${value.academicYear}:${value.semester}`, result];
    }),
  );
  const newResultMap = new Map(semesterResults.map((result) => [
    `${result.academicYear}:${result.semester}`,
    result,
  ]));
  for (const [key, result] of existingResultMap) {
    if (!newResultMap.has(key)) {
      events.push({
        action: "academic.semester-result.delete",
        entityType: "SemesterResult",
        entityId: idOf(result) ?? `${studentId}:${key}`,
        summary: "Removed a semester result.",
        metadata: { before: semesterResultValues(result), after: null },
      });
    }
  }
  for (const [key, result] of newResultMap) {
    const current = existingResultMap.get(key);
    if (!current) {
      events.push({
        action: "academic.semester-result.create",
        entityType: "SemesterResult",
        entityId: `${studentId}:${key}`,
        summary: "Added a semester result.",
        metadata: { before: null, after: semesterResultValues(result) },
      });
    } else if (!sameJson(semesterResultValues(current), semesterResultValues(result))) {
      events.push({
        action: "academic.semester-result.update",
        entityType: "SemesterResult",
        entityId: idOf(current),
        summary: "Updated a semester result.",
        metadata: {
          before: semesterResultValues(current),
          after: semesterResultValues(result),
        },
      });
    }
  }
  if (
    backlogCount !== undefined &&
    (existingBacklogCount ?? null) !== backlogCount
  ) {
    events.push({
      action: "academic.backlog-count.update",
      entityType: "StudentAcademicSummary",
      entityId: studentId,
      summary: "Updated the student's backlog count.",
      metadata: {
        before: existingBacklogCount ?? null,
        after: backlogCount ?? null,
      },
    });
  }
  return events;
}

export function validateAttendanceCsv(csv) {
  let rows;
  try {
    rows = parseCsv(csv);
  } catch (error) {
    return { errors: [{ row: 0, message: error.message }], rows: [] };
  }
  const errors = [];
  const expectedHeaders = ["subjectCode", "sessionDate", "attended"];
  const headers = Object.keys(rows[0] ?? {});
  const normalizedHeaders = headers.map((header) => header.trim());
  const headersValid =
    expectedHeaders.every((field) => normalizedHeaders.includes(field)) &&
    (normalizedHeaders.length === expectedHeaders.length ||
      (normalizedHeaders.length === expectedHeaders.length + 1 &&
        normalizedHeaders.includes("sessionCode")));
  if (!headersValid) {
    return {
      errors: [{
        row: 1,
        message: "CSV headers must be subjectCode, sessionDate, attended, with an optional sessionCode column.",
      }],
      rows: [],
    };
  }
  if (rows.length > 500) {
    return { errors: [{ row: 0, message: "CSV imports are limited to 500 attendance rows." }], rows: [] };
  }
  const validRows = [];
  const seen = new Set();
  rows.forEach((row, index) => {
    const rowNumber = index + 2;
    const subjectCode = row.subjectCode?.trim().toUpperCase();
    const sessionDate = row.sessionDate?.trim();
    const sessionCode = row.sessionCode === undefined
      ? "DEFAULT"
      : validSessionCode(row.sessionCode);
    const attendedText = row.attended?.trim().toLowerCase();
    const date = validDate(sessionDate);
    const attendedValues = new Map([
      ["true", true],
      ["1", true],
      ["yes", true],
      ["false", false],
      ["0", false],
      ["no", false],
    ]);
    let message = null;
    if (!subjectCode || !/^[A-Z0-9][A-Z0-9._-]{0,39}$/.test(subjectCode)) {
      message = "subjectCode must contain 1 to 40 letters, numbers, dots, underscores, or hyphens.";
    } else if (!date) {
      message = "sessionDate must be a valid YYYY-MM-DD date.";
    } else if (!sessionCode) {
      message = "sessionCode must contain 1 to 40 letters, numbers, spaces, dots, underscores, or hyphens.";
    } else if (!attendedValues.has(attendedText)) {
      message = "attended must be true/false, yes/no, or 1/0.";
    }
    const key = `${subjectCode}:${sessionDate}:${sessionCode}`;
    if (!message && seen.has(key)) message = "CSV contains a duplicate subjectCode, sessionDate, and sessionCode combination.";
    if (message) {
      errors.push({ row: rowNumber, message });
      return;
    }
    seen.add(key);
    validRows.push({
      row: rowNumber,
      subjectCode,
      sessionDate: date,
      sessionCode,
      attended: attendedValues.get(attendedText),
    });
  });
  return { errors, rows: validRows };
}

function recordAttributeSet(record) {
  const set = {
    student: record.student,
    subject: record.subjectId,
    semester: record.semester,
  };
  const unset = {};
  for (const field of academicRecordFields) {
    if (record[field] === undefined) unset[field] = 1;
    else set[field] = record[field];
  }
  return { set, unset };
}

function semesterResultAttributeSet(result, studentId) {
  const set = {
    student: studentId,
    semester: result.semester,
    academicYear: result.academicYear,
  };
  const unset = {};
  for (const field of ["percentage", "result", "sgpa", "cgpa", "remarks"]) {
    if (result[field] === undefined) unset[field] = 1;
    else set[field] = result[field];
  }
  return { set, unset };
}

export async function replaceAcademicData(
  student,
  actor,
  payload,
  models = {
    Subject,
    AcademicRecord,
    SemesterResult,
    StudentAcademicSummary,
    AuditLog,
    startSession: () => mongoose.startSession(),
  },
) {
  const subjectIds = [...new Set(payload.records.map((record) => record.subjectId))];
  const subjects = subjectIds.length
    ? await models.Subject.find({
        _id: { $in: subjectIds },
        department: student.department,
        status: "active",
      }).select("_id")
    : [];
  if (subjects.length !== subjectIds.length) {
    const error = new Error("Every subjectId must reference an active subject in the student's department.");
    error.status = 400;
    throw error;
  }

  const session = await models.startSession();
  try {
    await session.withTransaction(async () => {
      const [existingRecords, existingSemesterResults, summary] = await Promise.all([
        models.AcademicRecord.find({ student: student._id }).session(session),
        models.SemesterResult.find({ student: student._id }).session(session),
        models.StudentAcademicSummary.findOne({ student: student._id }).session(session),
      ]);
      const events = buildAcademicChangeEvents({
        studentId: idOf(student),
        existingRecords,
        records: payload.records,
        existingSemesterResults,
        semesterResults: payload.semesterResults,
        existingBacklogCount: summary?.backlogCount ?? null,
        backlogCount: payload.backlogCount,
      });
      const recordKeys = new Set(payload.records.map(
        (record) => `${record.subjectId}:${record.semester}`,
      ));
      for (const record of existingRecords) {
        if (!recordKeys.has(`${idOf(record.subject)}:${record.semester}`)) {
          await models.AcademicRecord.deleteOne({ _id: record._id }, { session });
        }
      }
      for (const record of payload.records) {
        const { set, unset } = recordAttributeSet({ ...record, student: student._id });
        const update = { $set: set };
        if (Object.keys(unset).length) update.$unset = unset;
        await models.AcademicRecord.updateOne(
          { student: student._id, subject: record.subjectId, semester: record.semester },
          update,
          { upsert: true, runValidators: true, session },
        );
      }
      const resultKeys = new Set(payload.semesterResults.map(
        (result) => `${result.academicYear}:${result.semester}`,
      ));
      for (const result of existingSemesterResults) {
        if (!resultKeys.has(`${result.academicYear}:${result.semester}`)) {
          await models.SemesterResult.deleteOne({ _id: result._id }, { session });
        }
      }
      for (const result of payload.semesterResults) {
        const { set, unset } = semesterResultAttributeSet(result, student._id);
        const update = { $set: set };
        if (Object.keys(unset).length) update.$unset = unset;
        await models.SemesterResult.updateOne(
          {
            student: student._id,
            academicYear: result.academicYear,
            semester: result.semester,
          },
          update,
          { upsert: true, runValidators: true, session },
        );
      }
      if (payload.backlogCount !== undefined) {
        const update = payload.backlogCount === null
          ? { $unset: { backlogCount: 1 } }
          : { $set: { backlogCount: payload.backlogCount } };
        await models.StudentAcademicSummary.updateOne(
          { student: student._id },
          { ...update, $setOnInsert: { student: student._id } },
          { upsert: payload.backlogCount !== null, runValidators: true, session },
        );
      }
      if (events.length) {
        await models.AuditLog.create(
          events.map((event) => ({ ...event, actor: actor._id, actorRole: actor.role })),
          { session, ordered: true },
        );
      }
    });
  } finally {
    await session.endSession();
  }
}

router.get("/subjects", async (request, response) => {
  const user = request.authUser;
  if (!["Admin", "Principal", "HOD", "Faculty/Mentor", "Student"].includes(user.role)) {
    return fail(response, 403, "You do not have permission to access subjects.");
  }
  let departmentId = request.query.departmentId;
  if (["Admin", "Principal"].includes(user.role)) {
    if (departmentId !== undefined && !validObjectId(departmentId)) {
      return fail(response, 400, "departmentId must be a valid department ID.");
    }
  } else {
    if (!user.department) return fail(response, 403, "You do not have access to a department.");
    if (departmentId !== undefined && !sameId(departmentId, user.department)) {
      return fail(response, 403, "You do not have access to this department.");
    }
    departmentId = idOf(user.department);
  }
  const filter = { status: "active" };
  if (departmentId) filter.department = departmentId;
  const subjects = await Subject.find(filter).sort({ code: 1 }).lean();
  response.json({
    data: subjects.map((subject) => ({
      id: idOf(subject),
      code: subject.code,
      name: subject.name,
      departmentId: idOf(subject.department),
      status: subject.status,
    })),
  });
});

router.post("/subjects", requireCsrf, async (request, response) => {
  const user = request.authUser;
  if (!["Admin", "HOD"].includes(user.role)) {
    return fail(response, 403, "Only Admin or HOD can create subjects.");
  }
  const payload = validateSubjectPayload(request.body);
  if (payload.error) return fail(response, 400, payload.error);
  const departmentId = user.role === "HOD"
    ? idOf(user.department)
    : payload.departmentId;
  if (!departmentId) return fail(response, 400, "departmentId is required for Admin subject creation.");
  if (user.role === "HOD" && payload.departmentId && !sameId(user.department, payload.departmentId)) {
    return fail(response, 403, "HODs can create subjects only in their own department.");
  }
  const department = await Department.findOne({ _id: departmentId, status: "active" }).select("_id");
  if (!department) return fail(response, 400, "Select an existing active department.");
  const session = await mongoose.startSession();
  let subject;
  try {
    await session.withTransaction(async () => {
      [subject] = await Subject.create(
        [{ department: departmentId, code: payload.code, name: payload.name }],
        { session },
      );
      await AuditLog.create(
        [{
          actor: user._id,
          actorRole: user.role,
          action: "subject.create",
          entityType: "Subject",
          entityId: idOf(subject),
          summary: `Created subject ${subject.code}.`,
        }],
        { session },
      );
    });
  } finally {
    await session.endSession();
  }
  response.status(201).json({
    data: {
      id: idOf(subject),
      code: subject.code,
      name: subject.name,
      departmentId,
      status: subject.status,
    },
  });
});

router.get("/attendance/management/students", async (request, response) => {
  const allowed = new Set(["departmentId", "academicYear", "section", "page", "pageSize"]);
  const unsupported = Object.keys(request.query).find((key) => !allowed.has(key));
  if (unsupported) return fail(response, 400, `Unsupported student filter: ${unsupported}.`);
  if (!["Admin", "Principal", "HOD", "Faculty/Mentor"].includes(request.authUser.role)) {
    return fail(response, 403, "You do not have permission to access academic rosters.");
  }
  const departmentId = ["HOD", "Faculty/Mentor"].includes(request.authUser.role)
    ? idOf(request.authUser.department)
    : request.query.departmentId;
  if (!validObjectId(departmentId)) return fail(response, 400, "A valid departmentId is required.");
  if (
    ["HOD", "Faculty/Mentor"].includes(request.authUser.role) &&
    request.query.departmentId !== undefined &&
    !sameId(request.query.departmentId, request.authUser.department)
  ) return fail(response, 403, "You can only access students in your own department.");
  const department = await Department.findOne({ _id: departmentId, status: "active" }).select("_id");
  if (!department) return fail(response, 400, "Select an existing active department.");
  const filter = {
    department: departmentId,
    status: "active",
    enrollmentStatus: "enrolled",
  };
  const activeStudentUsers = await User.distinct("_id", {
    role: "Student",
    status: "active",
  });
  filter.user = { $in: activeStudentUsers };
  if (request.query.academicYear !== undefined) {
    if (!/^\d+$/.test(request.query.academicYear) || Number(request.query.academicYear) < 1 || Number(request.query.academicYear) > 10) {
      return fail(response, 400, "academicYear must be an integer from 1 to 10.");
    }
    filter.academicYear = Number(request.query.academicYear);
  }
  if (request.query.section !== undefined) {
    if (!request.query.section.trim() || request.query.section.length > 40) {
      return fail(response, 400, "section must contain 1 to 40 characters.");
    }
    filter.section = request.query.section.trim();
  }
  if (request.authUser.role === "Faculty/Mentor") {
    const assignedStudentUsers = new Set((await MentorAssignment.distinct("student", {
      mentor: request.authUser._id,
      active: true,
    })).map(idOf));
    filter.user.$in = activeStudentUsers.filter((userId) => assignedStudentUsers.has(idOf(userId)));
  }
  const pagination = parseAttendancePagination(request.query);
  if (pagination.error) return fail(response, 400, pagination.error);
  const [students, total, academicYears, sections] = await Promise.all([
    Student.find(filter)
      .select("studentId fullName academicYear section semester department")
      .sort({ academicYear: 1, section: 1, fullName: 1 })
      .skip((pagination.page - 1) * pagination.pageSize)
      .limit(pagination.pageSize)
      .lean(),
    Student.countDocuments(filter),
    Student.distinct("academicYear", {
      department: departmentId,
      status: "active",
      enrollmentStatus: "enrolled",
      user: filter.user,
    }),
    Student.distinct("section", {
      department: departmentId,
      status: "active",
      enrollmentStatus: "enrolled",
      user: filter.user,
    }),
  ]);
  response.json({
    data: students.map((student) => ({
      id: idOf(student),
      studentId: student.studentId,
      name: student.fullName,
      academicYear: student.academicYear,
      semester: student.semester,
      section: student.section,
    })),
    options: {
      academicYears: academicYears.filter(Number.isInteger).sort((left, right) => left - right),
      sections: sections.filter((section) => typeof section === "string" && section.trim()).sort(),
    },
    pagination: {
      page: pagination.page,
      pageSize: pagination.pageSize,
      total,
      totalPages: Math.ceil(total / pagination.pageSize),
    },
  });
});

router.get("/attendance/management", async (request, response) => {
  const allowed = new Set([
    "departmentId", "academicYear", "section", "subjectId", "studentId", "sessionCode",
    "from", "to", "status", "page", "pageSize",
  ]);
  const unsupported = Object.keys(request.query).find((key) => !allowed.has(key));
  if (unsupported) return fail(response, 400, `Unsupported attendance filter: ${unsupported}.`);
  if (!["Admin", "Principal", "HOD", "Faculty/Mentor"].includes(request.authUser.role)) {
    return fail(response, 403, "You do not have permission to manage attendance records.");
  }
  const departmentId = ["HOD", "Faculty/Mentor"].includes(request.authUser.role)
    ? idOf(request.authUser.department)
    : request.query.departmentId;
  if (!validObjectId(departmentId)) return fail(response, 400, "A valid departmentId is required.");
  if (
    ["HOD", "Faculty/Mentor"].includes(request.authUser.role) &&
    request.query.departmentId !== undefined &&
    !sameId(request.query.departmentId, request.authUser.department)
  ) return fail(response, 403, "You can only access students in your own department.");
  const department = await Department.findOne({ _id: departmentId, status: "active" }).select("_id");
  if (!department) return fail(response, 400, "Select an existing active department.");
  const studentFilter = { department: departmentId, status: "active" };
  if (request.query.academicYear !== undefined) {
    if (!/^\d+$/.test(request.query.academicYear) || Number(request.query.academicYear) < 1 || Number(request.query.academicYear) > 10) {
      return fail(response, 400, "academicYear must be an integer from 1 to 10.");
    }
    studentFilter.academicYear = Number(request.query.academicYear);
  }
  if (request.query.section !== undefined) {
    if (!request.query.section.trim() || request.query.section.length > 40) {
      return fail(response, 400, "section must contain 1 to 40 characters.");
    }
    studentFilter.section = request.query.section.trim();
  }
  if (request.query.studentId !== undefined) {
    if (!validObjectId(request.query.studentId)) return fail(response, 400, "studentId must be a valid student profile ID.");
    studentFilter._id = request.query.studentId;
  }
  if (request.authUser.role === "Faculty/Mentor") {
    const assignedStudentUsers = await MentorAssignment.distinct("student", {
      mentor: request.authUser._id,
      active: true,
    });
    const assignedProfiles = await Student.distinct("_id", {
      ...studentFilter,
      user: { $in: assignedStudentUsers },
    });
    studentFilter._id = {
      ...(studentFilter._id ? { $eq: studentFilter._id } : {}),
      $in: assignedProfiles,
    };
  }
  const studentIds = await Student.distinct("_id", studentFilter);
  if (request.query.studentId !== undefined && studentIds.length === 0) {
    return fail(response, 404, "Student not found in the selected department and filters.");
  }
  const filter = { student: { $in: studentIds } };
  if (request.query.subjectId !== undefined) {
    if (!validObjectId(request.query.subjectId)) return fail(response, 400, "subjectId must be a valid subject ID.");
    const subject = await findActiveSubject(request.query.subjectId, departmentId);
    if (!subject) return fail(response, 400, "Subject is not active in the selected department.");
    filter.subject = subject._id;
  }
  if (request.query.sessionCode !== undefined) {
    const sessionCode = validSessionCode(request.query.sessionCode);
    if (!sessionCode) return fail(response, 400, "sessionCode must contain 1 to 40 letters, numbers, spaces, dots, underscores, or hyphens.");
    filter.sessionCode = sessionCode;
  }
  const from = request.query.from === undefined ? null : validDate(request.query.from);
  const to = request.query.to === undefined ? null : validDate(request.query.to);
  if (request.query.from !== undefined && !from) return fail(response, 400, "from must be a valid YYYY-MM-DD date.");
  if (request.query.to !== undefined && !to) return fail(response, 400, "to must be a valid YYYY-MM-DD date.");
  if (from && to && from > to) return fail(response, 400, "from cannot be later than to.");
  if (from || to) {
    filter.sessionDate = {
      ...(from ? { $gte: from } : {}),
      ...(to ? { $lt: new Date(to.getTime() + 24 * 60 * 60 * 1000) } : {}),
    };
  }
  if (request.query.status !== undefined) {
    if (!["present", "absent"].includes(request.query.status)) return fail(response, 400, "status must be present or absent.");
    filter.attended = request.query.status === "present";
  }
  const pagination = parseAttendancePagination(request.query);
  if (pagination.error) return fail(response, 400, pagination.error);
  const skip = (pagination.page - 1) * pagination.pageSize;
  const [records, total, totalsBySubject, settings] = await Promise.all([
    AttendanceRecord.find(filter)
      .populate("student", "studentId fullName academicYear section")
      .populate("subject", "code name")
      .sort({ sessionDate: -1, _id: -1 })
      .skip(skip)
      .limit(pagination.pageSize)
      .lean(),
    AttendanceRecord.countDocuments(filter),
    AttendanceRecord.aggregate([
      { $match: filter },
      {
        $group: {
          _id: "$subject",
          totalClasses: { $sum: 1 },
          attendedClasses: { $sum: { $cond: ["$attended", 1, 0] } },
        },
      },
      {
        $lookup: {
          from: Subject.collection.name,
          localField: "_id",
          foreignField: "_id",
          as: "subject",
        },
      },
      { $unwind: { path: "$subject", preserveNullAndEmptyArrays: true } },
      { $sort: { "subject.code": 1 } },
    ]),
    AcademicSettings.findOne().sort({ updatedAt: -1 }).select("minimumAttendancePercentage").lean(),
  ]);
  const totals = await AttendanceRecord.aggregate([
    { $match: filter },
    {
      $group: {
        _id: null,
        totalClasses: { $sum: 1 },
        attendedClasses: { $sum: { $cond: ["$attended", 1, 0] } },
      },
    },
  ]);
  const thresholdPercentage = settings?.minimumAttendancePercentage ?? null;
  const summary = calculateAttendanceMetrics({
    totalClasses: totals[0]?.totalClasses ?? 0,
    attendedClasses: totals[0]?.attendedClasses ?? 0,
    thresholdPercentage,
  });
  response.json({
    data: records.map((record) => ({
      ...safeAttendance(record),
      student: record.student
        ? {
            id: idOf(record.student),
            studentId: record.student.studentId,
            name: record.student.fullName,
            academicYear: record.student.academicYear,
            section: record.student.section,
          }
        : null,
      subject: safeSubject(record.subject),
    })),
    summary,
    subjectSummary: totalsBySubject.map((item) => ({
      subjectId: idOf(item._id),
      subject: safeSubject(item.subject),
      ...calculateAttendanceMetrics({
        totalClasses: item.totalClasses,
        attendedClasses: item.attendedClasses,
        thresholdPercentage,
      }),
    })),
    thresholdPercentage,
    pagination: {
      page: pagination.page,
      pageSize: pagination.pageSize,
      total,
      totalPages: Math.ceil(total / pagination.pageSize),
    },
  });
});

router.post("/attendance/management", requireCsrf, async (request, response) => {
  if (!["Admin", "HOD", "Faculty/Mentor"].includes(request.authUser.role)) {
    return fail(response, 403, "You do not have permission to record group attendance.");
  }
  const body = request.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail(response, 400, "A JSON object is required.");
  const allowed = ["departmentId", "academicYear", "section", "subjectId", "sessionDate", "sessionCode", "records"];
  const unsupported = Object.keys(body).find((field) => !allowed.includes(field));
  if (unsupported) return fail(response, 400, `Unsupported field: ${unsupported}.`);
  if (!validObjectId(body.departmentId)) return fail(response, 400, "departmentId must be a valid department ID.");
  if (
    ["HOD", "Faculty/Mentor"].includes(request.authUser.role) &&
    !sameId(body.departmentId, request.authUser.department)
  ) {
    return fail(response, 403, "You can only record attendance in your own department.");
  }
  if (!Number.isInteger(body.academicYear) || body.academicYear < 1 || body.academicYear > 10) {
    return fail(response, 400, "academicYear must be an integer from 1 to 10.");
  }
  if (typeof body.section !== "string" || !body.section.trim() || body.section.length > 40) {
    return fail(response, 400, "section must contain 1 to 40 characters.");
  }
  if (!validObjectId(body.subjectId)) return fail(response, 400, "subjectId must be a valid subject ID.");
  const sessionDate = validDate(body.sessionDate);
  if (!sessionDate) return fail(response, 400, "sessionDate must be a valid YYYY-MM-DD date.");
  const sessionCode = body.sessionCode === undefined ? "DEFAULT" : validSessionCode(body.sessionCode);
  if (!sessionCode) return fail(response, 400, "sessionCode must contain 1 to 40 letters, numbers, spaces, dots, underscores, or hyphens.");
  if (!Array.isArray(body.records) || body.records.length < 1 || body.records.length > 500) {
    return fail(response, 400, "records must contain between 1 and 500 attendance entries.");
  }
  const unknownRecordField = body.records.find((record) =>
    !record || typeof record !== "object" || Array.isArray(record) ||
    Object.keys(record).some((field) => !["studentId", "attended"].includes(field)));
  if (unknownRecordField) return fail(response, 400, "Each attendance record must contain only studentId and attended.");
  if (body.records.some((record) => !validObjectId(record.studentId) || typeof record.attended !== "boolean")) {
    return fail(response, 400, "Every record requires a valid studentId and a Present/Absent attendance value.");
  }
  const profileIds = body.records.map((record) => record.studentId);
  if (new Set(profileIds).size !== profileIds.length) return fail(response, 400, "records cannot contain duplicate students.");
  const department = await Department.findOne({ _id: body.departmentId, status: "active" }).select("_id");
  if (!department) return fail(response, 400, "Select an existing active department.");
  const subject = await findActiveSubject(body.subjectId, body.departmentId);
  if (!subject) return fail(response, 400, "Subject is not active in the selected department.");
  const studentFilter = {
    _id: { $in: profileIds },
    department: body.departmentId,
    academicYear: body.academicYear,
    section: body.section.trim(),
    status: "active",
    enrollmentStatus: "enrolled",
  };
  if (request.authUser.role === "Faculty/Mentor") {
    const assignedStudentUsers = await MentorAssignment.distinct("student", {
      mentor: request.authUser._id,
      active: true,
    });
    studentFilter.user = { $in: assignedStudentUsers };
  }
  const students = await Student.find(studentFilter).populate("user", "status");
  if (students.length !== profileIds.length || students.some((student) => student.user?.status !== "active")) {
    return fail(response, 400, "All selected students must be active, enrolled members of the selected department, year, and section.");
  }
  const existing = await AttendanceRecord.find({
    student: { $in: students.map((student) => student._id) },
    subject: subject._id,
    sessionDate,
    sessionCode,
  }).select("student");
  if (existing.length) {
    return fail(response, 409, "Attendance already exists for one or more selected students for this subject, date, and class session.", {
      duplicateStudentIds: existing.map((record) => idOf(record.student)),
    });
  }
  const attributes = body.records.map((record) => ({
    student: record.studentId,
    subject: subject._id,
    sessionDate,
    sessionCode,
    attended: record.attended,
    recorder: request.authUser._id,
  }));
  const session = await mongoose.startSession();
  let inserted = [];
  try {
    await session.withTransaction(async () => {
      inserted = await AttendanceRecord.insertMany(attributes, { ordered: true, session });
      await AuditLog.insertMany(inserted.map((record) => ({
        actor: request.authUser._id,
        actorRole: request.authUser.role,
        action: "attendance.record.create",
        entityType: "AttendanceRecord",
        entityId: idOf(record),
        summary: `Recorded ${record.attended ? "present" : "absent"} attendance for ${record.sessionCode} on ${record.sessionDate.toISOString().slice(0, 10)}.`,
      })), { session, ordered: true });
    });
  } catch (error) {
    if (error.code === 11000) return fail(response, 409, "Attendance already exists for one or more selected students and class sessions.");
    throw error;
  } finally {
    await session.endSession();
  }
  await Promise.all(students.map((student) => recalculateSupportRiskAssessment(student)));
  response.status(201).json({
    data: inserted.map((record) => ({
      id: idOf(record),
      studentId: idOf(record.student),
      subjectId: idOf(record.subject),
      sessionDate: dateOnly(record.sessionDate),
      sessionCode: record.sessionCode,
      attended: record.attended,
      status: record.attended ? "present" : "absent",
    })),
    created: inserted.length,
  });
});

router.get("/students/:studentId/360", async (request, response) => {
  const student = await getAuthorizedStudent(request, response);
  if (!student) return;
  const [attendance, academics, assignments] = await Promise.all([
    AttendanceRecord.find({ student: student._id }),
    academicData(student),
    MentorAssignment.find({ student: student.user })
      .populate("mentor", "name email role")
      .populate("reassignmentHistory.mentor", "name email role")
      .sort({ assignmentDate: -1 })
      .lean(),
  ]);
  const [department, settings] = await Promise.all([
    Department.findById(student.department).select("name code").lean(),
    AcademicSettings.findOne().sort({ updatedAt: -1 }).select("minimumAttendancePercentage").lean(),
  ]);
  const [linkedUser, currentAssignment] = await Promise.all([
    User.findById(student.user).select("status createdAt").lean(),
    MentorAssignment.findOne({ student: student.user, active: true, status: "active" })
      .populate("mentor", "name email role department")
      .populate("facultyProfile", "facultyId designation department")
      .lean(),
  ]);
  const attendanceSummary = calculateAttendanceSummary(
    attendance,
    settings?.minimumAttendancePercentage ?? null,
  );
  const mentoringHistory = assignments.flatMap((assignment) => [
    {
      mentor: assignment.mentor
        ? { id: idOf(assignment.mentor), name: assignment.mentor.name, role: assignment.mentor.role }
        : null,
      assignmentDate: assignment.assignmentDate,
      endedAt: assignment.active ? null : assignment.updatedAt,
      status: assignment.status,
    },
    ...(assignment.reassignmentHistory ?? []).map((history) => ({
      mentor: history.mentor
        ? { id: idOf(history.mentor), name: history.mentor.name, role: history.mentor.role }
        : null,
      assignmentDate: history.assignmentDate,
      endedAt: history.endedAt,
      status: "reassigned",
    })),
  ]);
  const availableTabs = ["overview", "attendance", "academics", "mentoring"];
  if (["Admin", "Principal", "HOD"].includes(request.authUser.role)) {
    availableTabs.push("requests", "feedback");
  }
  const canViewRisk = ["Admin", "Principal", "HOD", "Faculty/Mentor", "Student"].includes(
    request.authUser.role,
  );
  if (canViewRisk) {
    availableTabs.push("risk");
  }
  const riskAssessment = canViewRisk
    ? safeSupportRiskAssessment(await recalculateSupportRiskAssessment(student))
    : null;
  response.json({
    data: {
      student: {
        ...safeStudent(student),
        accountStatus: linkedUser?.status ?? student.status,
        accountCreatedAt: linkedUser?.createdAt ?? null,
        lastLoginAt: linkedUser?.lastLoginAt ?? null,
        currentMentor: currentAssignment
          ? {
              name: currentAssignment.mentor?.name ?? null,
              email: currentAssignment.mentor?.email ?? null,
              facultyId: currentAssignment.facultyProfile?.facultyId ?? null,
              designation: currentAssignment.facultyProfile?.designation ?? null,
              department: department
                ? { id: idOf(department), name: department.name, code: department.code }
                : null,
              assignmentDate: currentAssignment.assignmentDate,
            }
          : null,
        departmentInfo: department
          ? { id: idOf(department), name: department.name, code: department.code }
          : null,
      },
      permissions: {
        canEditAcademic: await canEditAcademic(request.authUser, student),
        canRecordAttendance: await canRecordAttendance(request.authUser, student),
        canEditProfile: ["ADMIN", "HOD", "MENTOR"].includes(normalizeRole(request.authUser.role)) &&
          await canAccessStudent(request.authUser, student),
      },
      availableTabs,
      attendanceSummary,
      academicSummary: academics,
      mentoringHistory,
      requests: [],
      feedback: [],
      riskAssessment,
    },
  });
});

router.get("/students/:studentId/attendance", async (request, response) => {
  const student = await getAuthorizedStudent(request, response);
  if (!student) return;
  const filter = { student: student._id };
  if (request.query.subjectId !== undefined) {
    if (!validObjectId(request.query.subjectId)) {
      return fail(response, 400, "subjectId must be a valid subject ID.");
    }
    const subject = await findActiveSubject(request.query.subjectId, student.department);
    if (!subject) return fail(response, 400, "Subject is not active in the student's department.");
    filter.subject = subject._id;
  }
  const from = request.query.from === undefined ? null : validDate(request.query.from);
  const to = request.query.to === undefined ? null : validDate(request.query.to);
  if (request.query.from !== undefined && !from) {
    return fail(response, 400, "from must be a valid YYYY-MM-DD date.");
  }
  if (request.query.to !== undefined && !to) {
    return fail(response, 400, "to must be a valid YYYY-MM-DD date.");
  }
  if (from && to && from > to) return fail(response, 400, "from cannot be later than to.");
  if (from || to) {
    filter.sessionDate = {
      ...(from ? { $gte: from } : {}),
      ...(to ? { $lte: to } : {}),
    };
  }
  const records = await AttendanceRecord.find(filter)
    .populate("subject", "code name")
    .sort({ sessionDate: -1 });
  const settings = await AcademicSettings.findOne()
    .sort({ updatedAt: -1 })
    .select("minimumAttendancePercentage")
    .lean();
  response.json({
    data: records.map(safeAttendance),
    summary: calculateAttendanceSummary(
      records,
      settings?.minimumAttendancePercentage ?? null,
    ),
  });
});

router.post("/students/:studentId/attendance", requireCsrf, async (request, response) => {
  const student = await getAuthorizedStudent(request, response);
  if (!student) return;
  if (!(await canRecordAttendance(request.authUser, student))) {
    return fail(response, 403, "You do not have permission to record attendance for this student.");
  }
  const body = request.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return fail(response, 400, "A JSON object is required.");
  }
  const unknown = Object.keys(body).find(
    (field) => !["subjectId", "sessionDate", "sessionCode", "attended"].includes(field),
  );
  if (unknown) return fail(response, 400, `Unsupported field: ${unknown}.`);
  if (!validObjectId(body.subjectId)) return fail(response, 400, "subjectId must be a valid subject ID.");
  const sessionDate = validDate(body.sessionDate);
  if (!sessionDate) return fail(response, 400, "sessionDate must be a valid YYYY-MM-DD date.");
  const sessionCode = body.sessionCode === undefined ? "DEFAULT" : validSessionCode(body.sessionCode);
  if (!sessionCode) return fail(response, 400, "sessionCode must contain 1 to 40 letters, numbers, spaces, dots, underscores, or hyphens.");
  if (typeof body.attended !== "boolean") return fail(response, 400, "attended must be a boolean.");
  const subject = await findActiveSubject(body.subjectId, student.department);
  if (!subject) return fail(response, 400, "Subject is not active in the student's department.");
  const session = await mongoose.startSession();
  let record;
  try {
    await session.withTransaction(async () => {
      [record] = await AttendanceRecord.create([{
        student: student._id,
        subject: subject._id,
        sessionDate,
        sessionCode,
        attended: body.attended,
        recorder: request.authUser._id,
      }], { session });
      await AuditLog.create([{
        actor: request.authUser._id,
        actorRole: request.authUser.role,
        action: "attendance.record.create",
        entityType: "AttendanceRecord",
        entityId: idOf(record),
        summary: `Recorded ${record.attended ? "present" : "absent"} attendance for ${record.sessionCode} on ${dateOnly(record.sessionDate)}.`,
      }], { session });
    });
  } catch (error) {
    if (error.code === 11000) return fail(response, 409, "Attendance already exists for this student, subject, date, and class session.");
    throw error;
  } finally {
    await session.endSession();
  }
  await recalculateSupportRiskAssessment(student);
  await notifyAttendanceShortage(student);
  response.status(201).json({
    data: {
      id: idOf(record),
      subjectId: idOf(subject),
      subject: safeSubject(subject),
      sessionDate: dateOnly(record.sessionDate),
      sessionCode: record.sessionCode,
      attended: record.attended,
      recorderId: idOf(request.authUser),
    },
  });
});

router.patch(
  "/students/:studentId/attendance/:recordId",
  requireCsrf,
  async (request, response) => {
    const student = await getAuthorizedStudent(request, response);
    if (!student) return;
    if (!(await canRecordAttendance(request.authUser, student))) {
      return fail(response, 403, "You do not have permission to correct this student's attendance.");
    }
    if (!validObjectId(request.params.recordId)) {
      return fail(response, 400, "recordId must be a valid record ID.");
    }
    const body = request.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return fail(response, 400, "A JSON object is required.");
    }
    const allowed = ["attended", "subjectId", "sessionDate", "sessionCode"];
    const unknown = Object.keys(body).find((field) => !allowed.includes(field));
    if (unknown) return fail(response, 400, `Unsupported field: ${unknown}.`);
    if (Object.keys(body).length === 0) return fail(response, 400, "Provide at least one attendance field to update.");
    if (body.attended !== undefined && typeof body.attended !== "boolean") {
      return fail(response, 400, "attended must be a boolean.");
    }
    const record = await AttendanceRecord.findOne({
      _id: request.params.recordId,
      student: student._id,
    });
    if (!record) return fail(response, 404, "Attendance record not found.");
    const subject = body.subjectId === undefined
      ? null
      : await findActiveSubject(body.subjectId, student.department);
    if (body.subjectId !== undefined && !subject) {
      return fail(response, 400, "Subject is not active in the student's department.");
    }
    const sessionDate = body.sessionDate === undefined ? null : validDate(body.sessionDate);
    if (body.sessionDate !== undefined && !sessionDate) {
      return fail(response, 400, "sessionDate must be a valid YYYY-MM-DD date.");
    }
    const sessionCode = body.sessionCode === undefined ? null : validSessionCode(body.sessionCode);
    if (body.sessionCode !== undefined && !sessionCode) {
      return fail(response, 400, "sessionCode must contain 1 to 40 letters, numbers, spaces, dots, underscores, or hyphens.");
    }
    const previous = {
      attended: record.attended,
      subjectId: idOf(record.subject),
      sessionDate: dateOnly(record.sessionDate),
      sessionCode: record.sessionCode ?? "DEFAULT",
    };
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        if (body.attended !== undefined) record.attended = body.attended;
        if (subject) record.subject = subject._id;
        if (sessionDate) record.sessionDate = sessionDate;
        if (sessionCode) record.sessionCode = sessionCode;
        record.recorder = request.authUser._id;
        await record.save({ session });
        await AuditLog.create([{
          actor: request.authUser._id,
          actorRole: request.authUser.role,
          action: "attendance.record.correct",
          entityType: "AttendanceRecord",
          entityId: idOf(record),
          summary: `Corrected attendance from ${previous.attended ? "present" : "absent"} ${previous.sessionCode} on ${previous.sessionDate} to ${record.attended ? "present" : "absent"} ${record.sessionCode} on ${dateOnly(record.sessionDate)}.`,
          metadata: {
            before: previous,
            after: {
              attended: record.attended,
              subjectId: idOf(record.subject),
              sessionDate: dateOnly(record.sessionDate),
              sessionCode: record.sessionCode,
            },
          },
        }], { session });
      });
    } catch (error) {
      if (error.code === 11000) return fail(response, 409, "Attendance already exists for this student, subject, date, and class session.");
      throw error;
    } finally {
      await session.endSession();
    }
    await recalculateSupportRiskAssessment(student);
    await notifyAttendanceShortage(student);
    response.json({
      data: {
        id: idOf(record),
        attended: record.attended,
        sessionDate: dateOnly(record.sessionDate),
        sessionCode: record.sessionCode,
      },
    });
  },
);

router.post("/students/:studentId/attendance/import", requireCsrf, async (request, response) => {
  const student = await getAuthorizedStudent(request, response);
  if (!student) return;
  if (!(await canRecordAttendance(request.authUser, student))) {
    return fail(response, 403, "You do not have permission to import attendance for this student.");
  }
  const parsed = validateAttendanceCsv(request.body?.csv);
  if (parsed.errors.length) {
    return fail(response, 400, "Attendance CSV contains invalid rows.", { rowErrors: parsed.errors });
  }
  const codes = [...new Set(parsed.rows.map((row) => row.subjectCode))];
  const subjects = await Subject.find({
    department: student.department,
    status: "active",
    code: { $in: codes },
  }).select("_id code name department");
  const subjectByCode = new Map(subjects.map((subject) => [subject.code.toUpperCase(), subject]));
  const rowErrors = [];
  const prepared = [];
  const seen = new Set();
  for (const row of parsed.rows) {
    const subject = subjectByCode.get(row.subjectCode);
    if (!subject) {
      rowErrors.push({ row: row.row, message: `Unknown or inactive subjectCode ${row.subjectCode}.` });
      continue;
    }
    const key = `${idOf(subject)}:${dateOnly(row.sessionDate)}:${row.sessionCode}`;
    if (seen.has(key)) {
      rowErrors.push({ row: row.row, message: "CSV contains a duplicate subjectCode, sessionDate, and sessionCode combination." });
      continue;
    }
    seen.add(key);
    prepared.push({
      row: row.row,
      student: student._id,
      subject: subject._id,
      sessionDate: row.sessionDate,
      sessionCode: row.sessionCode,
      attended: row.attended,
      recorder: request.authUser._id,
    });
  }
  if (rowErrors.length) {
    return fail(response, 400, "Attendance CSV contains invalid rows.", { rowErrors });
  }
  const existing = await AttendanceRecord.find({
    student: student._id,
    subject: { $in: subjects.map((subject) => subject._id) },
    sessionDate: { $in: prepared.map((row) => row.sessionDate) },
    sessionCode: { $in: prepared.map((row) => row.sessionCode) },
  }).select("subject sessionDate sessionCode");
  const existingKeys = new Set(existing.map((record) =>
    `${idOf(record.subject)}:${dateOnly(record.sessionDate)}:${record.sessionCode ?? "DEFAULT"}`));
  for (const row of prepared) {
    if (existingKeys.has(`${idOf(row.subject)}:${dateOnly(row.sessionDate)}:${row.sessionCode}`)) {
      rowErrors.push({ row: row.row, message: "Attendance already exists for this subject, sessionDate, and sessionCode." });
    }
  }
  if (rowErrors.length) {
    return fail(response, 409, "Attendance CSV contains duplicate records.", { rowErrors });
  }
  const session = await mongoose.startSession();
  let inserted;
  try {
    await session.withTransaction(async () => {
      inserted = await AttendanceRecord.insertMany(
        prepared.map(({ row: _row, ...record }) => record),
        { session, ordered: true },
      );
      await AuditLog.insertMany(inserted.map((record) => ({
        actor: request.authUser._id,
        actorRole: request.authUser.role,
        action: "attendance.record.create",
        entityType: "AttendanceRecord",
        entityId: idOf(record),
        summary: `Imported ${record.attended ? "present" : "absent"} attendance for ${record.sessionCode} on ${dateOnly(record.sessionDate)}.`,
      })), { session, ordered: true });
    });
  } catch (error) {
    if (error.code === 11000) {
      return fail(response, 409, "Attendance already exists for one or more imported sessions.");
    }
    throw error;
  } finally {
    await session.endSession();
  }
  await recalculateSupportRiskAssessment(student);
  await notifyAttendanceShortage(student);
  response.status(201).json({
    data: inserted.map((record) => ({
      id: idOf(record),
      subjectId: idOf(record.subject),
      sessionDate: dateOnly(record.sessionDate),
      attended: record.attended,
      recorderId: idOf(request.authUser),
    })),
    imported: inserted.length,
    rowErrors: [],
  });
});

router.get("/students/:studentId/academics", async (request, response) => {
  const student = await getAuthorizedStudent(request, response);
  if (!student) return;
  response.json({ data: await academicData(student) });
});

router.put("/students/:studentId/academics", requireCsrf, async (request, response) => {
  const student = await getAuthorizedStudent(request, response);
  if (!student) return;
  if (!(await canEditAcademic(request.authUser, student))) {
    return fail(response, 403, "You do not have permission to edit this student's academic records.");
  }
  const payload = validateAcademicPayload(request.body);
  if (payload.error) return fail(response, 400, payload.error);
  await replaceAcademicData(student, request.authUser, payload);
  await notifyAcademicConcern(
    student,
    payload.backlogCount > 0 || payload.records.some((record) => record.backlog === true),
  );
  await recalculateSupportRiskAssessment(student);
  response.json({ data: await academicData(student) });
});

export default router;
