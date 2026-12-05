import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import mongoose from "mongoose";
import request from "supertest";
import app from "./app.js";
import AcademicRecord from "./models/AcademicRecord.js";
import AcademicSettings from "./models/AcademicSettings.js";
import AttendanceRecord from "./models/AttendanceRecord.js";
import Department from "./models/Department.js";
import Faculty from "./models/Faculty.js";
import Feedback from "./models/Feedback.js";
import MentorAssignment from "./models/MentorAssignment.js";
import MentoringSession from "./models/MentoringSession.js";
import SemesterResult from "./models/SemesterResult.js";
import Student from "./models/Student.js";
import StudentAcademicSummary from "./models/StudentAcademicSummary.js";
import StudentRequest from "./models/StudentRequest.js";
import SupportRiskAssessment from "./models/SupportRiskAssessment.js";
import User from "./models/User.js";
import { signAccessToken } from "./middleware/auth.js";
import {
  collectHodMonitoring,
  collectLeadershipDashboard,
  parseDashboardFilters,
  validateHodMonitoringQuery,
} from "./routes/leadershipDashboard.js";

process.env.JWT_SECRET = "test-jwt-secret-that-is-long-enough-for-security";
process.env.CSRF_SECRET = "test-csrf-secret-that-is-long-enough-for-security";
process.env.NODE_ENV = "test";
process.env.FEEDBACK_MIN_RESPONSES = "5";

const departmentId = new mongoose.Types.ObjectId("64b000000000000000000010");
const otherDepartmentId = new mongoose.Types.ObjectId("64b000000000000000000011");
const studentProfileId = new mongoose.Types.ObjectId("64b000000000000000000020");
const mentorId = new mongoose.Types.ObjectId("64b000000000000000000030");
const principalId = "64b000000000000000000040";
const hodId = "64b000000000000000000041";

function mockQuery(value) {
  const query = {
    select() { return query; },
    sort() { return query; },
    skip() { return query; },
    limit() { return query; },
    lean() { return query; },
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
  };
  return query;
}

function authenticatedCookie(user) {
  return `mentor_session=${signAccessToken(user)}`;
}

describe("Phase 9 leadership dashboards", () => {
  const originals = {
    academicRecordFind: AcademicRecord.find,
    academicSettingsFindOne: AcademicSettings.findOne,
    attendanceAggregate: AttendanceRecord.aggregate,
    departmentFind: Department.find,
    departmentFindOne: Department.findOne,
    facultyAggregate: Faculty.aggregate,
    facultyFind: Faculty.find,
    feedbackAggregate: Feedback.aggregate,
    assignmentAggregate: MentorAssignment.aggregate,
    sessionAggregate: MentoringSession.aggregate,
    studentFind: Student.find,
    studentCountDocuments: Student.countDocuments,
    studentAggregate: Student.aggregate,
    academicSummaryFind: StudentAcademicSummary.find,
    semesterResultFind: SemesterResult.find,
    requestAggregate: StudentRequest.aggregate,
    riskAggregate: SupportRiskAssessment.aggregate,
    userFind: User.find,
    userFindById: User.findById,
  };

  after(() => {
    AcademicRecord.find = originals.academicRecordFind;
    AcademicSettings.findOne = originals.academicSettingsFindOne;
    AttendanceRecord.aggregate = originals.attendanceAggregate;
    Department.find = originals.departmentFind;
    Department.findOne = originals.departmentFindOne;
    Faculty.aggregate = originals.facultyAggregate;
    Faculty.find = originals.facultyFind;
    Feedback.aggregate = originals.feedbackAggregate;
    MentorAssignment.aggregate = originals.assignmentAggregate;
    MentoringSession.aggregate = originals.sessionAggregate;
    Student.find = originals.studentFind;
    Student.countDocuments = originals.studentCountDocuments;
    Student.aggregate = originals.studentAggregate;
    StudentAcademicSummary.find = originals.academicSummaryFind;
    SemesterResult.find = originals.semesterResultFind;
    StudentRequest.aggregate = originals.requestAggregate;
    SupportRiskAssessment.aggregate = originals.riskAggregate;
    User.find = originals.userFind;
    User.findById = originals.userFindById;
  });

  it("validates date filters and defaults to an inclusive 30-day window", () => {
    const result = parseDashboardFilters({}, new Date("2025-03-30T12:00:00.000Z"));
    assert.equal(result.fromDate, "2025-03-01");
    assert.equal(result.toDate, "2025-03-30");
    assert.equal(result.toExclusive.toISOString(), "2025-03-31T00:00:00.000Z");
    assert.match(parseDashboardFilters({ from: "2025-02-30", to: "2025-03-01" }).error, /valid calendar date/);
    assert.match(parseDashboardFilters({ from: "2025-03-02", to: "2025-03-01" }).error, /cannot be later/);
  });

  it("validates HOD monitoring filters, pagination, sorting, and support status", () => {
    assert.deepEqual(validateHodMonitoringQuery({
      from: "2025-03-01",
      to: "2025-03-31",
      page: "2",
      pageSize: "15",
      sortBy: "academicYear",
      sortOrder: "desc",
      supportStatus: "requiring_support",
      search: " Ada ",
      academicYear: "2",
      section: " A ",
      mentorId: mentorId.toString(),
    }), {
      page: 2,
      pageSize: 15,
      sortBy: "academicYear",
      sortOrder: "desc",
      supportStatus: "requiring_support",
      search: "Ada",
      academicYear: 2,
      section: "A",
      mentorId: mentorId.toString(),
    });
    assert.match(validateHodMonitoringQuery({ pageSize: "101" }).error, /between 1 and 100/);
    assert.match(validateHodMonitoringQuery({ sortBy: "attendance" }).error, /sortBy/);
    assert.match(validateHodMonitoringQuery({ supportStatus: "unknown" }).error, /supportStatus/);
    assert.match(validateHodMonitoringQuery({ search: "x".repeat(101) }).error, /100 characters/);
  });

  it("rejects HOD access to a different department before querying its records", async () => {
    const user = {
      _id: hodId,
      role: "HOD",
      status: "active",
      tokenVersion: 0,
      department: departmentId,
    };
    User.findById = () => mockQuery(user);
    let departmentLookupCalled = false;
    Department.findOne = () => {
      departmentLookupCalled = true;
      return mockQuery(null);
    };

    const response = await request(app)
      .get(`/api/dashboard/hod?departmentId=${otherDepartmentId}`)
      .set("Cookie", authenticatedCookie(user));

    assert.equal(response.status, 403);
    assert.match(response.body.message, /another department/);
    assert.equal(departmentLookupCalled, false);
  });

  it("rejects a monitoring request that attempts to select another department", async () => {
    const user = {
      _id: hodId,
      role: "HOD",
      status: "active",
      tokenVersion: 0,
      department: departmentId,
    };
    User.findById = () => mockQuery(user);
    let departmentLookupCalled = false;
    Department.findOne = () => {
      departmentLookupCalled = true;
      return mockQuery(null);
    };

    const response = await request(app)
      .get(`/api/dashboard/hod/monitoring?departmentId=${otherDepartmentId}`)
      .set("Cookie", authenticatedCookie(user));

    assert.equal(response.status, 403);
    assert.match(response.body.message, /another department/);
    assert.equal(departmentLookupCalled, false);
  });

  it("collects scoped department indicators and intersects mentor and support filters", async () => {
    const secondStudentId = new mongoose.Types.ObjectId("64b000000000000000000022");
    const firstUserId = new mongoose.Types.ObjectId("64b000000000000000000023");
    const secondUserId = new mongoose.Types.ObjectId("64b000000000000000000024");
    const profiles = [
      {
        _id: studentProfileId,
        user: firstUserId,
        studentId: "REG-01",
        fullName: "Ada Student",
        institutionalEmail: "ada@example.edu",
        academicYear: 2,
        semester: 3,
        section: "A",
        enrollmentStatus: "enrolled",
      },
      {
        _id: secondStudentId,
        user: secondUserId,
        studentId: "REG-02",
        fullName: "Grace Student",
        institutionalEmail: "grace@example.edu",
        academicYear: 2,
        semester: 3,
        section: "B",
        enrollmentStatus: "enrolled",
      },
    ];
    const mentorProfileId = new mongoose.Types.ObjectId("64b000000000000000000025");
    AcademicSettings.findOne = () => mockQuery({ minimumAttendancePercentage: 75 });
    Student.find = (filter) => {
      if (filter._id?.$in) return mockQuery([profiles[0]]);
      return mockQuery(profiles);
    };
    Student.countDocuments = async () => 1;
    Student.aggregate = async () => [{ _id: 2, students: 2 }];
    User.find = (filter) => mockQuery(filter.role === "Student"
      ? [
          { _id: firstUserId, status: "active" },
          { _id: secondUserId, status: "inactive" },
        ]
      : [{ _id: mentorId, name: "Morgan Mentor", email: "morgan@example.edu", status: "active" }]);
    Faculty.find = () => mockQuery([{
      _id: mentorProfileId,
      user: mentorId,
      facultyId: "FAC-01",
      designation: "Lecturer",
      maxMenteeCapacity: 10,
    }]);
    MentorAssignment.find = () => mockQuery([
      { mentor: mentorId, student: firstUserId, studentProfile: studentProfileId },
      { mentor: mentorId, student: secondUserId, studentProfile: secondStudentId },
    ]);
    SupportRiskAssessment.find = () => mockQuery([
      { student: studentProfileId, category: "High Support Need", status: "available", score: 82 },
      { student: secondStudentId, category: "Low Support Need", status: "available", score: 12 },
    ]);
    StudentAcademicSummary.find = () => mockQuery([{ student: secondStudentId, backlogCount: 1 }]);
    AcademicRecord.find = () => mockQuery([]);
    SemesterResult.find = () => mockQuery([
      { student: studentProfileId, academicYear: 2, semester: 3, percentage: 82, sgpa: 8.2, cgpa: 8.1 },
      { student: secondStudentId, academicYear: 2, semester: 3, percentage: 72, sgpa: 7.2, cgpa: 7.1 },
    ]);
    let attendanceAggregateCount = 0;
    AttendanceRecord.aggregate = async () => {
      attendanceAggregateCount += 1;
      return attendanceAggregateCount === 1
        ? [
            { _id: studentProfileId, conducted: 10, attended: 8 },
            { _id: secondStudentId, conducted: 10, attended: 5 },
          ]
        : [];
    };
    let sessionAggregateCount = 0;
    MentoringSession.aggregate = async () => {
      sessionAggregateCount += 1;
      if (sessionAggregateCount === 1) {
        return [
          { _id: "Completed", count: 2 },
          { _id: "Scheduled", count: 1 },
          { _id: "In Progress", count: 1 },
        ];
      }
      if (sessionAggregateCount === 2) {
        return [{
          _id: { mentor: mentorId, status: "Completed" },
          count: 2,
          lastActivityAt: new Date("2025-03-20"),
        }];
      }
      return [{
        _id: { student: firstUserId, status: "Completed" },
        count: 1,
        lastSessionAt: new Date("2025-03-20"),
      }];
    };
    let requestAggregateCount = 0;
    StudentRequest.aggregate = async () => {
      requestAggregateCount += 1;
      return requestAggregateCount === 1
        ? [{ _id: "Open", count: 1 }]
        : [{ _id: { mentor: mentorId, status: "Open" }, count: 1 }];
    };

    const filters = parseDashboardFilters({ from: "2025-03-01", to: "2025-03-31" });
    const monitoringQuery = validateHodMonitoringQuery({
      mentorId: mentorId.toString(),
      supportStatus: "requiring_support",
      page: "1",
      pageSize: "15",
      sortBy: "fullName",
      sortOrder: "asc",
    });
    const monitoring = await collectHodMonitoring(
      { _id: departmentId, name: "Computing", code: "COMP" },
      filters,
      monitoringQuery,
    );

    assert.equal(monitoring.department.totalStudents, 2);
    assert.equal(monitoring.department.activeStudentAccounts, 1);
    assert.equal(monitoring.department.averageAttendancePercentage, 65);
    assert.equal(monitoring.department.attendanceShortageStudents, 1);
    assert.equal(monitoring.department.averageAcademicPerformance, 77);
    assert.equal(monitoring.department.studentsWithBacklogs, 1);
    assert.equal(monitoring.department.pendingSupportRequests, 1);
    assert.equal(monitoring.department.pendingMentoringSessions, 2);
    assert.equal(monitoring.department.studentsWithoutCompletedMentoringInPeriod, 1);
    assert.equal(monitoring.mentors[0].activeMentees, 2);
    assert.equal(monitoring.mentors[0].completedSessions, 2);
    assert.equal(monitoring.pagination.total, 1);
    assert.deepEqual(monitoring.students.map((student) => student.id), [studentProfileId.toString()]);
    assert.equal(monitoring.students[0].assignedMentor.name, "Morgan Mentor");
    assert.equal(monitoring.students[0].attendance.eligibilityStatus, "eligible");
    assert.equal(monitoring.students[0].mentoring.completedSessionsInPeriod, 1);
    assert.equal(monitoring.students[0].mentoring.noCompletedSessionInPeriod, false);
  });

  it("returns only aggregate principal data and uses accurate scoped aggregates", async () => {
    const department = { _id: departmentId, name: "Computing", code: "COMP" };
    const departmentFilters = [];
    const principal = {
      _id: principalId,
      role: "Principal",
      status: "active",
      tokenVersion: 0,
      department: null,
    };
    User.findById = () => mockQuery(principal);
    Department.find = (filter) => {
      departmentFilters.push(filter);
      return mockQuery([department]);
    };
    Student.find = () => mockQuery([{ _id: studentProfileId, department: departmentId }]);
    Faculty.aggregate = async () => [{ _id: departmentId, count: 1 }];
    MentorAssignment.aggregate = async () => [{ _id: departmentId, count: 1, mentors: [mentorId] }];
    StudentRequest.aggregate = async () => [
      { _id: { department: departmentId, status: "Open" }, count: 2 },
      { _id: { department: departmentId, status: "In Progress" }, count: 1 },
    ];
    let sessionAggregateCalls = 0;
    MentoringSession.aggregate = async (pipeline) => {
      sessionAggregateCalls += 1;
      if (pipeline[0].$match.mentor) {
        return [{ _id: mentorId, totalSessions: 2, completedSessions: 1, lastActivityAt: new Date("2025-03-20") }];
      }
      if (pipeline[0].$match.followUpDate) {
        return pipeline[1].$group
          ? [{ _id: departmentId, count: 1 }]
          : [{
              student: new mongoose.Types.ObjectId("64b000000000000000000021"),
              mentor: mentorId,
              followUpDate: new Date("2025-03-15"),
              type: "Academic Guidance",
            }];
      }
      if (pipeline[1].$group._id.date) {
        return [{
          _id: { department: departmentId, date: "2025-03-20" },
          total: 2,
          completed: 1,
        }];
      }
      return [
        { _id: { department: departmentId, status: "Completed" }, count: 1 },
        { _id: { department: departmentId, status: "Scheduled" }, count: 1 },
      ];
    };
    const attendanceMatchClauses = [];
    AttendanceRecord.aggregate = async (pipeline) => {
      attendanceMatchClauses.push(pipeline[0].$match);
      if (pipeline[1].$group._id.date) {
        return [{
          _id: { student: studentProfileId, date: "2025-03-20" },
          conducted: 4,
          attended: 3,
        }];
      }
      return [{ _id: studentProfileId, conducted: 4, attended: 3 }];
    };
    SupportRiskAssessment.aggregate = async () => [{
      _id: { student: studentProfileId, category: "High Support Need", status: "available" },
    }];
    Feedback.aggregate = async (pipeline) => {
      if (typeof pipeline.at(-1).$group._id === "object") {
        return [{
          _id: { department: departmentId, academicYear: "2024-2025", semester: "Fall" },
          responseCount: 5,
          ratingTotal: 20,
        }];
      }
      return [{ _id: departmentId, responseCount: 5, ratingTotal: 20 }];
    };
    Faculty.find = () => mockQuery([{
      user: mentorId,
      facultyId: "F-01",
      designation: "Lecturer",
      assignedMenteeCount: 99,
      maxMenteeCapacity: 10,
    }]);
    User.find = () => mockQuery([{ _id: mentorId, name: "Mentor Name" }]);

    const filters = parseDashboardFilters({
      from: "2025-03-01",
      to: "2025-03-31",
    });
    const dashboard = await collectLeadershipDashboard([department], filters, { includeMentorDetails: true });

    assert.equal(dashboard.overall.totals.students, 1);
    assert.equal(dashboard.overall.totals.faculty, 1);
    assert.equal(dashboard.overall.totals.activeMentorAssignments, 1);
    assert.equal(dashboard.overall.support.requiringAcademicSupport, 1);
    assert.equal(dashboard.overall.requests.open, 2);
    assert.equal(dashboard.overall.requests.unresolved, 3);
    assert.equal(dashboard.overall.overdueFollowUps, 1);
    assert.equal(dashboard.overall.mentoring.completionRate, 50);
    assert.equal(dashboard.overall.attendance.percentage, 75);
    assert.equal(dashboard.overall.feedback.averageRating, 4);
    assert.equal(dashboard.mentorWorkload[0].activeMentees, 1);
    assert.equal(sessionAggregateCalls, 5);
    assert.equal(dashboard.overdueFollowUps.length, 1);
    assert.deepEqual(attendanceMatchClauses[0].sessionDate.$gte, filters.from);
    assert.deepEqual(attendanceMatchClauses[0].sessionDate.$lt, filters.toExclusive);
    assert.equal("privateMentorNotes" in dashboard, false);
    assert.equal("confidentialComment" in dashboard, false);

    const response = await request(app)
      .get(`/api/dashboard/principal?from=2025-03-01&to=2025-03-31&departmentId=${departmentId}`)
      .set("Cookie", authenticatedCookie(principal));
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.departmentSummaries.map((item) => item.departmentName), ["Computing"]);
    assert.equal(departmentFilters[0]._id.toString(), departmentId.toString());
    assert.equal(response.body.departmentOptions[0].departmentName, "Computing");
    assert.equal("mentorWorkload" in response.body, false);
    assert.equal(JSON.stringify(response.body).includes("privateMentorNotes"), false);
    assert.equal(JSON.stringify(response.body).includes("confidentialComment"), false);
  });

  it("requires authentication and keeps principal dashboard read-only", async () => {
    const unauthenticated = await request(app).get("/api/dashboard/principal");
    assert.equal(unauthenticated.status, 401);

    const principal = {
      _id: principalId,
      role: "Principal",
      status: "active",
      tokenVersion: 0,
    };
    User.findById = () => mockQuery(principal);
    const csrf = await request(app).get("/api/auth/csrf");
    const csrfCookie = csrf.headers["set-cookie"][0].split(";")[0];
    const write = await request(app)
      .post("/api/dashboard/principal")
      .set("Cookie", `${csrfCookie}; ${authenticatedCookie(principal)}`)
      .set("X-CSRF-Token", csrf.body.csrfToken)
      .send({ departmentId: otherDepartmentId });
    assert.equal(write.status, 403);
  });
});
