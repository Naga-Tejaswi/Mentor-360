import assert from "node:assert/strict";
import { test } from "node:test";
import request from "supertest";
import app from "./app.js";
import AcademicRecord from "./models/AcademicRecord.js";
import Department from "./models/Department.js";
import SemesterResult from "./models/SemesterResult.js";
import Student from "./models/Student.js";
import StudentAcademicSummary from "./models/StudentAcademicSummary.js";
import User from "./models/User.js";
import { signAccessToken } from "./middleware/auth.js";

process.env.JWT_SECRET = "test-jwt-secret-that-is-long-enough-for-security";

const ids = {
  user: "64b000000000000000000005",
  student: "64b000000000000000000015",
  department: "64b000000000000000000010",
  subject: "64b000000000000000000020",
};

function query(value) {
  return {
    populate() { return this; },
    sort() { return this; },
    select() { return this; },
    lean() { return Promise.resolve(value); },
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
  };
}

test("student academic self-service is authenticated, role-limited, and ignores client identity", async () => {
  const originals = {
    userFindById: User.findById,
    studentFindOne: Student.findOne,
    departmentFindById: Department.findById,
    academicFind: AcademicRecord.find,
    semesterFind: SemesterResult.find,
    summaryFindOne: StudentAcademicSummary.findOne,
  };
  let currentRole = "Student";
  const student = {
    _id: ids.student,
    user: ids.user,
    department: ids.department,
    status: "active",
  };
  try {
    User.findById = () => ({
      select() { return this; },
      then(resolve, reject) {
        return Promise.resolve({
          _id: ids.user,
          role: currentRole,
          status: "active",
          tokenVersion: 0,
        }).then(resolve, reject);
      },
    });
    Student.findOne = (filter) => {
      assert.deepEqual(filter, { user: ids.user, status: "active" });
      return query(student);
    };
    Department.findById = () => query(null);
    AcademicRecord.find = (filter) => {
      assert.deepEqual(filter, { student: ids.student });
      return query([{
        _id: "64b000000000000000000030",
        subject: {
          _id: ids.subject,
          code: "CS101",
          name: "Programming",
        },
        semester: 1,
        internalMarks: 25,
        maxMarks: 30,
        backlog: false,
      }]);
    };
    SemesterResult.find = (filter) => {
      assert.deepEqual(filter, { student: ids.student });
      return query([{
        _id: "64b000000000000000000031",
        semester: 1,
        academicYear: 1,
        percentage: 82,
        result: "Pass",
        sgpa: 8.4,
        cgpa: 8.1,
        remarks: "Verified by the examination office.",
      }]);
    };
    StudentAcademicSummary.findOne = (filter) => {
      assert.deepEqual(filter, { student: ids.student });
      return query({ backlogCount: null });
    };

    const token = signAccessToken({
      _id: ids.user,
      tokenVersion: 0,
    });
    const withoutSession = await request(app).get("/api/student/academic-records");
    assert.equal(withoutSession.status, 401);

    const ownRecords = await request(app)
      .get("/api/student/academic-records")
      .set("Cookie", `mentor_session=${token}`);
    assert.equal(ownRecords.status, 200);
    assert.deepEqual(ownRecords.body.data.records[0], {
      id: "64b000000000000000000030",
      subject: { id: ids.subject, code: "CS101", name: "Programming" },
      semester: 1,
      internalMarks: 25,
      maxMarks: 30,
      assignmentMarks: null,
      assignmentMaxMarks: null,
      assignmentsCompleted: null,
      assignmentsTotal: null,
      practicalMarks: null,
      practicalMaxMarks: null,
      backlog: false,
      academicRemarks: null,
      improvementRecommendations: null,
    });
    assert.deepEqual(ownRecords.body.data.semesterResults[0], {
      id: "64b000000000000000000031",
      semester: 1,
      academicYear: 1,
      percentage: 82,
      result: "Pass",
      sgpa: 8.4,
      cgpa: 8.1,
      remarks: "Verified by the examination office.",
    });
    assert.equal(ownRecords.body.data.backlogCount, null);

    const clientIdentity = await request(app)
      .get(`/api/student/academic-records?studentId=${ids.student}`)
      .set("Cookie", `mentor_session=${token}`);
    assert.equal(clientIdentity.status, 400);
    assert.match(clientIdentity.body.message, /unsupported academic records filter/i);

    currentRole = "HOD";
    const forbidden = await request(app)
      .get("/api/student/academic-records")
      .set("Cookie", `mentor_session=${token}`);
    assert.equal(forbidden.status, 403);
  } finally {
    User.findById = originals.userFindById;
    Student.findOne = originals.studentFindOne;
    Department.findById = originals.departmentFindById;
    AcademicRecord.find = originals.academicFind;
    SemesterResult.find = originals.semesterFind;
    StudentAcademicSummary.findOne = originals.summaryFindOne;
  }
});
