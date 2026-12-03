import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import app from "./app.js";
import AcademicRecord from "./models/AcademicRecord.js";
import AttendanceRecord from "./models/AttendanceRecord.js";
import SemesterResult from "./models/SemesterResult.js";
import Student from "./models/Student.js";
import Subject from "./models/Subject.js";
import User from "./models/User.js";
import { signAccessToken } from "./middleware/auth.js";
import {
  buildAcademicChangeEvents,
  calculateAttendanceSummary,
  canAccessAcademicStudent,
  canEditAcademic,
  canRecordAttendance,
  replaceAcademicData,
  resolveStudentProfile,
  validateAcademicPayload,
  validateAttendanceCsv,
  validateSubjectPayload,
} from "./routes/academicRecords.js";

process.env.JWT_SECRET = "test-jwt-secret-that-is-long-enough-for-security";

const ids = {
  student: "64b000000000000000000005",
  otherStudent: "64b000000000000000000006",
  studentProfile: "64b000000000000000000015",
  otherStudentProfile: "64b000000000000000000016",
  department: "64b000000000000000000010",
  subject: "64b000000000000000000020",
};

describe("Phase 5 academic records backend", () => {
  const originals = {};

  before(() => {
    originals.userFindById = User.findById;
    originals.studentFindById = Student.findById;
    originals.studentFindOne = Student.findOne;
  });

  after(() => {
    User.findById = originals.userFindById;
    Student.findById = originals.studentFindById;
    Student.findOne = originals.studentFindOne;
  });

  it("calculates attendance percentage and marks zero-session data as missing", () => {
    assert.deepEqual(calculateAttendanceSummary([]), {
      conductedSessions: 0,
      attendedSessions: 0,
      percentage: null,
      missingData: true,
      thresholdPercentage: null,
      belowThreshold: false,
      eligibilityStatus: "no_records",
      additionalClassesRequired: null,
    });
    const result = calculateAttendanceSummary([
      { attended: true },
      { attended: true },
      { attended: false },
      { attended: false },
    ], 75);
    assert.equal(result.percentage, 50);
    assert.equal(result.belowThreshold, true);
    assert.equal(result.missingData, false);
    assert.equal(result.additionalClassesRequired, 4);
    assert.equal(calculateAttendanceSummary([{ attended: true }]).eligibilityStatus, "unconfigured");
  });

  it("enforces attendance, subject, and academic duplicate indexes", () => {
    const attendanceIndex = AttendanceRecord.schema.indexes().find(
      ([keys, options]) =>
        keys.student === 1 &&
        keys.subject === 1 &&
        keys.sessionDate === 1 &&
        keys.sessionCode === 1 &&
        options.unique,
    );
    assert.ok(attendanceIndex, "attendance must be unique per student, subject, and date");
    assert.ok(Subject.schema.indexes().some(
      ([keys, options]) => keys.department === 1 && keys.code === 1 && options.unique,
    ));
    assert.ok(AcademicRecord.schema.indexes().some(
      ([keys, options]) =>
        keys.student === 1 && keys.subject === 1 && keys.semester === 1 && options.unique,
    ));
    assert.ok(SemesterResult.schema.indexes().some(
      ([keys, options]) =>
        keys.student === 1 &&
        keys.academicYear === 1 &&
        keys.semester === 1 &&
        options.unique,
    ));
    for (const field of [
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
    ]) {
      assert.equal(AcademicRecord.schema.path(field).defaultValue, undefined);
    }
  });

  it("validates academic ranges while preserving omitted values", () => {
    const missingValues = validateAcademicPayload({
      records: [{ subjectId: ids.subject, semester: 1 }],
      semesterResults: [{ semester: 1, academicYear: 1 }],
    });
    assert.equal(missingValues.error, undefined);
    assert.equal("internalMarks" in missingValues.records[0], false);
    assert.equal("backlogCount" in missingValues, false);

    assert.match(validateAcademicPayload({
      records: [{ subjectId: ids.subject, semester: 1, internalMarks: 80, maxMarks: 75 }],
      semesterResults: [],
    }).error, /cannot exceed maxMarks/i);
    assert.match(validateAcademicPayload({
      records: [{ subjectId: ids.subject, semester: 1, assignmentsCompleted: 3, assignmentsTotal: 2 }],
      semesterResults: [],
    }).error, /cannot exceed assignmentsTotal/i);
    assert.match(validateAcademicPayload({
      records: [{ subjectId: ids.subject, semester: 1, backlog: "no" }],
      semesterResults: [],
    }).error, /backlog must be a boolean/i);
    assert.match(validateAcademicPayload({
      records: [],
      semesterResults: [{ semester: 1, academicYear: 1, sgpa: 10.1 }],
    }).error, /sgpa must be from 0 to 10/i);
    assert.equal(validateAcademicPayload({
      records: [],
      semesterResults: [{ semester: 1, academicYear: 1, sgpa: 8.25, cgpa: 7.9, remarks: "Verified" }],
    }).semesterResults[0].remarks, "Verified");
  });

  it("validates assignment and practical marks against their recorded maximums", () => {
    const valid = validateAcademicPayload({
      records: [{
        subjectId: ids.subject,
        semester: 2,
        assignmentMarks: 18.5,
        assignmentMaxMarks: 20,
        assignmentsCompleted: 4,
        assignmentsTotal: 5,
        practicalMarks: 27,
        practicalMaxMarks: 30,
        academicRemarks: "Consistent progress",
        improvementRecommendations: "Continue lab practice",
      }],
      semesterResults: [],
    });
    assert.equal(valid.error, undefined);
    assert.equal(valid.records[0].practicalMarks, 27);
    assert.equal(valid.records[0].assignmentsCompleted, 4);

    assert.match(validateAcademicPayload({
      records: [{
        subjectId: ids.subject,
        semester: 2,
        assignmentMarks: 21,
        assignmentMaxMarks: 20,
      }],
      semesterResults: [],
    }).error, /assignmentMarks cannot exceed assignmentMaxMarks/i);
    assert.match(validateAcademicPayload({
      records: [{
        subjectId: ids.subject,
        semester: 2,
        practicalMarks: 31,
        practicalMaxMarks: 30,
      }],
      semesterResults: [],
    }).error, /practicalMarks cannot exceed practicalMaxMarks/i);
    assert.match(validateAcademicPayload({
      records: [{
        subjectId: ids.subject,
        semester: 2,
        improvementRecommendations: "a".repeat(1001),
      }],
      semesterResults: [],
    }).error, /1000 characters or fewer/i);
  });

  it("plans an audit event for each academic record change and none for unchanged values", () => {
    const existing = [{
      _id: "64b000000000000000000030",
      subject: ids.subject,
      semester: 1,
      internalMarks: 8,
      maxMarks: 10,
    }];
    const unchanged = buildAcademicChangeEvents({
      studentId: ids.studentProfile,
      existingRecords: existing,
      records: [{ subjectId: ids.subject, semester: 1, internalMarks: 8, maxMarks: 10 }],
      existingSemesterResults: [],
      semesterResults: [],
      existingBacklogCount: null,
    });

    assert.deepEqual(unchanged, []);

    const changed = buildAcademicChangeEvents({
      studentId: ids.studentProfile,
      existingRecords: existing,
      records: [{ subjectId: ids.subject, semester: 1, internalMarks: 9, maxMarks: 10 }],
      existingSemesterResults: [],
      semesterResults: [{ semester: 1, academicYear: 1, percentage: 80 }],
      existingBacklogCount: null,
      backlogCount: 0,
    });
    assert.deepEqual(changed.map((event) => event.action), [
      "academic.record.update",
      "academic.semester-result.create",
      "academic.backlog-count.update",
    ]);
    assert.deepEqual(changed[0].metadata, {
      before: {
        subjectId: ids.subject,
        semester: 1,
        internalMarks: 8,
        maxMarks: 10,
        assignmentMarks: null,
        assignmentMaxMarks: null,
        assignmentsCompleted: null,
        assignmentsTotal: null,
        practicalMarks: null,
        practicalMaxMarks: null,
        backlog: null,
        academicRemarks: null,
        improvementRecommendations: null,
        previousPerformance: null,
      },
      after: {
        subjectId: ids.subject,
        semester: 1,
        internalMarks: 9,
        maxMarks: 10,
        assignmentMarks: null,
        assignmentMaxMarks: null,
        assignmentsCompleted: null,
        assignmentsTotal: null,
        practicalMarks: null,
        practicalMaxMarks: null,
        backlog: null,
        academicRemarks: null,
        improvementRecommendations: null,
        previousPerformance: null,
      },
    });
  });

  it("writes multiple academic audit events with ordered session-aware Mongoose create", async () => {
    const calls = [];
    const session = {
      async withTransaction(operation) { return operation(); },
      async endSession() {},
    };
    const query = (value) => ({
      select() { return Promise.resolve(value); },
      session() { return Promise.resolve(value); },
    });
    const models = {
      Subject: { find: () => query([{ _id: ids.subject }]) },
      AcademicRecord: {
        find: () => query([]),
        async updateOne(...args) { calls.push(["academic", ...args]); },
        async deleteOne(...args) { calls.push(["academic-delete", ...args]); },
      },
      SemesterResult: {
        find: () => query([]),
        async updateOne(...args) { calls.push(["semester", ...args]); },
        async deleteOne(...args) { calls.push(["semester-delete", ...args]); },
      },
      StudentAcademicSummary: {
        findOne: () => query(null),
        async updateOne(...args) { calls.push(["summary", ...args]); },
      },
      AuditLog: {
        async create(...args) { calls.push(["audit", ...args]); },
      },
      async startSession() { return session; },
    };

    await replaceAcademicData(
      { _id: ids.studentProfile, department: ids.department },
      { _id: "64b000000000000000000031" },
      {
        records: [{ subjectId: ids.subject, semester: 1, internalMarks: 8, maxMarks: 10 }],
        semesterResults: [{ semester: 1, academicYear: 1, percentage: 80 }],
        backlogCount: 0,
      },
      models,
    );

    const auditCall = calls.find(([operation]) => operation === "audit");
    assert.ok(auditCall);
    assert.ok(Array.isArray(auditCall[1]));
    assert.ok(auditCall[1].length > 1);
    assert.deepEqual(auditCall[2], { session, ordered: true });
  });

  it("parses attendance CSV values and returns useful per-row validation errors", () => {
    const parsed = validateAttendanceCsv([
      "subjectCode,sessionDate,attended",
      "CS101,2026-03-01,yes",
      "CS101,2026-03-01,no",
      "MATH1,2026-02-30,true",
      "PHY1,2026-03-02,maybe",
    ].join("\n"));
    assert.equal(parsed.rows.length, 1);
    assert.deepEqual(parsed.rows[0], {
      row: 2,
      subjectCode: "CS101",
      sessionDate: new Date("2026-03-01T00:00:00.000Z"),
      sessionCode: "DEFAULT",
      attended: true,
    });
    assert.deepEqual(parsed.errors.map((error) => error.row), [3, 4, 5]);
    assert.match(validateAttendanceCsv("code,date,present\nA,2026-01-01,true").errors[0].message, /headers/i);
    const sessions = validateAttendanceCsv([
      "subjectCode,sessionDate,sessionCode,attended",
      "CS101,2026-03-01,Lecture 1,yes",
      "CS101,2026-03-01,Lecture 2,no",
    ].join("\n"));
    assert.equal(sessions.errors.length, 0);
    assert.deepEqual(sessions.rows.map((row) => row.sessionCode), ["LECTURE 1", "LECTURE 2"]);
  });

  it("scopes record reads and writes to the authenticated student and assigned mentor", async () => {
    const student = {
      _id: ids.studentProfile,
      user: ids.student,
      department: ids.department,
    };
    const self = { _id: ids.student, role: "Student", department: ids.department };
    const other = { ...self, _id: ids.otherStudent };
    assert.equal(await canAccessAcademicStudent(self, student), true);
    assert.equal(await canAccessAcademicStudent(other, student), false);
    assert.equal(await canEditAcademic(self, student), false);

    const mentor = {
      _id: "64b000000000000000000004",
      role: "Faculty/Mentor",
      department: ids.department,
    };
    const assignmentModel = { exists: async () => ({ _id: "assignment" }) };
    const assigned = await canAccessAcademicStudent(mentor, student, assignmentModel);
    assert.equal(assigned, true);
    assert.equal(await canEditAcademic(mentor, student, assignmentModel), true);
    assert.equal(await canRecordAttendance(mentor, student, assignmentModel), true);
    assert.equal(await canEditAcademic(mentor, student, { exists: async () => null }), false);
    assert.equal(await canRecordAttendance(mentor, student, { exists: async () => null }), false);

    const principal = { role: "Principal" };
    assert.equal(await canAccessAcademicStudent(principal, student), true);
    assert.equal(await canEditAcademic(principal, student), false);
    assert.equal(await canRecordAttendance(principal, student), false);
  });

  it("resolves a student through either the Student profile ID or linked User ID", async () => {
    const profile = { _id: ids.studentProfile, user: ids.student };
    const model = {
      findById: async (id) => id === ids.studentProfile ? profile : null,
      findOne: async ({ user }) => user === ids.student ? profile : null,
    };
    assert.equal(await resolveStudentProfile(ids.studentProfile, model), profile);
    assert.equal(await resolveStudentProfile(ids.student, model), profile);
  });

  it("rejects a cross-student academic read at the API boundary", async () => {
    const user = {
      _id: ids.student,
      role: "Student",
      department: ids.department,
      status: "active",
      tokenVersion: 0,
    };
    const profile = {
      _id: ids.otherStudentProfile,
      user: ids.otherStudent,
      department: ids.department,
    };
    User.findById = (id) => {
      const query = Promise.resolve(id === ids.student ? user : null);
      query.select = () => query;
      return query;
    };
    Student.findById = async (id) => id === profile._id ? profile : null;
    Student.findOne = async ({ user: userId }) => userId === ids.otherStudent ? profile : null;
    const response = await request(app)
      .get(`/api/students/${ids.otherStudentProfile}/academics`)
      .set("Cookie", `mentor_session=${signAccessToken(user)}`);
    assert.equal(response.status, 403);
    assert.match(response.body.message, /access to this student/i);
    const userIdResponse = await request(app)
      .get(`/api/students/${ids.otherStudent}/academics`)
      .set("Cookie", `mentor_session=${signAccessToken(user)}`);
    assert.equal(userIdResponse.status, 403);
  });

  it("protects the attendance management API and rejects student roles", async () => {
    const user = {
      _id: ids.student,
      role: "Student",
      department: ids.department,
      status: "active",
      tokenVersion: 0,
    };
    User.findById = () => {
      const query = Promise.resolve(user);
      query.select = () => query;
      return query;
    };
    const unauthenticated = await request(app).get("/api/attendance/management/students");
    assert.equal(unauthenticated.status, 401);
    const forbidden = await request(app)
      .get("/api/attendance/management/students")
      .set("Cookie", `mentor_session=${signAccessToken(user)}`);
    assert.equal(forbidden.status, 403);

    user.role = "Principal";
    const csrf = await request(app).get("/api/auth/csrf");
    const principalWrite = await request(app)
      .post("/api/attendance/management")
      .set("Cookie", `mentor_session=${signAccessToken(user)}; ${csrf.headers["set-cookie"][0].split(";")[0]}`)
      .set("X-CSRF-Token", csrf.body.csrfToken)
      .send({});
    assert.equal(principalWrite.status, 403);
    assert.match(principalWrite.body.message, /permission to record group attendance/i);
  });

  it("validates department-scoped subject creation inputs", () => {
    assert.deepEqual(validateSubjectPayload({
      departmentId: ids.department,
      code: "cs-101",
      name: "Programming",
    }), {
      departmentId: ids.department,
      code: "CS-101",
      name: "Programming",
    });
    assert.match(validateSubjectPayload({ code: "!", name: "Invalid" }).error, /code/i);
  });
});
