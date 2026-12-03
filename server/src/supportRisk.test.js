import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import request from "supertest";
import app from "./app.js";
import AcademicRecord from "./models/AcademicRecord.js";
import AcademicSettings from "./models/AcademicSettings.js";
import AttendanceRecord from "./models/AttendanceRecord.js";
import Department from "./models/Department.js";
import MentorAssignment from "./models/MentorAssignment.js";
import Student from "./models/Student.js";
import StudentAcademicSummary from "./models/StudentAcademicSummary.js";
import SemesterResult from "./models/SemesterResult.js";
import SupportRiskAssessment from "./models/SupportRiskAssessment.js";
import User from "./models/User.js";
import { signAccessToken } from "./middleware/auth.js";
import { buildMentorRiskScope } from "./routes/supportRisk.js";
import {
  DEFAULT_SUPPORT_RISK_RULES,
  calculateSupportRisk,
  collectSupportRiskData,
  collectSupportRiskMetrics,
  getSupportRiskRules,
  recalculateSupportRiskAssessment,
} from "./services/supportRisk.js";

process.env.JWT_SECRET = "test-jwt-secret-that-is-long-enough-for-security";

const completeMetrics = () => ({
  attendancePercentage: 100,
  internalAssessmentPercentage: 100,
  assignmentCompletionPercentage: 100,
  backlogCount: 0,
});

function factorPoints(result, component) {
  return result.contributingFactors.find((factor) => factor.component === component).points;
}

for (const [value, points] of [
  [85, 0],
  [84.99, 10],
  [75, 10],
  [74.99, 25],
  [60, 25],
  [59.99, 40],
  [0, 40],
]) {
  test(`attendance support-risk threshold ${value}%`, () => {
    const result = calculateSupportRisk({ ...completeMetrics(), attendancePercentage: value });
    assert.equal(factorPoints(result, "attendance"), points);
  });
}

for (const [value, points] of [
  [70, 0],
  [69.99, 10],
  [50, 10],
  [49.99, 20],
  [35, 20],
  [34.99, 30],
  [0, 30],
]) {
  test(`internal assessment support-risk threshold ${value}%`, () => {
    const result = calculateSupportRisk({
      ...completeMetrics(),
      internalAssessmentPercentage: value,
    });
    assert.equal(factorPoints(result, "internalAssessment"), points);
  });
}

for (const [value, points] of [
  [80, 0],
  [79.99, 10],
  [50, 10],
  [49.99, 15],
  [0, 15],
]) {
  test(`assignment support-risk threshold ${value}%`, () => {
    const result = calculateSupportRisk({
      ...completeMetrics(),
      assignmentCompletionPercentage: value,
    });
    assert.equal(factorPoints(result, "assignment"), points);
  });
}

for (const [value, points] of [[0, 0], [1, 5], [2, 10], [10, 10]]) {
  test(`backlog support-risk threshold ${value}`, () => {
    const result = calculateSupportRisk({ ...completeMetrics(), backlogCount: value });
    assert.equal(factorPoints(result, "backlog"), points);
  });
}

test("missing required data produces Insufficient Data without assigning zero points", () => {
  const result = calculateSupportRisk({
    ...completeMetrics(),
    attendancePercentage: null,
  });
  assert.equal(result.score, null);
  assert.equal(result.category, "Insufficient Data");
  assert.deepEqual(result.missingComponents, ["attendance"]);
  assert.equal(factorPoints(result, "attendance"), null);
});

test("invalid percentages and backlog counts are rejected", () => {
  for (const value of [-0.01, 100.01, Number.NaN]) {
    assert.throws(
      () => calculateSupportRisk({ ...completeMetrics(), attendancePercentage: value }),
      /attendancePercentage/,
    );
  }
  assert.throws(
    () => calculateSupportRisk({ ...completeMetrics(), backlogCount: 1.5 }),
    /backlogCount/,
  );
});

test("the total is capped at 100", () => {
  const rules = {
    version: "cap-test",
    ...Object.fromEntries(
      Object.entries(DEFAULT_SUPPORT_RISK_RULES).map(([component, entries]) => [
        component,
        entries.map((entry) => ({ ...entry, points: 100 })),
      ]),
    ),
  };
  const result = calculateSupportRisk({
    attendancePercentage: 0,
    internalAssessmentPercentage: 0,
    assignmentCompletionPercentage: 0,
    backlogCount: 10,
  }, rules);
  assert.equal(result.score, 100);
});

test("threshold overrides carry a required rule version", () => {
  const rules = getSupportRiskRules({
    SUPPORT_RISK_RULE_VERSION: "department-v2",
    SUPPORT_RISK_RULES_JSON: JSON.stringify({
      attendance: [
        { min: 90, points: 0 },
        { min: 80, points: 10 },
        { min: 60, points: 25 },
        { min: 0, points: 40 },
      ],
    }),
  });
  assert.equal(rules.version, "department-v2");
  assert.equal(
    factorPoints(calculateSupportRisk({ ...completeMetrics(), attendancePercentage: 85 }, rules), "attendance"),
    10,
  );
  assert.throws(
    () => getSupportRiskRules({ SUPPORT_RISK_RULES_JSON: "{broken" }),
    /valid JSON/,
  );
});

function findModel(rows) {
  return {
    find: () => ({
      select() { return this; },
      populate() { return this; },
      sort() { return this; },
      then(resolve, reject) {
        return Promise.resolve(rows).then(resolve, reject);
      },
    }),
  };
}

function settingsModel(settings = null) {
  return {
    findOne: () => ({
      sort() { return this; },
      select() { return this; },
      lean: async () => settings,
    }),
  };
}

test("source metrics are calculated from attendance and complete academic records", async () => {
  const metrics = await collectSupportRiskMetrics("student-1", {
    AttendanceRecord: findModel([
      { attended: true, sessionDate: new Date("2026-09-01") },
      { attended: false, sessionDate: new Date("2026-09-02") },
    ]),
    AcademicRecord: findModel([
      {
        internalMarks: 30,
        maxMarks: 50,
        assignmentsCompleted: 3,
        assignmentsTotal: 4,
        backlog: false,
      },
      {
        internalMarks: 40,
        maxMarks: 50,
        assignmentsCompleted: 1,
        assignmentsTotal: 2,
        backlog: true,
      },
    ]),
    StudentAcademicSummary: {
      findOne: () => ({ select: async () => null }),
    },
    AcademicSettings: settingsModel(),
    SemesterResult: findModel([]),
  });
  assert.deepEqual(metrics, {
    attendancePercentage: 50,
    internalAssessmentPercentage: 70,
    assignmentCompletionPercentage: 66.67,
    backlogCount: 1,
  });
});

test("partial academic records remain unavailable instead of becoming zero", async () => {
  const metrics = await collectSupportRiskMetrics("student-1", {
    AttendanceRecord: findModel([]),
    AcademicRecord: findModel([{
      internalMarks: 20,
      maxMarks: 40,
      assignmentsCompleted: null,
      assignmentsTotal: null,
      backlog: null,
    }]),
    StudentAcademicSummary: {
      findOne: () => ({ select: async () => null }),
    },
    AcademicSettings: settingsModel(),
    SemesterResult: findModel([]),
  });
  assert.equal(metrics.attendancePercentage, null);
  assert.equal(metrics.assignmentCompletionPercentage, null);
  assert.equal(metrics.backlogCount, null);
});

test("assessment reports actual maximum score, configured thresholds, and factor completeness", () => {
  const result = calculateSupportRisk(completeMetrics());
  assert.equal(result.maximumScore, 95);
  assert.deepEqual(result.completeness, {
    availableFactors: 4,
    totalFactors: 4,
    percentage: 100,
  });
  const attendance = result.contributingFactors.find((factor) => factor.component === "attendance");
  assert.equal(attendance.maximumPoints, 40);
  assert.deepEqual(attendance.thresholds[0], { minimum: 85, points: 0 });

  const incomplete = calculateSupportRisk({
    ...completeMetrics(),
    attendancePercentage: null,
    sourceDetails: {
      attendance: { dataStatus: "incomplete", details: { incompleteRecordCount: 1 } },
    },
  });
  assert.equal(incomplete.score, null);
  assert.equal(incomplete.contributingFactors[0].dataStatus, "incomplete");
  assert.deepEqual(incomplete.incompleteComponents, ["attendance"]);
});

test("source diagnostics retain subject coverage, missing fields, periods, and configured attendance rule", async () => {
  const { metrics, sourceDetails } = await collectSupportRiskData("student-1", {
    AttendanceRecord: findModel([
      {
        attended: true,
        subject: { _id: "subject-1", code: "CS101", name: "Programming" },
        sessionDate: new Date("2026-09-01T00:00:00Z"),
      },
      {
        attended: false,
        subject: { _id: "subject-1", code: "CS101", name: "Programming" },
        sessionDate: new Date("2026-09-03T00:00:00Z"),
      },
    ]),
    AcademicRecord: findModel([{
      subject: { _id: "subject-1", code: "CS101", name: "Programming" },
      semester: 2,
      internalMarks: null,
      maxMarks: 50,
      assignmentsCompleted: 2,
      assignmentsTotal: 4,
      backlog: true,
    }]),
    StudentAcademicSummary: {
      findOne: () => ({ select: async () => null }),
    },
    AcademicSettings: settingsModel({
      minimumAttendancePercentage: 75,
      academicYear: "2026-2027",
      semester: "Odd",
    }),
    SemesterResult: findModel([]),
  });

  assert.equal(metrics.attendancePercentage, 50);
  assert.equal(metrics.internalAssessmentPercentage, null);
  assert.equal(metrics.assignmentCompletionPercentage, 50);
  assert.equal(metrics.backlogCount, 1);
  assert.equal(sourceDetails.attendance.dataStatus, "available");
  assert.equal(sourceDetails.attendance.details.attendedCount, 1);
  assert.equal(sourceDetails.attendance.details.absentCount, 1);
  assert.equal(sourceDetails.attendance.details.subjects[0].code, "CS101");
  assert.equal(sourceDetails.attendance.details.minimumAttendancePercentage, 75);
  assert.equal(sourceDetails.internalAssessment.dataStatus, "incomplete");
  assert.deepEqual(sourceDetails.internalAssessment.details.missingFields[0].fields, ["internalMarks"]);
  assert.equal(sourceDetails.assignment.details.pending, 2);
  assert.equal(sourceDetails.assignment.details.dueDateTrackingAvailable, false);
  assert.equal(sourceDetails.backlog.details.source, "academicRecords");
  assert.equal(sourceDetails.backlog.details.affectedBySemester[0].semester, 2);
});

test("conflicting backlog summaries are marked incomplete instead of choosing a misleading count", async () => {
  const { metrics, sourceDetails } = await collectSupportRiskData("student-1", {
    AttendanceRecord: findModel([]),
    AcademicRecord: findModel([
      { semester: 1, backlog: true },
      { semester: 2, backlog: false },
    ]),
    StudentAcademicSummary: {
      findOne: () => ({ select: async () => ({ backlogCount: 0 }) }),
    },
    AcademicSettings: settingsModel(),
    SemesterResult: findModel([]),
  });

  assert.equal(metrics.backlogCount, null);
  assert.equal(sourceDetails.backlog.dataStatus, "incomplete");
  assert.equal(sourceDetails.backlog.details.conflict, true);
  assert.equal(sourceDetails.backlog.details.derivedCount, 1);
});

test("semester performance trends use only complete recorded subject marks", async () => {
  const { sourceDetails } = await collectSupportRiskData("student-1", {
    AttendanceRecord: findModel([]),
    AcademicRecord: findModel([
      {
        semester: 1,
        internalMarks: 20,
        maxMarks: 40,
        assignmentsCompleted: 1,
        assignmentsTotal: 2,
        backlog: false,
      },
      {
        semester: 2,
        internalMarks: 40,
        maxMarks: 50,
        assignmentsCompleted: 2,
        assignmentsTotal: 2,
        backlog: false,
      },
    ]),
    StudentAcademicSummary: {
      findOne: () => ({ select: async () => ({ backlogCount: 0 }) }),
    },
    AcademicSettings: settingsModel(),
    SemesterResult: findModel([
      { academicYear: 1, semester: 1, percentage: 60, result: "Pass" },
      { academicYear: 1, semester: 2, percentage: 72, result: "Pass" },
    ]),
  });

  assert.deepEqual(sourceDetails.internalAssessment.details.semesterTrend, [
    { semester: 1, percentage: 50 },
    { semester: 2, percentage: 80 },
  ]);
  assert.deepEqual(sourceDetails.internalAssessment.details.semesterResultTrend, [
    { academicYear: 1, semester: 1, percentage: 60 },
    { academicYear: 1, semester: 2, percentage: 72 },
  ]);
});

test("recalculation persists changed source scores and the current rule version", async () => {
  let attendance = [{ attended: true, sessionDate: new Date("2026-09-01") }];
  let storedAssessment;
  const models = {
    AttendanceRecord: findModel(attendance),
    AcademicRecord: findModel([{
      internalMarks: 80,
      maxMarks: 100,
      assignmentsCompleted: 8,
      assignmentsTotal: 10,
      backlog: false,
    }]),
    StudentAcademicSummary: {
      findOne: () => ({ select: async () => ({ backlogCount: 0 }) }),
    },
    AcademicSettings: settingsModel(),
    SemesterResult: findModel([
      { academicYear: 1, semester: 1, percentage: 60, result: "Pass" },
      { academicYear: 1, semester: 2, percentage: 72, result: "Pass" },
    ]),
    SupportRiskAssessment: {
      findOneAndUpdate: async (_filter, update) => {
        storedAssessment = update.$set;
        return storedAssessment;
      },
    },
  };
  const rules = getSupportRiskRules({ SUPPORT_RISK_RULE_VERSION: "phase8-v2" });
  const initial = await recalculateSupportRiskAssessment({ _id: "student-1" }, models, rules);
  assert.equal(initial.score, 0);
  assert.equal(initial.ruleVersion, "phase8-v2");

  attendance = [{ attended: false, sessionDate: new Date("2026-09-01") }];
  models.AttendanceRecord = findModel(attendance);
  const updated = await recalculateSupportRiskAssessment({ _id: "student-1" }, models, rules);
  assert.equal(updated.score, 40);
  assert.equal(storedAssessment.score, 40);
  assert.equal(updated.ruleVersion, "phase8-v2");
});

test("mentor risk-list queries constrain both active assignments and students to the mentor department", async () => {
  const originals = {
    userFindById: User.findById,
    assignmentFind: MentorAssignment.find,
    studentCount: Student.countDocuments,
    studentFind: Student.find,
  };
  const departmentId = new mongoose.Types.ObjectId("64b000000000000000000010");
  const studentUserId = new mongoose.Types.ObjectId("64b000000000000000000020");
  const mentor = {
    _id: new mongoose.Types.ObjectId("64b000000000000000000030"),
    role: "Faculty/Mentor",
    status: "active",
    tokenVersion: 0,
    department: departmentId,
  };
  let assignmentFilter;
  let studentFilter;
  const query = (value) => ({
    select() { return this; },
    sort() { return this; },
    limit() { return this; },
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
  });
  User.findById = () => query(mentor);
  MentorAssignment.find = (filter) => {
    assignmentFilter = filter;
    return query([{ student: studentUserId }]);
  };
  Student.countDocuments = async (filter) => {
    studentFilter = filter;
    return 0;
  };
  Student.find = () => query([]);

  try {
    const response = await request(app)
      .get("/api/support/risk-assessments")
      .set("Cookie", `mentor_session=${signAccessToken(mentor)}`);

    assert.equal(response.status, 200);
    assert.deepEqual(assignmentFilter, {
      mentor: mentor._id,
      department: departmentId,
      active: true,
    });
    assert.deepEqual(studentFilter, {
      status: "active",
      department: departmentId,
      user: { $in: [studentUserId] },
    });
  } finally {
    User.findById = originals.userFindById;
    MentorAssignment.find = originals.assignmentFind;
    Student.countDocuments = originals.studentCount;
    Student.find = originals.studentFind;
  }
});

test("mentor risk scope includes the current department in both query boundaries", () => {
  const scope = buildMentorRiskScope({
    _id: "mentor-1",
    department: "department-current",
  });
  assert.deepEqual(scope, {
    assignments: {
      mentor: "mentor-1",
      department: "department-current",
      active: true,
    },
    students: {
      status: "active",
      department: "department-current",
    },
  });
});

test("student assessment derives its owner from the authenticated account and rejects client identity filters", async () => {
  const originals = {
    userFindById: User.findById,
    studentFindOne: Student.findOne,
    departmentFindById: Department.findById,
    attendanceFind: AttendanceRecord.find,
    academicFind: AcademicRecord.find,
    semesterResultFind: SemesterResult.find,
    summaryFindOne: StudentAcademicSummary.findOne,
    settingsFindOne: AcademicSettings.findOne,
    assessmentFindOneAndUpdate: SupportRiskAssessment.findOneAndUpdate,
  };
  const studentUserId = new mongoose.Types.ObjectId("64b000000000000000000041");
  const studentProfileId = new mongoose.Types.ObjectId("64b000000000000000000042");
  const departmentId = new mongoose.Types.ObjectId("64b000000000000000000043");
  const authenticatedStudent = {
    _id: studentUserId,
    role: "Student",
    status: "active",
    tokenVersion: 0,
  };
  const fakeQuery = (value) => ({
    select() { return this; },
    sort() { return this; },
    populate() { return this; },
    lean() { return Promise.resolve(value); },
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
  });
  let studentFilter;
  let attendanceFilter;
  let academicFilter;
  let semesterResultFilter;

  User.findById = () => fakeQuery(authenticatedStudent);
  Student.findOne = (filter) => {
    studentFilter = filter;
    return fakeQuery({
      _id: studentProfileId,
      user: studentUserId,
      department: departmentId,
      status: "active",
    });
  };
  Department.findById = () => fakeQuery({ name: "Computing", code: "COMP" });
  AttendanceRecord.find = (filter) => {
    attendanceFilter = filter;
    return fakeQuery([]);
  };
  AcademicRecord.find = (filter) => {
    academicFilter = filter;
    return fakeQuery([]);
  };
  SemesterResult.find = (filter) => {
    semesterResultFilter = filter;
    return fakeQuery([]);
  };
  StudentAcademicSummary.findOne = () => fakeQuery(null);
  AcademicSettings.findOne = () => fakeQuery(null);
  SupportRiskAssessment.findOneAndUpdate = async (_filter, update) => update.$set;

  try {
    const cookie = `mentor_session=${signAccessToken(authenticatedStudent)}`;
    const response = await request(app)
      .get("/api/student/risk-explanation")
      .set("Cookie", cookie);

    assert.equal(response.status, 200);
    assert.deepEqual(studentFilter, { user: studentUserId, status: "active" });
    assert.deepEqual(attendanceFilter, { student: studentProfileId });
    assert.deepEqual(academicFilter, { student: studentProfileId });
    assert.deepEqual(semesterResultFilter, { student: studentProfileId });
    assert.equal(response.body.assessment.score, null);
    assert.equal(response.body.assessment.status, "insufficient");
    assert.equal(response.body.assessment.maximumScore, 95);

    const forgedIdentity = await request(app)
      .get("/api/student/risk-explanation?studentId=64b000000000000000000099")
      .set("Cookie", cookie);
    assert.equal(forgedIdentity.status, 400);
    assert.match(forgedIdentity.body.message, /unsupported assessment filter/i);

    const unauthenticated = await request(app).get("/api/student/risk-explanation");
    assert.equal(unauthenticated.status, 401);
  } finally {
    User.findById = originals.userFindById;
    Student.findOne = originals.studentFindOne;
    Department.findById = originals.departmentFindById;
    AttendanceRecord.find = originals.attendanceFind;
    AcademicRecord.find = originals.academicFind;
    SemesterResult.find = originals.semesterResultFind;
    StudentAcademicSummary.findOne = originals.summaryFindOne;
    AcademicSettings.findOne = originals.settingsFindOne;
    SupportRiskAssessment.findOneAndUpdate = originals.assessmentFindOneAndUpdate;
  }
});
