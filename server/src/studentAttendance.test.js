import assert from "node:assert/strict";
import { test } from "node:test";
import request from "supertest";
import app from "./app.js";
import Department from "./models/Department.js";
import AcademicSettings from "./models/AcademicSettings.js";
import AttendanceRecord from "./models/AttendanceRecord.js";
import Student from "./models/Student.js";
import Subject from "./models/Subject.js";
import User from "./models/User.js";
import { signAccessToken } from "./middleware/auth.js";

process.env.JWT_SECRET = "test-jwt-secret-that-is-long-enough-for-security";

const ids = {
  studentUser: "64b000000000000000000005",
  otherStudentUser: "64b000000000000000000006",
  studentProfile: "64b000000000000000000015",
  subject: "64b000000000000000000020",
  department: "64b000000000000000000010",
  adminUser: "64b000000000000000000001",
};

const studentUser = {
  _id: ids.studentUser,
  role: "Student",
  department: ids.department,
  status: "active",
  tokenVersion: 0,
};
const adminUser = {
  _id: ids.adminUser,
  role: "Admin",
  department: null,
  status: "active",
  tokenVersion: 0,
};

const profile = {
  _id: ids.studentProfile,
  user: ids.studentUser,
  department: ids.department,
  status: "active",
};

function query(value) {
  return {
    select() { return this; },
    sort() { return this; },
    lean() { return Promise.resolve(value); },
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
  };
}

test("serves only authenticated student attendance and validates filters", async () => {
  const originals = {
    userFindById: User.findById,
    studentFindOne: Student.findOne,
    departmentFindById: Department.findById,
    subjectExists: Subject.exists,
    subjectFind: Subject.find,
    academicSettingsFindOne: AcademicSettings.findOne,
    attendanceAggregate: AttendanceRecord.aggregate,
  };
  const captured = [];
  const facets = [{
    summary: [{ totalClasses: 2, attendedClasses: 1 }],
    subjects: [{
      subjectId: ids.subject,
      subjectCode: "CS101",
      subjectName: "Programming",
      totalClasses: 2,
      attendedClasses: 1,
    }],
    monthlyTrend: [{ _id: "2026-10", totalClasses: 2, attendedClasses: 1 }],
    calendar: [{ _id: "2026-10-12", totalClasses: 2, attendedClasses: 1 }],
    records: [{
      id: "64b000000000000000000090",
      sessionDate: "2026-10-12",
      attended: true,
      status: "Present",
      subject: { code: "CS101", name: "Programming" },
      recorder: { name: "Mentor" },
      recordedAt: "2026-10-12T08:00:00.000Z",
    }],
    count: [{ totalRecords: 2 }],
  }];
  try {
    User.findById = (id) => query(id === ids.adminUser ? adminUser : studentUser);
    Department.findById = () => ({
      select() { return this; },
      lean() { return Promise.resolve({ _id: ids.department, name: "Computing", code: "CS" }); },
    });
    Student.findOne = (filter) => {
      captured.push(["student", filter]);
      return query(profile);
    };
    Subject.exists = async (filter) => filter._id === ids.subject ? { _id: ids.subject } : null;
    Subject.find = (filter) => {
      captured.push(["subjects", filter]);
      return {
        select() { return this; },
        sort() { return this; },
        lean() { return Promise.resolve([{ _id: ids.subject, code: "CS101", name: "Programming" }]); },
      };
    };
    AcademicSettings.findOne = () => query({ minimumAttendancePercentage: 75 });
    AttendanceRecord.aggregate = async (pipeline) => {
      captured.push(["aggregate", pipeline]);
      return facets;
    };

    const unauthenticated = await request(app).get("/api/student/attendance");
    assert.equal(unauthenticated.status, 401);

    const studentCookie = `mentor_session=${signAccessToken(studentUser)}`;
    const withClientStudentId = await request(app)
      .get(`/api/student/attendance?subjectId=${ids.subject}&from=2026-10-01&to=2026-10-31&status=present&page=2&pageSize=10&studentId=${ids.otherStudentUser}`)
      .set("Cookie", studentCookie);
    assert.equal(withClientStudentId.status, 400);
    assert.match(withClientStudentId.body.message, /unsupported attendance filter/i);

    const filtered = await request(app)
      .get(`/api/student/attendance?subjectId=${ids.subject}&from=2026-10-01&to=2026-10-31&page=2&pageSize=10`)
      .set("Cookie", studentCookie);
    assert.equal(filtered.status, 200);
    assert.deepEqual(captured.find(([type]) => type === "student")[1], {
      user: ids.studentUser,
      status: "active",
    });
    const pipeline = captured.find(([type]) => type === "aggregate")[1];
    const match = pipeline[0].$match;
    assert.equal(match.student.toString(), ids.studentProfile);
    assert.equal(match.subject.toString(), ids.subject);
    assert.equal("attended" in match, false);
    assert.equal(match.sessionDate.$gte.toISOString(), "2026-10-01T00:00:00.000Z");
    assert.equal(match.sessionDate.$lt.toISOString(), "2026-11-01T00:00:00.000Z");
    assert.ok(filtered.body.summary, JSON.stringify(filtered.body));
    assert.equal(filtered.body.summary.percentage, 50);
    assert.equal(filtered.body.summary.additionalClassesRequired, 2);
    assert.equal(filtered.body.records[0].status, "Present");
    assert.equal(filtered.body.records[0].recorder.name, "Mentor");
    assert.equal(filtered.body.thresholdPercentage, 75);
    assert.deepEqual(filtered.body.pagination, {
      page: 2,
      pageSize: 10,
      totalRecords: 2,
      totalPages: 1,
    });

    const presentOnly = await request(app)
      .get("/api/student/attendance?status=present")
      .set("Cookie", studentCookie);
    assert.equal(presentOnly.status, 200);
    const presentPipeline = captured.filter(([type]) => type === "aggregate").at(-1)[1];
    assert.equal(presentPipeline[0].$match.attended, true);

    const oneClassSession = await request(app)
      .get("/api/student/attendance?sessionCode=lecture%201")
      .set("Cookie", studentCookie);
    assert.equal(oneClassSession.status, 200);
    const sessionPipeline = captured.filter(([type]) => type === "aggregate").at(-1)[1];
    assert.equal(sessionPipeline[0].$match.sessionCode, "LECTURE 1");

    const invalidStatus = await request(app)
      .get("/api/student/attendance?status=late")
      .set("Cookie", studentCookie);
    assert.equal(invalidStatus.status, 400);
    const invalidSession = await request(app)
      .get("/api/student/attendance?sessionCode=bad%2Fsession")
      .set("Cookie", studentCookie);
    assert.equal(invalidSession.status, 400);
    const invalidDateRange = await request(app)
      .get("/api/student/attendance?from=2026-11-01&to=2026-10-01")
      .set("Cookie", studentCookie);
    assert.equal(invalidDateRange.status, 400);

    const forbidden = await request(app)
      .get("/api/student/attendance")
      .set("Cookie", `mentor_session=${signAccessToken(adminUser)}`);
    assert.equal(forbidden.status, 403);
  } finally {
    User.findById = originals.userFindById;
    Student.findOne = originals.studentFindOne;
    Department.findById = originals.departmentFindById;
    Subject.exists = originals.subjectExists;
    Subject.find = originals.subjectFind;
    AcademicSettings.findOne = originals.academicSettingsFindOne;
    AttendanceRecord.aggregate = originals.attendanceAggregate;
  }
});
