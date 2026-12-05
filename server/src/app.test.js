import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import mongoose from "mongoose";
import request from "supertest";
import app, { getAllowedOrigins, isTransactionUnsupportedError } from "./app.js";
import Department from "./models/Department.js";
import AuditLog from "./models/AuditLog.js";
import MentorAssignment from "./models/MentorAssignment.js";
import Notification from "./models/Notification.js";
import SemesterResult from "./models/SemesterResult.js";
import Student from "./models/Student.js";
import StudentAcademicSummary from "./models/StudentAcademicSummary.js";
import User from "./models/User.js";
import { getSessionCookieOptions } from "./middleware/auth.js";
import { loginLimiter } from "./routes/auth.js";

process.env.JWT_SECRET = "test-jwt-secret-that-is-long-enough-for-security";
process.env.CSRF_SECRET = "test-csrf-secret-that-is-long-enough-for-security";
process.env.NODE_ENV = "test";

const ids = {
  admin: "64b000000000000000000001",
  principal: "64b000000000000000000002",
  hod: "64b000000000000000000003",
  mentor: "64b000000000000000000004",
  student: "64b000000000000000000005",
  otherStudent: "64b000000000000000000006",
  department: "64b000000000000000000010",
  otherDepartment: "64b000000000000000000011",
};

function makeUser({ id, email, role, department, status = "active", passwordHash }) {
  return {
    _id: id,
    name: `${role} Test`,
    email,
    role,
    department: department ?? null,
    status,
    tokenVersion: 0,
    passwordHash,
    toSafeJSON() {
      return {
        id: this._id,
        name: this.name,
        email: this.email,
        role: this.role,
        department: this.department,
        status: this.status,
      };
    },
  };
}

describe("API", () => {
  const originals = {};
  let users;
  let assignedPairs;

  before(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    originals.findOne = User.findOne;
    originals.findOneAndUpdate = User.findOneAndUpdate;
    originals.findById = User.findById;
    originals.updateOne = User.updateOne;
    originals.exists = User.exists;
    originals.departmentFindById = Department.findById;
    originals.departmentCreate = Department.create;
    originals.userCreate = User.create;
    originals.auditCreate = AuditLog.create;
    originals.assignmentExists = MentorAssignment.exists;
    originals.studentFindOne = Student.findOne;
  });

  beforeEach(async () => {
    for (const ip of ["::ffff:127.0.0.1", "127.0.0.1", "::1"]) {
      loginLimiter.resetKey(ip);
    }
    const passwordHash = await bcrypt.hash("correct-horse-battery", 4);
    users = [
      makeUser({
        id: ids.admin,
        email: "admin@institution.edu",
        role: "Admin",
        passwordHash,
      }),
      makeUser({
        id: ids.principal,
        email: "principal@institution.edu",
        role: "Principal",
        passwordHash,
      }),
      makeUser({
        id: ids.hod,
        email: "hod@institution.edu",
        role: "HOD",
        department: ids.department,
        passwordHash,
      }),
      makeUser({
        id: ids.mentor,
        email: "mentor@institution.edu",
        role: "Faculty/Mentor",
        department: ids.department,
        passwordHash,
      }),
      makeUser({
        id: ids.student,
        email: "student@institution.edu",
        role: "Student",
        department: ids.department,
        passwordHash,
      }),
      makeUser({
        id: ids.otherStudent,
        email: "other@institution.edu",
        role: "Student",
        department: ids.department,
        passwordHash,
      }),
    ];
    assignedPairs = new Set([`${ids.mentor}:${ids.student}`]);

    User.findOne = (filter) => {
      const result = Promise.resolve(
        users.find((user) =>
          filter.email
              ? user.email === filter.email &&
                (!filter.role || user.role === filter.role)
              : user._id === filter._id &&
              (!filter.role ||
                (typeof filter.role === "string"
                  ? user.role === filter.role
                  : filter.role.$in?.includes(user.role))),
        ) ?? null,
      );
      result.select = () => result;
      return result;
    };
    User.findOneAndUpdate = async () => null;
    User.findById = (id) => {
      const result = Promise.resolve(users.find((user) => user._id === id) ?? null);
      result.select = () => result;
      return result;
    };
    User.updateOne = async ({ _id }, update) => {
      const user = users.find((item) => item._id === _id);
      if (user && update.$inc?.tokenVersion) {
        user.tokenVersion += update.$inc.tokenVersion;
      }
      if (user && update.$set) Object.assign(user, update.$set);
      return { modifiedCount: user ? 1 : 0 };
    };
    User.exists = async () => null;
    Student.findOne = (filter) => {
      const matchedUser = filter.user
        ? users.find((user) => user._id === filter.user && user.role === "Student")
        : users.find((user) =>
            user.role === "Student" &&
            (user._id === ids.student ? "STU-001" : "STU-002") === filter.studentId);
      const value = matchedUser && matchedUser.status === "active"
        ? {
            _id: matchedUser._id === ids.student
              ? "64b000000000000000000101"
              : "64b000000000000000000102",
            user: matchedUser._id,
            studentId: matchedUser._id === ids.student ? "STU-001" : "STU-002",
            status: "active",
          }
        : null;
      const query = Promise.resolve(value);
      query.select = () => query;
      return query;
    };
    User.create = async (attributes) => ({
      ...attributes,
      _id: "64b000000000000000000030",
      createdAt: new Date(),
      updatedAt: new Date(),
      toSafeJSON() {
        return {
          id: this._id,
          name: this.name,
          email: this.email,
          role: this.role,
          status: this.status,
          department: this.department?.toString?.() ?? null,
        };
      },
    });

    AuditLog.create = async () => ({});
    MentorAssignment.exists = async ({ mentor, student, active }) =>
      active && assignedPairs.has(`${mentor}:${student}`) ? { _id: "assignment" } : null;
    Department.findById = (id) => {
      const value =
        id === ids.department
          ? { _id: id, name: "Computer Science", code: "CS" }
          : id === ids.otherDepartment
            ? { _id: id, name: "Mathematics", code: "MATH" }
            : null;
      const query = {
        select: () => query,
        populate: () => query,
        lean: () => query,
        then(resolve, reject) {
          return Promise.resolve(value).then(resolve, reject);
        },
      };
      return query;
    };
    Department.create = async (attributes) => ({
      ...attributes,
      _id: "64b000000000000000000020",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  });

  it("recognizes unsupported transaction topology errors for actionable API responses", () => {
    const error = new Error("Transaction numbers are only allowed on a replica set member or mongos");
    error.code = 20;
    error.codeName = "IllegalOperation";
    assert.equal(isTransactionUnsupportedError(error), true);
    assert.equal(isTransactionUnsupportedError(new Error("Database unavailable")), false);
  });

  it("allows only the configured frontend origins plus known local development origins", () => {
    assert.deepEqual(
      getAllowedOrigins({
        NODE_ENV: "development",
        CORS_ORIGIN: "https://portal.example.edu,http://localhost:5173",
      }),
      ["https://portal.example.edu", "http://localhost:5173", "http://127.0.0.1:5175"],
    );
    assert.deepEqual(
      getAllowedOrigins({
        NODE_ENV: "production",
        CORS_ORIGIN: "https://portal.example.edu",
      }),
      ["https://portal.example.edu"],
    );
  });

  after(async () => {
    User.findOne = originals.findOne;
    User.findOneAndUpdate = originals.findOneAndUpdate;
    User.findById = originals.findById;
    User.updateOne = originals.updateOne;
    User.exists = originals.exists;
    Department.findById = originals.departmentFindById;
    Department.create = originals.departmentCreate;
    User.create = originals.userCreate;
    AuditLog.create = originals.auditCreate;
    MentorAssignment.exists = originals.assignmentExists;
    Student.findOne = originals.studentFindOne;
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });

  async function csrfCookie() {
    const response = await request(app).get("/api/auth/csrf");
    return {
      token: response.body.csrfToken,
      cookie: response.headers["set-cookie"][0].split(";")[0],
    };
  }

  async function sessionFor(user) {
    const csrf = await csrfCookie();
    const login = await request(app)
      .post("/api/auth/login")
      .set("Cookie", csrf.cookie)
      .set("X-CSRF-Token", csrf.token)
      .send({ email: user.email, password: "correct-horse-battery" });
    assert.equal(login.status, 200);
    return {
      csrf,
      cookie: login.headers["set-cookie"]
        .map((value) => value.split(";")[0])
        .find((value) => value.startsWith("mentor_session=")),
    };
  }

  function withCsrf(requestBuilder, session) {
    return requestBuilder
      .set("Cookie", `${session.cookie}; ${session.csrf.cookie}`)
      .set("X-CSRF-Token", session.csrf.token);
  }

  it("reports API health and disconnected database state accurately", async () => {
    const response = await request(app).get("/api/health");

    assert.equal(response.status, 503);
    assert.equal(response.body.status, "degraded");
    assert.deepEqual(response.body.api, { status: "ok" });
    assert.deepEqual(response.body.database, {
      status: "disconnected",
      connected: false,
    });
    assert.ok(Number.isNaN(Date.parse(response.body.timestamp)) === false);
    assert.equal(response.headers["x-content-type-options"], "nosniff");
  });

  it("returns a JSON 404 for unknown API routes", async () => {
    const response = await request(app).get("/api/not-a-route");

    assert.equal(response.status, 404);
    assert.deepEqual(response.body, {
      status: "error",
      message: "Route not found.",
    });
  });

  it("rejects requests from unconfigured browser origins", async () => {
    const response = await request(app)
      .get("/api/health")
      .set("Origin", "https://untrusted.example");

    assert.equal(response.status, 403);
  });

  it("logs in with valid credentials and returns neither token nor password hash", async () => {
    const csrf = await csrfCookie();
    const response = await request(app)
      .post("/api/auth/login")
      .set("Cookie", csrf.cookie)
      .set("X-CSRF-Token", csrf.token)
      .send({ email: "ADMIN@INSTITUTION.EDU", password: "correct-horse-battery" });

    assert.equal(response.status, 200);
    assert.equal(response.body.user.role, "Admin");
    assert.equal(response.body.user.email, "admin@institution.edu");
    assert.equal("passwordHash" in response.body.user, false);
    assert.equal("token" in response.body, false);
    const sessionCookie = response.headers["set-cookie"].find((value) =>
      value.startsWith("mentor_session="),
    );
    assert.match(sessionCookie, /HttpOnly/i);
    assert.match(sessionCookie, /SameSite=Lax/i);
    assert.match(sessionCookie, /Path=\/api/i);
  });

  it("rejects invalid credentials and validates malformed email input", async () => {
    const csrf = await csrfCookie();
    const invalidPassword = await request(app)
      .post("/api/auth/login")
      .set("Cookie", csrf.cookie)
      .set("X-CSRF-Token", csrf.token)
      .send({ email: "admin@institution.edu", password: "incorrect-password" });
    assert.equal(invalidPassword.status, 401);
    assert.match(invalidPassword.body.message, /email or password is incorrect/i);

    const malformedEmail = await request(app)
      .post("/api/auth/login")
      .set("Cookie", csrf.cookie)
      .set("X-CSRF-Token", csrf.token)
      .send({ email: "not-an-email", password: "correct-horse-battery" });
    assert.equal(malformedEmail.status, 400);
  });

  it("authenticates students by institutional email or student ID only through the student flow", async () => {
    const csrf = await csrfCookie();
    const byEmail = await request(app)
      .post("/api/auth/student-login")
      .set("Cookie", csrf.cookie)
      .set("X-CSRF-Token", csrf.token)
      .send({ identifier: "STUDENT@INSTITUTION.EDU", password: "correct-horse-battery", role: "Admin" });
    assert.equal(byEmail.status, 200);
    assert.equal(byEmail.body.user.role, "Student");
    assert.equal(byEmail.body.user.email, "student@institution.edu");
    assert.equal("passwordHash" in byEmail.body.user, false);

    const byStudentId = await request(app)
      .post("/api/auth/student-login")
      .set("Cookie", csrf.cookie)
      .set("X-CSRF-Token", csrf.token)
      .send({ identifier: "stu-001", password: "correct-horse-battery" });
    assert.equal(byStudentId.status, 200);
    assert.equal(byStudentId.body.user.id, ids.student);

    const adminInStudentFlow = await request(app)
      .post("/api/auth/student-login")
      .set("Cookie", csrf.cookie)
      .set("X-CSRF-Token", csrf.token)
      .send({ identifier: "admin@institution.edu", password: "correct-horse-battery" });
    assert.equal(adminInStudentFlow.status, 401);
  });

  it("restricts administrator login and dashboard APIs to Admin accounts", async () => {
    const csrf = await csrfCookie();
    const adminLogin = await request(app)
      .post("/api/auth/admin-login")
      .set("Cookie", csrf.cookie)
      .set("X-CSRF-Token", csrf.token)
      .send({ email: "ADMIN@INSTITUTION.EDU", password: "correct-horse-battery", role: "Student" });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.body.user.role, "Admin");

    const studentLogin = await request(app)
      .post("/api/auth/admin-login")
      .set("Cookie", csrf.cookie)
      .set("X-CSRF-Token", csrf.token)
      .send({ email: "student@institution.edu", password: "correct-horse-battery" });
    assert.equal(studentLogin.status, 401);

    const studentSession = await sessionFor(users.find((user) => user.role === "Student"));
    const adminDashboard = await request(app)
      .get("/api/admin/dashboard")
      .set("Cookie", studentSession.cookie);
    assert.equal(adminDashboard.status, 403);

    const studentPortal = await request(app)
      .get("/api/student/dashboard")
      .set("Cookie", (await sessionFor(users.find((user) => user.role === "Admin"))).cookie);
    assert.equal(studentPortal.status, 403);
  });

  it("authenticates institutional users only when the selected role matches their database role", async () => {
    const csrf = await csrfCookie();
    const validRoles = [
      { email: "mentor@institution.edu", role: "Faculty/Mentor" },
      { email: "hod@institution.edu", role: "HOD" },
      { email: "principal@institution.edu", role: "Principal" },
    ];

    for (const { email, role } of validRoles) {
      const response = await request(app)
        .post("/api/auth/institution-login")
        .set("Cookie", csrf.cookie)
        .set("X-CSRF-Token", csrf.token)
        .send({ email, password: "correct-horse-battery", role });
      assert.equal(response.status, 200);
      assert.equal(response.body.user.role, role);
      assert.equal("passwordHash" in response.body.user, false);
      assert.ok(response.headers["set-cookie"].some((value) => value.startsWith("mentor_session=")));
    }

    const mismatchedRole = await request(app)
      .post("/api/auth/institution-login")
      .set("Cookie", csrf.cookie)
      .set("X-CSRF-Token", csrf.token)
      .send({
        email: "mentor@institution.edu",
        password: "correct-horse-battery",
        role: "Principal",
      });
    assert.equal(mismatchedRole.status, 403);
    assert.match(mismatchedRole.body.message, /selected role does not match/i);
    assert.equal(
      mismatchedRole.headers["set-cookie"]?.some((value) => value.startsWith("mentor_session=")) ?? false,
      false,
    );

    const studentAccount = await request(app)
      .post("/api/auth/institution-login")
      .set("Cookie", csrf.cookie)
      .set("X-CSRF-Token", csrf.token)
      .send({
        email: "student@institution.edu",
        password: "correct-horse-battery",
        role: "Faculty/Mentor",
      });
    assert.equal(studentAccount.status, 403);
    assert.match(studentAccount.body.message, /student accounts must use student login/i);

    const invalidRole = await request(app)
      .post("/api/auth/institution-login")
      .set("Cookie", csrf.cookie)
      .set("X-CSRF-Token", csrf.token)
      .send({
        email: "mentor@institution.edu",
        password: "correct-horse-battery",
        role: "Admin",
      });
    assert.equal(invalidRole.status, 400);
  });

  it("serves and updates only the authenticated student's own profile fields", async () => {
    const originalStudentFindOne = Student.findOne;
    const unauthenticatedUpdate = await request(app)
      .patch("/api/student/profile")
      .send({ fullName: "Injected", phoneNumber: "", personalEmail: "", address: "" });
    assert.equal(unauthenticatedUpdate.status, 401);

    const administratorSession = await sessionFor(users.find((user) => user.role === "Admin"));
    const forbiddenUpdate = await request(app)
      .patch("/api/student/profile")
      .set("Cookie", administratorSession.cookie)
      .send({ fullName: "Injected", phoneNumber: "", personalEmail: "", address: "" });
    assert.equal(forbiddenUpdate.status, 403);

    const profile = {
      _id: "64b000000000000000000101",
      user: ids.student,
      department: ids.department,
      studentId: "STU-001",
      fullName: "Sam Student",
      institutionalEmail: "student@institution.edu",
      academicYear: 2,
      semester: 3,
      section: "B",
      enrollmentStatus: "enrolled",
      status: "active",
      profileInfo: {
        course: "Computer Science",
        admissionYear: 2024,
        academicBatch: "2024-2028",
        dateOfBirth: "2005-04-03",
        gender: "Prefer not to say",
        phoneNumber: "",
      },
      createdAt: new Date("2025-08-15T00:00:00.000Z"),
      async save() {},
    };
    const filters = [];
    Student.findOne = (filter) => {
      filters.push(filter);
      const query = {
        lean: () => Promise.resolve(profile),
        then(resolve, reject) {
          return Promise.resolve(profile).then(resolve, reject);
        },
      };
      return query;
    };

    try {
      const session = await sessionFor(users.find((user) => user.role === "Student"));
      const response = await request(app)
        .get(`/api/student/profile?studentId=${ids.otherStudent}`)
        .set("Cookie", session.cookie);

      assert.equal(response.status, 200);
      assert.deepEqual(filters[0], { user: ids.student, status: "active" });
      assert.equal(response.body.profile.studentId, "STU-001");
      assert.equal(response.body.profile.fullName, "Sam Student");
      assert.equal(response.body.profile.department.name, "Computer Science");
      assert.equal(response.body.profile.course, "Computer Science");
      assert.equal(response.body.profile.dateOfBirth, "2005-04-03");
      assert.equal(response.body.profile.gender, "Prefer not to say");
      assert.equal(response.body.profile.admissionYear, 2024);
      assert.equal(response.body.profile.academicBatch, "2024-2028");
      assert.equal(response.body.profile.personalEmail, null);
      assert.equal(response.body.profile.address, null);
      assert.equal("passwordHash" in response.body.profile, false);
      assert.equal(response.body.profile.accountCreatedAt, profile.createdAt.toISOString());

      const update = await withCsrf(request(app).patch("/api/student/profile"), session)
        .send({
          fullName: " Updated Student ",
          phoneNumber: "+1 206 555 0142",
          personalEmail: "PERSONAL@EXAMPLE.EDU",
          address: "123 Campus Way",
        });
      assert.equal(update.status, 200);
      assert.equal(profile.fullName, "Updated Student");
      assert.equal(profile.profileInfo.phoneNumber, "+1 206 555 0142");
      assert.equal(profile.profileInfo.personalEmail, "personal@example.edu");
      assert.equal(profile.profileInfo.address, "123 Campus Way");
      assert.equal(update.body.profile.phoneNumber, "+1 206 555 0142");
      assert.equal(update.body.profile.fullName, "Updated Student");
      assert.equal(update.body.profile.personalEmail, "personal@example.edu");
      assert.equal(update.body.profile.address, "123 Campus Way");
      assert.equal(update.body.user.name, "Updated Student");

      const refreshed = await request(app)
        .get("/api/student/profile")
        .set("Cookie", session.cookie);
      assert.equal(refreshed.status, 200);
      assert.equal(refreshed.body.profile.fullName, "Updated Student");
      assert.equal(refreshed.body.profile.personalEmail, "personal@example.edu");
      assert.equal(refreshed.body.profile.address, "123 Campus Way");

      const invalid = await withCsrf(request(app).patch("/api/student/profile"), session)
        .send({
          fullName: "Updated Student",
          phoneNumber: "not a phone",
          personalEmail: "personal@example.edu",
          address: "123 Campus Way",
        });
      assert.equal(invalid.status, 400);
      const invalidEmail = await withCsrf(request(app).patch("/api/student/profile"), session)
        .send({
          fullName: "Updated Student",
          phoneNumber: "+1 206 555 0142",
          personalEmail: "invalid",
          address: "123 Campus Way",
        });
      assert.equal(invalidEmail.status, 400);
      const massAssignment = await withCsrf(request(app).patch("/api/student/profile"), session)
        .send({
          fullName: "Changed Name",
          phoneNumber: "+1 206 555 0142",
          personalEmail: "",
          address: "",
          academicYear: 9,
        });
      assert.equal(massAssignment.status, 400);
      assert.equal(profile.fullName, "Updated Student");
      assert.equal(profile.academicYear, 2);
      assert.ok(filters.every((filter) => filter.user === ids.student));
    } finally {
      Student.findOne = originalStudentFindOne;
    }
  });

  it("changes a student's password only after verifying the current password", async () => {
    const student = users.find((user) => user.role === "Student");
    const originalHash = student.passwordHash;
    student.save = async function save() {
      this.passwordHash = await bcrypt.hash(this.passwordHash, 4);
    };
    const session = await sessionFor(student);

    const wrongCurrentPassword = await withCsrf(request(app).post("/api/student/change-password"), session)
      .send({ currentPassword: "wrong-current-password", newPassword: "new-secure-password" });
    assert.equal(wrongCurrentPassword.status, 400);
    assert.equal(student.passwordHash, originalHash);

    const shortPassword = await withCsrf(request(app).post("/api/student/change-password"), session)
      .send({ currentPassword: "correct-horse-battery", newPassword: "too-short" });
    assert.equal(shortPassword.status, 400);
    assert.equal(student.passwordHash, originalHash);

    const changed = await withCsrf(request(app).post("/api/student/change-password"), session)
      .send({ currentPassword: "correct-horse-battery", newPassword: "new-secure-password" });
    assert.equal(changed.status, 200);
    assert.deepEqual(changed.body, { message: "Password changed successfully." });
    assert.equal(await bcrypt.compare("new-secure-password", student.passwordHash), true);
    assert.equal(student.tokenVersion, 1);
    assert.ok(changed.headers["set-cookie"].some((value) => value.startsWith("mentor_session=")));
    assert.equal("passwordHash" in changed.body, false);
  });

  it("rejects inactive accounts", async () => {
    const inactiveUser = users.find((user) => user.role === "Student");
    inactiveUser.status = "inactive";
    const csrf = await csrfCookie();
    const response = await request(app)
      .post("/api/auth/login")
      .set("Cookie", csrf.cookie)
      .set("X-CSRF-Token", csrf.token)
      .send({ email: inactiveUser.email, password: "correct-horse-battery" });

    assert.equal(response.status, 403);
    assert.match(response.body.message, /account is inactive/i);
  });

  it("requires CSRF protection for state-changing authentication requests", async () => {
    const response = await request(app)
      .post("/api/auth/login")
      .send({ email: "admin@institution.edu", password: "correct-horse-battery" });
    assert.equal(response.status, 403);
  });

  it("sets a password once using a hashed, expiring reset token and revokes sessions", async () => {
    const csrf = await csrfCookie();
    const token = randomBytes(32).toString("base64url");
    let update;
    User.findOneAndUpdate = async (filter, changes) => {
      assert.equal(
        filter.passwordResetTokenHash,
        createHash("sha256").update(token).digest("hex"),
      );
      assert.ok(filter.passwordResetExpiresAt.$gt instanceof Date);
      assert.equal("status" in filter, false);
      update = changes;
      return { _id: ids.student };
    };

    const response = await request(app)
      .post("/api/auth/password-reset")
      .set("Cookie", csrf.cookie)
      .set("X-CSRF-Token", csrf.token)
      .send({ token, password: "new-secure-password-2026" });

    assert.equal(response.status, 200);
    assert.equal(update.$inc.tokenVersion, 1);
    assert.equal(update.$unset.passwordResetTokenHash, 1);
    assert.match(update.$set.passwordHash, /^\$2[aby]\$/);
    assert.equal("passwordHash" in response.body, false);
    assert.match(response.body.message, /once your account is active/);
  });

  it("rate limits repeated login attempts", async () => {
    const csrf = await csrfCookie();
    const attempts = await Promise.all(
      Array.from({ length: 11 }, () =>
        request(app)
          .post("/api/auth/login")
          .set("Cookie", csrf.cookie)
          .set("X-CSRF-Token", csrf.token)
          .send({ email: "admin@institution.edu", password: "incorrect-password" }),
      ),
    );

    assert.equal(attempts.filter((response) => response.status === 429).length, 1);
  });

  it("uses Secure cookies in production", () => {
    const previousEnvironment = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    assert.equal(getSessionCookieOptions().secure, true);
    process.env.NODE_ENV = previousEnvironment;
  });

  it("does not expose demo-account creation unless explicitly enabled", async () => {
    process.env.NODE_ENV = "test";
    process.env.ENABLE_DEMO_ACCOUNTS = "true";
    const csrf = await csrfCookie();
    const response = await request(app)
      .post("/api/auth/demo-accounts")
      .set("Cookie", csrf.cookie)
      .set("X-CSRF-Token", csrf.token)
      .send({});

    assert.equal(response.status, 404);
    delete process.env.ENABLE_DEMO_ACCOUNTS;
  });

  it("creates a department with a normalized unique code", async () => {
    const session = await sessionFor(users.find((user) => user.role === "Admin"));
    let stored;
    Department.create = async (attributes) => {
      stored = attributes;
      return {
        ...attributes,
        _id: "64b000000000000000000020",
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    };
    Department.findById = (id) => {
      assert.equal(id, "64b000000000000000000020");
      const query = {
        populate: () => query,
        lean: async () => ({ ...stored, _id: id, hod: null, createdAt: new Date(), updatedAt: new Date() }),
      };
      return query;
    };

    const response = await withCsrf(request(app).post("/api/departments"), session)
      .send({ name: "Computer Science", code: "cs", description: "Computing" });

    assert.equal(response.status, 201);
    assert.equal(response.body.department.code, "CS");
    assert.equal(stored.status, "active");
  });

  it("rejects duplicate department codes with a conflict response", async () => {
    const session = await sessionFor(users.find((user) => user.role === "Admin"));
    Department.create = async () => {
      const error = new Error("duplicate key");
      error.code = 11000;
      throw error;
    };

    const response = await withCsrf(request(app).post("/api/departments"), session)
      .send({ name: "Duplicate Department", code: "CS" });

    assert.equal(response.status, 409);
    assert.match(response.body.message, /unique value already exists/i);
  });

  it("rejects department assignments to accounts that are not active HODs", async () => {
    const session = await sessionFor(users.find((user) => user.role === "Admin"));
    const response = await withCsrf(request(app).post("/api/departments"), session)
      .send({
        name: "Invalid HOD Department",
        code: "BAD-HOD",
        hod: ids.student,
      });

    assert.equal(response.status, 400);
    assert.match(response.body.message, /active HOD account/i);
  });

  it("creates a valid user with a one-time setup token, never a password", async () => {
    const session = await sessionFor(users.find((user) => user.role === "Admin"));
    User.create = async (attributes) => ({
      ...attributes,
      _id: "64b000000000000000000030",
      createdAt: new Date(),
      updatedAt: new Date(),
      toSafeJSON() {
        return {
          id: this._id,
          name: this.name,
          email: this.email,
          role: this.role,
          department: null,
          status: this.status,
        };
      },
    });

    const response = await withCsrf(request(app).post("/api/users"), session)
      .send({ name: "New Principal", email: "new.principal@institution.edu", role: "Principal" });

    assert.equal(response.status, 201);
    assert.equal(response.body.user.role, "Principal");
    assert.equal(typeof response.body.passwordSetupToken, "string");
    assert.equal("passwordHash" in response.body.user, false);
    assert.equal("password" in response.body.user, false);
  });

  it("creates one linked student record, secure login provisioning, and optional academic information", async () => {
    const session = await sessionFor(users.find((user) => user.role === "Admin"));
    const originalDepartmentFindById = Department.findById;
    const originalStudentCreate = Student.create;
    const originalStudentExists = Student.exists;
    const originalSummaryCreate = StudentAcademicSummary.create;
    const originalSemesterResultCreate = SemesterResult.create;
    let studentAttributes;
    let accountAttributes;
    let summaryAttributes;
    let semesterResultAttributes;
    Department.findById = () => ({
      select: () => Promise.resolve({ _id: ids.department, status: "active" }),
    });
    Student.exists = async () => null;
    User.exists = async () => null;
    User.create = async (attributes) => {
      accountAttributes = attributes;
      return {
        ...attributes,
        _id: "64b000000000000000000030",
        createdAt: new Date(),
        toSafeJSON() {
          return {
            id: this._id,
            name: this.name,
            email: this.email,
            role: this.role,
            department: this.department,
            status: this.status,
          };
        },
      };
    };
    Student.create = async (attributes) => {
      studentAttributes = attributes;
      return {
        ...attributes,
        _id: "64b000000000000000000101",
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    };
    StudentAcademicSummary.create = async (attributes) => {
      summaryAttributes = attributes;
      return { ...attributes, _id: "64b000000000000000000102" };
    };
    SemesterResult.create = async (attributes) => {
      semesterResultAttributes = attributes;
      return { ...attributes, _id: "64b000000000000000000103" };
    };

    try {
      const response = await withCsrf(request(app).post("/api/students"), session)
        .send({
          studentId: "S-101",
          fullName: "Sam Student",
          institutionalEmail: "sam@institution.edu",
          departmentId: ids.department,
          academicYear: 2,
          semester: 3,
          section: "A",
          status: "active",
          profileInfo: {
            dateOfBirth: "2005-04-03",
            gender: "Prefer not to say",
            personalEmail: "sam.personal@example.com",
            phoneNumber: "+1 206 555 0142",
            address: "123 Campus Way",
            course: "Computer Science",
            admissionYear: 2024,
            academicBatch: "2024-2028",
          },
          backlogCount: 1,
          previousSemesterResult: { academicYear: 1, semester: 2, percentage: 82.5, result: "Pass" },
        });

      assert.equal(response.status, 201);
      assert.equal(response.body.data.id, "64b000000000000000000101");
      assert.equal(response.body.data.userId, "64b000000000000000000030");
      assert.equal(response.body.data.profileInfo.dateOfBirth, "2005-04-03");
      assert.equal(response.body.provisionedAccount.user.email, "sam@institution.edu");
      assert.equal(typeof response.body.provisionedAccount.passwordSetupToken, "string");
      assert.equal("passwordHash" in response.body.provisionedAccount.user, false);
      assert.equal("password" in response.body.provisionedAccount.user, false);
      assert.equal(studentAttributes.user, "64b000000000000000000030");
      assert.equal(studentAttributes.profileInfo.academicBatch, "2024-2028");
      assert.equal(accountAttributes.role, "Student");
      assert.equal(accountAttributes.status, "active");
      assert.equal(accountAttributes.email, "sam@institution.edu");
      assert.equal(summaryAttributes.backlogCount, 1);
      assert.equal(semesterResultAttributes.percentage, 82.5);
    } finally {
      Department.findById = originalDepartmentFindById;
      Student.create = originalStudentCreate;
      Student.exists = originalStudentExists;
      StudentAcademicSummary.create = originalSummaryCreate;
      SemesterResult.create = originalSemesterResultCreate;
    }
  });

  it("activates an inactive student profile and its linked login account together", async () => {
    const session = await sessionFor(users.find((user) => user.role === "Admin"));
    const originalStudentFindById = Student.findById;
    const originalStudentFindOneAndUpdate = Student.findOneAndUpdate;
    const originalUserFindOneAndUpdate = User.findOneAndUpdate;
    const inactiveProfile = {
      _id: "64b000000000000000000101",
      user: ids.student,
      department: ids.department,
      studentId: "S-101",
      fullName: "Sam Student",
      institutionalEmail: "student@institution.edu",
      status: "inactive",
      profileInfo: {},
    };
    Student.findById = () => {
      const query = {
        populate() { return query; },
        then(resolve, reject) { return Promise.resolve(inactiveProfile).then(resolve, reject); },
      };
      return query;
    };
    Student.findOneAndUpdate = async (filter, update) => {
      assert.deepEqual(filter, { _id: inactiveProfile._id, status: "inactive" });
      assert.deepEqual(update, { $set: { status: "active" } });
      return { ...inactiveProfile, status: "active" };
    };
    User.findOneAndUpdate = async (filter, update) => {
      assert.deepEqual(filter, {
        _id: ids.student,
        department: ids.department,
        role: "Student",
        status: "inactive",
      });
      assert.equal(update.$set.status, "active");
      assert.equal(update.$inc.tokenVersion, 1);
      return { ...users.find((user) => user._id === ids.student), status: "active" };
    };
    try {
      const response = await withCsrf(
        request(app).patch(`/api/students/${inactiveProfile._id}`),
        session,
      ).send({ status: "active" });

      assert.equal(response.status, 200);
      assert.equal(response.body.data.status, "active");
      assert.equal("passwordHash" in response.body.data, false);
    } finally {
      Student.findById = originalStudentFindById;
      Student.findOneAndUpdate = originalStudentFindOneAndUpdate;
      User.findOneAndUpdate = originalUserFindOneAndUpdate;
    }
  });

  it("saves student profile edits to the shared Student and linked User records", async () => {
    const session = await sessionFor(users.find((user) => user.role === "Admin"));
    const originalStudentFindById = Student.findById;
    const originalStudentFindOneAndUpdate = Student.findOneAndUpdate;
    const originalStudentFindOne = Student.findOne;
    const originalUserFindOneAndUpdate = User.findOneAndUpdate;
    const originalNotificationUpdateOne = Notification.updateOne;
    const linkedUser = users.find((user) => user._id === ids.student);
    const profile = {
      _id: "64b000000000000000000101",
      user: linkedUser,
      department: ids.department,
      studentId: "STU-001",
      fullName: linkedUser.name,
      institutionalEmail: linkedUser.email,
      academicYear: 1,
      semester: 1,
      section: "A",
      enrollmentStatus: "enrolled",
      status: "active",
      profileInfo: {},
    };
    let studentUpdate;
    let accountUpdate;
    Student.findById = () => {
      const query = {
        populate() { return query; },
        then(resolve, reject) { return Promise.resolve(profile).then(resolve, reject); },
      };
      return query;
    };
    User.findOneAndUpdate = async (filter, update) => {
      accountUpdate = { filter, update };
      Object.assign(linkedUser, update.$set);
      return linkedUser;
    };
    Student.findOneAndUpdate = async (filter, update) => {
      studentUpdate = { filter, update };
      Object.assign(profile, update.$set);
      return profile;
    };
    Notification.updateOne = async () => ({ upsertedCount: 0 });
    try {
      const response = await withCsrf(
        request(app).patch(`/api/students/${profile._id}`),
        session,
      ).send({
        fullName: "Updated Student",
        institutionalEmail: "updated@institution.edu",
        academicYear: 3,
        semester: 5,
        section: "B",
        profileInfo: {
          phoneNumber: "+1 206 555 0142",
          course: "Computer Science",
          academicBatch: "2024-2028",
        },
      });

      assert.equal(response.status, 200);
      assert.deepEqual(accountUpdate.filter, {
        _id: linkedUser._id,
        department: ids.department,
        role: "Student",
        status: "active",
      });
      assert.deepEqual(accountUpdate.update.$set, {
        name: "Updated Student",
        email: "updated@institution.edu",
      });
      assert.equal(studentUpdate.update.$set.fullName, "Updated Student");
      assert.equal(studentUpdate.update.$set.institutionalEmail, "updated@institution.edu");
      assert.equal(studentUpdate.update.$set.academicYear, 3);
      assert.equal(studentUpdate.update.$set.profileInfo.course, "Computer Science");
      assert.equal(response.body.data.institutionalEmail, "updated@institution.edu");
      assert.equal("passwordHash" in response.body.data, false);

      Student.findOne = (filter) => {
        assert.deepEqual(filter, { user: ids.student, status: "active" });
        const query = {
          select() { return Promise.resolve({ _id: profile._id }); },
          lean() { return Promise.resolve(profile); },
        };
        return query;
      };
      const studentSession = await sessionFor(linkedUser);
      const portalResponse = await request(app)
        .get("/api/student/profile")
        .set("Cookie", studentSession.cookie);
      assert.equal(portalResponse.status, 200);
      assert.equal(portalResponse.body.profile.fullName, "Updated Student");
      assert.equal(portalResponse.body.profile.institutionalEmail, "updated@institution.edu");
      assert.equal(portalResponse.body.profile.academicYear, 3);
      assert.equal(portalResponse.body.profile.course, "Computer Science");
      assert.equal(portalResponse.body.profile.phoneNumber, "+1 206 555 0142");
    } finally {
      Student.findById = originalStudentFindById;
      Student.findOneAndUpdate = originalStudentFindOneAndUpdate;
      Student.findOne = originalStudentFindOne;
      User.findOneAndUpdate = originalUserFindOneAndUpdate;
      Notification.updateOne = originalNotificationUpdateOne;
    }
  });

  it("rejects invalid and privileged account roles", async () => {
    const session = await sessionFor(users.find((user) => user.role === "Admin"));
    for (const role of ["Admin", "Student", "Superuser"]) {
      const response = await withCsrf(request(app).post("/api/users"), session)
        .send({ name: "Forbidden", email: "forbidden@institution.edu", role });
      assert.equal(response.status, 400);
    }
  });

  it("deactivates accounts and increments their session version", async () => {
    const session = await sessionFor(users.find((user) => user.role === "Admin"));
    const principal = users.find((user) => user.role === "Principal");
    const previousVersion = principal.tokenVersion;
    principal.save = async () => {};

    const response = await withCsrf(
      request(app).post(`/api/users/${principal._id}/deactivate`),
      session,
    );

    assert.equal(response.status, 200);
    assert.equal(principal.status, "inactive");
    assert.equal(principal.tokenVersion, previousVersion + 1);
    assert.equal("passwordHash" in response.body.user, false);
  });

  it("does not allow generic account routes to deactivate a student login", async () => {
    const session = await sessionFor(users.find((user) => user.role === "Admin"));
    const student = users.find((user) => user.role === "Student");
    const previousVersion = student.tokenVersion;
    student.save = async () => {};

    const response = await withCsrf(
      request(app).post(`/api/users/${student._id}/deactivate`),
      session,
    );

    assert.equal(response.status, 404);
    assert.equal(student.status, "active");
    assert.equal(student.tokenVersion, previousVersion);
  });

  it("denies unauthenticated and non-admin access to management endpoints", async () => {
    const unauthenticated = await request(app).get("/api/departments");
    const studentSession = await sessionFor(users.find((user) => user.role === "Student"));
    const forbidden = await request(app)
      .get("/api/users")
      .set("Cookie", studentSession.cookie);

    assert.equal(unauthenticated.status, 401);
    assert.equal(forbidden.status, 403);
  });

  it("requires CSRF protection for management writes", async () => {
    const session = await sessionFor(users.find((user) => user.role === "Admin"));
    const response = await request(app)
      .post("/api/departments")
      .set("Cookie", session.cookie)
      .send({ name: "Unsafe Department", code: "UNSAFE" });

    assert.equal(response.status, 403);
    assert.match(response.body.message, /security token/i);
  });

  it("denies unauthenticated resource access", async () => {
    const response = await request(app).get(`/api/students/${ids.student}`);
    assert.equal(response.status, 401);
  });

  it("denies unauthenticated access to support-risk assessments", async () => {
    const profileResponse = await request(app).get(`/api/students/${ids.student}/risk`);
    const dashboardResponse = await request(app).get("/api/support/risk-assessments");
    assert.equal(profileResponse.status, 401);
    assert.equal(dashboardResponse.status, 401);
  });

  it("enforces server-side role authorization", async () => {
    const session = await sessionFor(users.find((user) => user.role === "Student"));
    const response = await request(app)
      .get("/api/admin/ping")
      .set("Cookie", session.cookie);

    assert.equal(response.status, 403);
  });

  it("allows a student to read their own record but denies another student's record", async () => {
    const session = await sessionFor(users.find((user) => user.role === "Student"));
    const own = await request(app)
      .get(`/api/students/${ids.student}`)
      .set("Cookie", session.cookie);
    const other = await request(app)
      .get(`/api/students/${ids.otherStudent}`)
      .set("Cookie", session.cookie);

    assert.equal(own.status, 200, JSON.stringify(own.body));
    assert.equal(own.body.student.id, ids.student);
    assert.equal("passwordHash" in own.body.student, false);
    assert.equal(other.status, 403);
  });

  it("allows mentors only to access assigned students", async () => {
    const session = await sessionFor(users.find((user) => user.role === "Faculty/Mentor"));
    const assigned = await request(app)
      .get(`/api/students/${ids.student}`)
      .set("Cookie", session.cookie);
    const unassigned = await request(app)
      .get(`/api/students/${ids.otherStudent}`)
      .set("Cookie", session.cookie);

    assert.equal(assigned.status, 200);
    assert.equal(unassigned.status, 403);
  });

  it("restricts HOD department reads to their own department", async () => {
    const session = await sessionFor(users.find((user) => user.role === "HOD"));
    const own = await request(app)
      .get(`/api/departments/${ids.department}`)
      .set("Cookie", session.cookie);
    const other = await request(app)
      .get(`/api/departments/${ids.otherDepartment}`)
      .set("Cookie", session.cookie);

    assert.equal(own.status, 200);
    assert.equal(own.body.department.code, "CS");
    assert.equal(other.status, 403);
  });

  it("revokes a session on logout", async () => {
    const session = await sessionFor(users.find((user) => user.role === "Admin"));
    const response = await request(app)
      .post("/api/auth/logout")
      .set("Cookie", `${session.cookie}; ${session.csrf.cookie}`)
      .set("X-CSRF-Token", session.csrf.token);
    assert.equal(response.status, 204);

    const afterLogout = await request(app)
      .get("/api/admin/ping")
      .set("Cookie", session.cookie);
    assert.equal(afterLogout.status, 401);
  });

  it("rejects sessions after the account becomes inactive", async () => {
    const student = users.find((user) => user.role === "Student");
    const session = await sessionFor(student);
    student.status = "inactive";
    const response = await request(app)
      .get(`/api/students/${ids.student}`)
      .set("Cookie", session.cookie);

    assert.equal(response.status, 401);
  });
});
