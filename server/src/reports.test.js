import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import request from "supertest";
import app from "./app.js";
import AuditLog from "./models/AuditLog.js";
import Department from "./models/Department.js";
import Student from "./models/Student.js";
import User from "./models/User.js";
import { signAccessToken } from "./middleware/auth.js";
import { csvSafeCell, parseReportFilters, toCsv } from "./routes/reports.js";

process.env.JWT_SECRET = "test-jwt-secret-that-is-long-enough-for-security";
process.env.CSRF_SECRET = "test-csrf-secret-that-is-long-enough-for-security";
process.env.NODE_ENV = "test";

const adminId = "64b000000000000000000001";
const principalId = "64b000000000000000000002";
const departmentId = "64b000000000000000000010";

function mockQuery(value) {
  const query = {
    select() { return query; },
    sort() { return query; },
    skip() { return query; },
    limit() { return query; },
    populate() { return query; },
    lean() { return query; },
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
  };
  return query;
}

function sessionCookie(user) {
  return `mentor_session=${signAccessToken(user)}`;
}

describe("Phase 10 reports", () => {
  const originalFindById = User.findById;
  const originalStudentCount = Student.countDocuments;
  const originalStudentFind = Student.find;
  const originalStudentAggregate = Student.aggregate;
  const originalDepartmentExists = Department.exists;
  const originalDepartmentFind = Department.find;
  const originalAuditCreate = AuditLog.create;
  const originalAuditFind = AuditLog.find;
  const originalAuditCount = AuditLog.countDocuments;

  after(() => {
    User.findById = originalFindById;
    Student.countDocuments = originalStudentCount;
    Student.find = originalStudentFind;
    Student.aggregate = originalStudentAggregate;
    Department.exists = originalDepartmentExists;
    Department.find = originalDepartmentFind;
    AuditLog.create = originalAuditCreate;
    AuditLog.find = originalAuditFind;
    AuditLog.countDocuments = originalAuditCount;
  });

  it("validates date ranges, pagination, and department filters", () => {
    assert.equal(parseReportFilters({
      from: "2026-10-01",
      to: "2026-10-30",
      page: "2",
      limit: "50",
      departmentId,
    }).page, 2);
    assert.match(parseReportFilters({ from: "2026-02-30" }).error, /valid calendar date/);
    assert.match(parseReportFilters({ page: "0" }).error, /positive integer/);
    assert.match(parseReportFilters({ limit: "101" }).error, /from 1 to 100/);
    assert.match(parseReportFilters({ departmentId: "nope" }).error, /valid ID/);
    assert.equal(parseReportFilters({ academicYear: "3", semester: "5", section: "B" }).academicYear, 3);
    assert.match(parseReportFilters({ academicYear: "11" }).error, /from 1 to 10/);
    assert.match(parseReportFilters({ semester: "x" }).error, /semester must be an integer/);
    assert.match(parseReportFilters({ mentorId: "invalid" }).error, /mentorId must be a valid ID/);
    assert.match(parseReportFilters({ from: "2026-10-31", to: "2026-10-30" }).error, /cannot be later/);
  });

  it("neutralizes spreadsheet formulas and correctly quotes CSV fields", () => {
    assert.equal(csvSafeCell("=2+2"), "\"'=2+2\"");
    assert.equal(csvSafeCell("+SUM(A1:A2)"), "\"'+SUM(A1:A2)\"");
    assert.equal(csvSafeCell("@cmd"), "\"'@cmd\"");
    assert.equal(csvSafeCell("O\"Brien"), "\"O\"\"Brien\"");
    assert.equal(toCsv([{ key: "name", label: "Name" }], [{ name: "=1+1" }]), "\"Name\"\r\n\"'=1+1\"");
  });

  it("blocks unauthenticated access and denies Principals student-level reports", async () => {
    const unauthenticated = await request(app).get("/api/reports/students");
    assert.equal(unauthenticated.status, 401);
    const principal = {
      _id: principalId,
      role: "Principal",
      status: "active",
      tokenVersion: 0,
    };
    User.findById = () => mockQuery(principal);
    const response = await request(app)
      .get("/api/reports/students")
      .set("Cookie", sessionCookie(principal));
    assert.equal(response.status, 403);
  });

  it("prevents HOD report filters from crossing department boundaries", async () => {
    const hod = {
      _id: "64b000000000000000000003",
      role: "HOD",
      department: departmentId,
      status: "active",
      tokenVersion: 0,
    };
    User.findById = () => mockQuery(hod);
    const response = await request(app)
      .get("/api/reports/students?departmentId=64b000000000000000000011")
      .set("Cookie", sessionCookie(hod));
    assert.equal(response.status, 403);
  });

  it("exports only allowed student report columns and audits sensitive report access", async () => {
    const admin = {
      _id: adminId,
      role: "Admin",
      status: "active",
      tokenVersion: 0,
    };
    const student = {
      _id: "64b000000000000000000020",
      studentId: "ST-1",
      fullName: "=HYPERLINK(\"https://example.invalid\")",
      institutionalEmail: "safe@example.edu",
      academicYear: 2,
      semester: 3,
      section: "A",
      enrollmentStatus: "enrolled",
      user: { email: "safe@example.edu" },
      department: { name: "Computing" },
    };
    let auditEvent;
    User.findById = () => mockQuery(admin);
    Department.exists = async () => ({ _id: departmentId });
    let studentFilter;
    Student.countDocuments = async (filter) => {
      studentFilter = filter;
      return 1;
    };
    Student.find = () => mockQuery([student]);
    AuditLog.create = async (event) => {
      auditEvent = event;
      return event;
    };
    const response = await request(app)
      .get("/api/reports/students?format=csv&departmentId=64b000000000000000000010")
      .set("Cookie", sessionCookie(admin));

    assert.equal(response.status, 200);
    assert.match(response.text, /"Student ID","Name","Email","Department"/);
    assert.match(response.text, /'=HYPERLINK/);
    assert.doesNotMatch(response.text, /passwordHash|passwordResetTokenHash/);
    assert.equal(studentFilter.department.toString(), departmentId);
    assert.equal(auditEvent.action, "report.sensitive_access");
    assert.equal(auditEvent.metadata.resultCount, 1);
    assert.equal(auditEvent.summary.includes("HYPERLINK"), false);
  });

  it("restricts audit-log listing to administrators and returns safe event fields", async () => {
    const hod = {
      _id: "64b000000000000000000003",
      role: "HOD",
      department: departmentId,
      status: "active",
      tokenVersion: 0,
    };
    User.findById = () => mockQuery(hod);
    const denied = await request(app)
      .get("/api/admin/audit-logs")
      .set("Cookie", sessionCookie(hod));
    assert.equal(denied.status, 403);

    const admin = { _id: adminId, role: "Admin", status: "active", tokenVersion: 0 };
    const event = {
      _id: "64b000000000000000000050",
      actor: { name: "Ada Admin", role: "Admin" },
      action: "user.role_changed",
      entityType: "User",
      entityId: principalId,
      summary: "Changed account role.",
      metadata: { beforeRole: "Student", afterRole: "Faculty/Mentor" },
      createdAt: new Date("2026-10-30T00:00:00.000Z"),
    };
    User.findById = () => mockQuery(admin);
    AuditLog.countDocuments = async () => 1;
    AuditLog.find = () => mockQuery([event]);
    const allowed = await request(app)
      .get("/api/admin/audit-logs?search=role_changed")
      .set("Cookie", sessionCookie(admin));
    assert.equal(allowed.status, 200);
    assert.equal(allowed.body.items[0].action, "user.role_changed");
    assert.equal(JSON.stringify(allowed.body).includes("passwordHash"), false);

    const csrf = await request(app).get("/api/auth/csrf");
    const csrfCookie = csrf.headers["set-cookie"][0].split(";")[0];
    const immutable = await request(app)
      .post("/api/admin/audit-logs")
      .set("Cookie", `${csrfCookie}; ${sessionCookie(admin)}`)
      .set("X-CSRF-Token", csrf.body.csrfToken)
      .send({ action: "delete", entityId: principalId });
    assert.equal(immutable.status, 405);
    assert.match(immutable.body.message, /append-only/);

    User.findById = () => mockQuery(hod);
    const forbiddenMutation = await request(app)
      .post("/api/admin/audit-logs")
      .set("Cookie", `${csrfCookie}; ${sessionCookie(hod)}`)
      .set("X-CSRF-Token", csrf.body.csrfToken)
      .send({ action: "delete", entityId: principalId });
    assert.equal(forbiddenMutation.status, 403);
  });

  it("returns Principal institutional student reports as filtered aggregates only", async () => {
    const principal = {
      _id: principalId,
      role: "Principal",
      status: "active",
      tokenVersion: 0,
    };
    const department = { _id: departmentId, name: "Computing" };
    let studentMatch;
    let auditEvent;
    User.findById = () => mockQuery(principal);
    Student.find = (filter) => {
      assert.equal(filter.academicYear, 2);
      assert.equal(filter.section, "A");
      return mockQuery([]);
    };
    Student.aggregate = async (pipeline) => {
      studentMatch = pipeline[0].$match;
      return [{
        _id: { department: departmentId, academicYear: 2, section: "A" },
        students: 12,
      }];
    };
    Department.find = () => mockQuery([department]);
    AuditLog.create = async (event) => {
      auditEvent = event;
      return event;
    };

    const response = await request(app)
      .get("/api/reports/institution-students?academicYear=2&section=A")
      .set("Cookie", sessionCookie(principal));

    assert.equal(response.status, 200);
    assert.equal(response.body.aggregateOnly, true);
    assert.deepEqual(response.body.items, [{
      department: "Computing",
      academicYear: 2,
      section: "A",
      students: 12,
    }]);
    assert.equal(studentMatch.academicYear, 2);
    assert.equal(studentMatch.section, "A");
    assert.equal(auditEvent.actorRole, "Principal");
    assert.doesNotMatch(JSON.stringify(response.body), /studentId|fullName|email/);
  });
});
