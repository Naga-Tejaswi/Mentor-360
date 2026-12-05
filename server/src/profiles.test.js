import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import request from "supertest";
import AcademicSettings from "./models/AcademicSettings.js";
import app from "./app.js";
import AuditLog from "./models/AuditLog.js";
import AcademicRecord from "./models/AcademicRecord.js";
import AttendanceRecord from "./models/AttendanceRecord.js";
import Department from "./models/Department.js";
import Faculty from "./models/Faculty.js";
import MentorAssignment from "./models/MentorAssignment.js";
import Notification from "./models/Notification.js";
import Student from "./models/Student.js";
import User from "./models/User.js";
import { signAccessToken } from "./middleware/auth.js";
import {
  canManageDepartment,
  deactivateLinkedUser,
  parseAssignmentDate,
  parseCsv,
  provisionLinkedUser,
  reserveFacultyCapacity,
  studentListSort,
  updateLinkedUser,
  validateStudentBody,
  validateStudentCreationBody,
} from "./routes/profiles.js";

const departmentId = "64b000000000000000000010";
const otherDepartmentId = "64b000000000000000000011";
const hodUserId = "64b000000000000000000041";
process.env.JWT_SECRET = "test-jwt-secret-that-is-long-enough-for-security";
process.env.CSRF_SECRET = "test-csrf-secret-that-is-long-enough-for-security";
process.env.NODE_ENV = "test";

function mockQuery(value) {
  const query = {
    select() { return query; },
    populate() { return query; },
    lean() { return query; },
    then(resolve, reject) {
      return Promise.resolve(value).then(resolve, reject);
    },
  };
  return query;
}

async function csrfFor(user) {
  const csrf = await request(app).get("/api/auth/csrf");
  return {
    cookie: `${csrf.headers["set-cookie"][0].split(";")[0]}; mentor_session=${signAccessToken(user)}`,
    token: csrf.body.csrfToken,
  };
}

describe("Phase 4 profile backend", () => {
  it("allows administrators globally and limits HOD operations to their department", () => {
    assert.equal(canManageDepartment({ role: "Admin" }, "another-department"), true);
    assert.equal(canManageDepartment({ role: "HOD", department: departmentId }, departmentId), true);
    assert.equal(canManageDepartment({ role: "HOD", department: departmentId }, "64b000000000000000000011"), false);
    assert.equal(canManageDepartment({ role: "Principal", department: departmentId }, departmentId), false);
    assert.equal(canManageDepartment({ role: "Faculty/Mentor", department: departmentId }, departmentId), false);
  });

  it("requires authentication before profile provisioning or legacy assignments", async () => {
    const [student, assignment] = await Promise.all([
      request(app).post("/api/students").send({ fullName: "Injected", institutionalEmail: "x@school.edu" }),
      request(app).post("/api/mentor-assignments").send({ studentIds: [], mentorId: "64b000000000000000000001" }),
    ]);
    assert.equal(student.status, 401);
    assert.equal(assignment.status, 401);
  });

  it("rejects HOD mentor assignment requests for a student outside the assigned department", async () => {
    const originals = {
      studentFindById: Student.findById,
      userFindById: User.findById,
    };
    const hod = {
      _id: hodUserId,
      role: "HOD",
      status: "active",
      tokenVersion: 0,
      department: departmentId,
    };
    const foreignStudent = {
      _id: "64b000000000000000000021",
      user: "64b000000000000000000022",
      department: otherDepartmentId,
      studentId: "REG-FOREIGN",
      status: "active",
    };
    User.findById = (id) => mockQuery(id.toString() === hodUserId ? hod : null);
    Student.findById = () => mockQuery(foreignStudent);
    try {
      const csrf = await csrfFor(hod);
      const response = await request(app)
        .post("/api/assignments")
        .set("Cookie", csrf.cookie)
        .set("X-CSRF-Token", csrf.token)
        .send({
          studentId: foreignStudent._id,
          facultyId: "64b000000000000000000031",
          assignmentDate: new Date().toISOString().slice(0, 10),
        });

      assert.equal(response.status, 403);
      assert.match(response.body.message, /access to this department/);
    } finally {
      Student.findById = originals.studentFindById;
      User.findById = originals.userFindById;
    }
  });

  it("provisions a new mentor student only in the authenticated department and assigns the authenticated mentor", async () => {
    const originals = {
      userFindById: User.findById,
      userExists: User.exists,
      userCreate: User.create,
      settingsFindOne: AcademicSettings.findOne,
      departmentFindById: Department.findById,
      facultyFindOne: Faculty.findOne,
      facultyUpdateOne: Faculty.updateOne,
      studentExists: Student.exists,
      studentCreate: Student.create,
      studentUpdateOne: Student.updateOne,
      assignmentCreate: MentorAssignment.create,
      auditCreate: AuditLog.create,
      notificationUpdate: Notification.updateOne,
    };
    const mentor = {
      _id: "64b000000000000000000030",
      role: "Faculty/Mentor",
      department: departmentId,
      status: "active",
      tokenVersion: 0,
    };
    const studentUserId = "64b000000000000000000031";
    const studentProfileId = "64b000000000000000000032";
    const facultyProfileId = "64b000000000000000000033";
    const faculty = {
      _id: facultyProfileId,
      user: mentor._id,
      department: departmentId,
      facultyId: "FAC-10",
      designation: "Mentor",
    };
    let createdUser;
    let createdStudent;
    let createdAssignment;
    let facultyLookupFilter;
    try {
      User.findById = (id) => mockQuery(id === mentor._id ? mentor : null);
      User.exists = async () => false;
      User.create = async (attributes) => {
        createdUser = { _id: studentUserId, ...attributes };
        return createdUser;
      };
      Department.findById = () => mockQuery({ status: "active" });
      AcademicSettings.findOne = () => ({
        sort() { return this; },
        select() { return this; },
        lean: async () => ({ enrollmentStatus: "open" }),
      });
      Faculty.findOne = (filter) => {
        facultyLookupFilter = filter;
        return mockQuery(faculty);
      };
      Faculty.updateOne = async () => ({ modifiedCount: 1 });
      Student.exists = async () => false;
      Student.create = async (attributes) => {
        createdStudent = { _id: studentProfileId, ...attributes };
        return createdStudent;
      };
      Student.updateOne = async () => ({ modifiedCount: 1 });
      MentorAssignment.create = async (attributes) => {
        createdAssignment = { _id: "64b000000000000000000034", ...attributes };
        return createdAssignment;
      };
      AuditLog.create = async () => ({ _id: "64b000000000000000000035" });
      Notification.updateOne = async () => ({ upsertedCount: 0 });

      const csrf = await csrfFor(mentor);
      const response = await request(app)
        .post("/api/students")
        .set("Cookie", csrf.cookie)
        .set("X-CSRF-Token", csrf.token)
        .send({
          studentId: "S-301",
          fullName: "Assigned Student",
          institutionalEmail: "assigned@college.edu",
          academicYear: 2,
          semester: 3,
          section: "A",
          profileInfo: { course: "Computer Science", phoneNumber: "+1 206 555 0142" },
        });

      assert.equal(response.status, 201);
      assert.equal(createdUser.role, "Student");
      assert.equal(createdUser.department, departmentId);
      assert.equal(createdStudent.user, studentUserId);
      assert.equal(createdStudent.department, departmentId);
      assert.deepEqual(facultyLookupFilter, {
        user: mentor._id,
        department: departmentId,
        status: "active",
        mentorAvailability: true,
      });
      assert.equal(createdAssignment.mentor, mentor._id);
      assert.equal(createdAssignment.student, studentUserId);
      assert.equal(createdAssignment.facultyProfile, facultyProfileId);
      assert.equal(createdAssignment.studentProfile, studentProfileId);
      assert.equal(createdAssignment.assignedBy, mentor._id);
      assert.equal(response.body.provisionedAccount.user.email, "assigned@college.edu");
      assert.ok(response.body.provisionedAccount.passwordSetupToken);
      assert.equal(JSON.stringify(response.body).includes("passwordHash"), false);
      assert.equal(JSON.stringify(response.body).includes("passwordResetTokenHash"), false);
    } finally {
      User.findById = originals.userFindById;
      User.exists = originals.userExists;
      User.create = originals.userCreate;
      AcademicSettings.findOne = originals.settingsFindOne;
      Department.findById = originals.departmentFindById;
      Faculty.findOne = originals.facultyFindOne;
      Faculty.updateOne = originals.facultyUpdateOne;
      Student.exists = originals.studentExists;
      Student.create = originals.studentCreate;
      Student.updateOne = originals.studentUpdateOne;
      MentorAssignment.create = originals.assignmentCreate;
      AuditLog.create = originals.auditCreate;
      Notification.updateOne = originals.notificationUpdate;
    }
  });

  it("rejects mentor student creation for another department or another mentor", async () => {
    const originals = {
      userFindById: User.findById,
      facultyFindOne: Faculty.findOne,
    };
    const mentor = {
      _id: "64b000000000000000000036",
      role: "Faculty/Mentor",
      department: departmentId,
      status: "active",
      tokenVersion: 0,
    };
    try {
      User.findById = (id) => mockQuery(id === mentor._id ? mentor : null);
      Faculty.findOne = () => mockQuery({
        _id: "64b000000000000000000037",
        user: mentor._id,
        department: departmentId,
      });
      const csrf = await csrfFor(mentor);
      const base = {
        studentId: "S-302",
        fullName: "Assigned Student",
        institutionalEmail: "assigned2@college.edu",
        academicYear: 2,
        semester: 3,
        section: "A",
      };
      const wrongDepartment = await request(app)
        .post("/api/students")
        .set("Cookie", csrf.cookie)
        .set("X-CSRF-Token", csrf.token)
        .send({ ...base, departmentId: "64b000000000000000000011" });
      assert.equal(wrongDepartment.status, 403);

      const wrongMentor = await request(app)
        .post("/api/students")
        .set("Cookie", csrf.cookie)
        .set("X-CSRF-Token", csrf.token)
        .send({ ...base, mentorId: "64b000000000000000000038" });
      assert.equal(wrongMentor.status, 403);
    } finally {
      User.findById = originals.userFindById;
      Faculty.findOne = originals.facultyFindOne;
    }
  });

  it("enforces capacity with a single conditional atomic increment under concurrency", async () => {
    const state = { count: 0, maximum: 3 };
    const fakeFaculty = {
      async updateOne(filter, update) {
        assert.deepEqual(filter.$expr, { $lt: ["$assignedMenteeCount", "$maxMenteeCapacity"] });
        if (
          filter.status !== "active" ||
          filter.mentorAvailability !== true ||
          state.count >= state.maximum
        ) return { modifiedCount: 0 };
        state.count += update.$inc.assignedMenteeCount;
        return { modifiedCount: 1 };
      },
    };
    const results = await Promise.all(
      Array.from({ length: 12 }, () =>
        reserveFacultyCapacity(fakeFaculty, "faculty", "department"),
      ),
    );
    assert.equal(results.filter(Boolean).length, state.maximum);
    assert.equal(state.count, state.maximum);
  });

  it("prevents duplicate active assignments and preserves reassignment history fields", () => {
    const activeStudentIndex = MentorAssignment.schema.indexes().find(
      ([keys, options]) => keys.student === 1 && keys.active === 1 && options.unique,
    );
    assert.ok(activeStudentIndex);
    assert.deepEqual(activeStudentIndex[1].partialFilterExpression, { active: true });
    const historyPath = MentorAssignment.schema.path("reassignmentHistory");
    assert.ok(historyPath);
    for (const field of ["mentor", "facultyProfile", "assignedBy", "assignmentDate", "endedAt"]) {
      assert.ok(historyPath.schema.path(field));
    }
    assert.ok(MentorAssignment.schema.path("facultyProfile"));
    assert.ok(MentorAssignment.schema.path("studentProfile"));
    assert.ok(MentorAssignment.schema.path("endedAt"));
    assert.ok(Student.schema.indexes().some(([keys, options]) => keys.studentId === 1 && options.unique));
    assert.ok(Student.schema.indexes().some(([keys, options]) => keys.institutionalEmail === 1 && options.unique));
    assert.ok(Faculty.schema.indexes().some(([keys, options]) => keys.facultyId === 1 && options.unique));
  });

  it("uses a single linked student profile for login, attendance, academics, and mentor assignments", async () => {
    const userLink = Student.schema.path("user");
    assert.equal(userLink.options.ref, "User");
    assert.equal(userLink.options.required, true);
    assert.equal(userLink.options.unique, true);
    assert.equal(AttendanceRecord.schema.path("student").options.ref, "Student");
    assert.equal(AcademicRecord.schema.path("student").options.ref, "Student");
    assert.equal(MentorAssignment.schema.path("studentProfile").options.ref, "Student");
    assert.equal(MentorAssignment.schema.path("student").options.ref, "User");
  });

  it("accepts only the student enrollment statuses supported by MongoDB", () => {
    assert.equal(validateStudentBody({ enrollmentStatus: "suspended" }, true), null);
    assert.match(
      validateStudentBody({ enrollmentStatus: "leave" }, true),
      /enrollmentStatus is invalid/,
    );
  });

  it("allows only supported and deterministic student-list sort orders", () => {
    assert.deepEqual(studentListSort("registration", "desc"), {
      sort: { studentId: -1, _id: 1 },
    });
    assert.deepEqual(studentListSort("year", "asc"), {
      sort: { academicYear: 1, _id: 1 },
    });
    assert.deepEqual(studentListSort("semester", "desc"), {
      sort: { semester: -1, _id: 1 },
    });
    assert.match(studentListSort("password", "asc").error, /sortBy/);
    assert.match(studentListSort("name", "sideways").error, /sortOrder/);
  });

  it("accepts valid past or current assignment dates and rejects invalid or future dates", () => {
    const now = new Date("2026-03-10T12:00:00.000Z");
    assert.equal(parseAssignmentDate("2026-03-09", now).toISOString(), "2026-03-09T00:00:00.000Z");
    assert.equal(parseAssignmentDate("2026-03-10", now).toISOString(), "2026-03-10T00:00:00.000Z");
    assert.equal(parseAssignmentDate("2026-03-11", now), null);
    assert.equal(parseAssignmentDate("2026-02-30", now), null);
    assert.equal(parseAssignmentDate("2026/03/10", now), null);
    assert.equal(parseAssignmentDate(undefined, now), now);
  });

  it("validates the expanded student creation fields and rejects unrecognized sensitive data", () => {
    const body = {
      studentId: " S-101 ",
      fullName: "Sam Student",
      institutionalEmail: "sam@school.edu",
      departmentId,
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
      mentorId: "64b000000000000000000021",
      assignmentDate: "2026-12-01",
      backlogCount: 0,
      previousSemesterResult: {
        academicYear: 1,
        semester: 2,
        percentage: 82.5,
        result: "Pass",
      },
    };
    assert.equal(validateStudentCreationBody(body), null);
    assert.match(
      validateStudentCreationBody({ ...body, profileInfo: { ...body.profileInfo, dateOfBirth: "2025-02-30" } }),
      /dateOfBirth/,
    );
    assert.match(
      validateStudentCreationBody({ ...body, profileInfo: { ...body.profileInfo, personalEmail: "invalid" } }),
      /personalEmail/,
    );
    assert.match(
      validateStudentCreationBody({ ...body, profileInfo: { ...body.profileInfo, phoneNumber: "letters1234567" } }),
      /phoneNumber/,
    );
    assert.match(
      validateStudentCreationBody({ ...body, previousSemesterResult: { academicYear: 1, semester: 2, percentage: 150 } }),
      /percentage/,
    );
    assert.match(
      validateStudentCreationBody({ ...body, profileInfo: { ...body.profileInfo, password: "plaintext" } }),
      /Unsupported profileInfo field/,
    );
    assert.match(
      validateStudentCreationBody({ ...body, status: "inactive" }),
      /cannot be assigned a mentor/,
    );
  });

  it("parses quoted CSV fields and reports malformed rows before import", () => {
    const csv = [
      "userId,studentId,fullName,institutionalEmail,academicYear,semester,section",
      '64b000000000000000000001,S-1,"Doe, Jane",jane@school.edu,2,3,A',
      '64b000000000000000000002,S-2,"Jane ""JJ"" Smith",jj@school.edu,1,1,B',
    ].join("\r\n");
    const rows = parseCsv(csv);
    assert.equal(rows[0].fullName, "Doe, Jane");
    assert.equal(rows[1].fullName, 'Jane "JJ" Smith');

    const errors = rows.map((row) => validateStudentBody({ ...row, departmentId, academicYear: "invalid" }));
    assert.equal(errors.length, rows.length);
    assert.ok(errors.every((error) => /academicYear/.test(error)));
    assert.throws(() => parseCsv('a,b\r\n"unterminated,x'), /unclosed quoted field/i);
    assert.throws(() => parseCsv("a,b\r\none"), /unexpected number of columns/i);
  });

  it("provisions only least-privilege profile users and stores a hash of the setup token", async () => {
    const originalCreate = User.create;
    let stored;
    User.create = async (attributes) => {
      stored = attributes;
      return {
        ...attributes,
        _id: "64b000000000000000000020",
        toString() { return this._id; },
      };
    };
    try {
      const { user, setupToken, passwordResetExpiresAt } = await provisionLinkedUser({
        name: "Student Name",
        email: "student@school.edu",
        role: "Student",
        departmentId,
      });
      assert.equal(user.role, "Student");
      assert.equal(user.department, departmentId);
      assert.equal(stored.passwordResetTokenHash, createHash("sha256").update(setupToken).digest("hex"));
      assert.notEqual(stored.passwordResetTokenHash, setupToken);
      assert.ok(passwordResetExpiresAt.getTime() > Date.now());
      const inactiveProvision = await provisionLinkedUser({
        name: "Inactive Student",
        email: "inactive@school.edu",
        role: "Student",
        departmentId,
        status: "inactive",
      });
      assert.equal(inactiveProvision.user.status, "inactive");
      assert.equal(stored.status, "inactive");
      assert.notEqual(stored.passwordResetTokenHash, inactiveProvision.setupToken);
      await assert.rejects(
        provisionLinkedUser({
          name: "Admin",
          email: "admin@school.edu",
          role: "Admin",
          departmentId,
        }),
        /only student or faculty accounts/i,
      );
    } finally {
      User.create = originalCreate;
    }
  });

  it("synchronizes linked account identity with active, role- and department-scoped updates", async () => {
    let updateCall;
    const fakeUserModel = {
      async findOneAndUpdate(filter, update, options) {
        updateCall = { filter, update, options };
        return { _id: filter._id, ...update.$set };
      },
    };
    const result = await updateLinkedUser(fakeUserModel, {
      userId: "64b000000000000000000020",
      departmentId,
      role: "Student",
      changes: { fullName: " Updated Name ", institutionalEmail: "NEW@SCHOOL.EDU" },
    });
    assert.deepEqual(updateCall.filter, {
      _id: "64b000000000000000000020",
      department: departmentId,
      role: "Student",
      status: "active",
    });
    assert.deepEqual(updateCall.update.$set, { name: "Updated Name", email: "new@school.edu" });
    assert.equal(updateCall.options.runValidators, true);
    assert.equal(result.email, "new@school.edu");
  });

  it("deactivates linked accounts, clears setup tokens, and revokes existing sessions", async () => {
    let updateCall;
    const fakeUserModel = {
      async findOneAndUpdate(filter, update, options) {
        updateCall = { filter, update, options };
        return { _id: filter._id };
      },
    };
    await deactivateLinkedUser(fakeUserModel, {
      userId: "64b000000000000000000020",
      departmentId,
      role: "Faculty/Mentor",
    });
    assert.deepEqual(updateCall.filter, {
      _id: "64b000000000000000000020",
      department: departmentId,
      role: "Faculty/Mentor",
    });
    assert.deepEqual(updateCall.update, {
      $set: { status: "inactive" },
      $unset: { passwordResetTokenHash: 1, passwordResetExpiresAt: 1 },
      $inc: { tokenVersion: 1 },
    });
    assert.equal(updateCall.options.runValidators, true);
  });
});
