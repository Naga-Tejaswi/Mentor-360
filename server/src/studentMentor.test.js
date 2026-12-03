import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import request from "supertest";
import app from "./app.js";
import AuditLog from "./models/AuditLog.js";
import Department from "./models/Department.js";
import Faculty from "./models/Faculty.js";
import MentorAssignment from "./models/MentorAssignment.js";
import MentoringSession from "./models/MentoringSession.js";
import Student from "./models/Student.js";
import User from "./models/User.js";
import { signAccessToken } from "./middleware/auth.js";

process.env.JWT_SECRET = "test-jwt-secret-that-is-long-enough-for-security";
process.env.CSRF_SECRET = "test-csrf-secret-that-is-long-enough-for-security";

const ids = {
  studentUser: "64b000000000000000000001",
  otherStudentUser: "64b000000000000000000002",
  mentorUser: "64b000000000000000000003",
  studentProfile: "64b000000000000000000011",
  department: "64b000000000000000000010",
  session: "64b000000000000000000020",
};

const originals = {
  userFindById: User.findById,
  userFindOne: User.findOne,
  studentFindOne: Student.findOne,
  departmentFindById: Department.findById,
  facultyFindOne: Faculty.findOne,
  assignmentFindOne: MentorAssignment.findOne,
  sessionFind: MentoringSession.find,
  sessionCountDocuments: MentoringSession.countDocuments,
  sessionFindOne: MentoringSession.findOne,
  auditCreate: AuditLog.create,
};

function mockQuery(value) {
  const query = {
    select() { return query; },
    populate() { return query; },
    sort() { return query; },
    skip() { return query; },
    limit() { return query; },
    lean() { return Promise.resolve(value); },
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
  };
  return query;
}

function studentUser() {
  return {
    _id: ids.studentUser,
    role: "Student",
    department: ids.department,
    status: "active",
    tokenVersion: 0,
  };
}

function sessionRecord(overrides = {}) {
  return {
    _id: ids.session,
    student: ids.studentUser,
    mentor: { _id: ids.mentorUser, name: "Assigned Mentor", email: "mentor@institution.edu" },
    department: ids.department,
    sessionDate: new Date("2026-11-02T10:00:00.000Z"),
    type: "Academic Guidance",
    status: "Completed",
    studentVisibleSummary: "We reviewed the study plan.",
    discussionSummary: "staff-only discussion",
    privateMentorNotes: "confidential staff note",
    actionPlan: "Review the reading list.",
    followUpDate: null,
    followUpCompleted: false,
    studentFeedback: null,
    async save() {},
    ...overrides,
  };
}

async function authenticated(user = studentUser()) {
  const csrf = await request(app).get("/api/auth/csrf");
  return {
    cookie: `${csrf.headers["set-cookie"][0].split(";")[0]}; mentor_session=${signAccessToken(user)}`,
    token: csrf.body.csrfToken,
  };
}

function mockOwnStudentAndUser(role = "Student") {
  const user = { ...studentUser(), role };
  User.findById = () => mockQuery(user);
  Student.findOne = (filter) => {
    assert.deepEqual(filter, { user: ids.studentUser, status: "active" });
    return mockQuery({ _id: ids.studentProfile, user: ids.studentUser, department: ids.department });
  };
  Department.findById = () => ({
    select() { return this; },
    lean() { return Promise.resolve({ _id: ids.department, name: "Computing" }); },
  });
  return user;
}

afterEach(() => {
  User.findById = originals.userFindById;
  User.findOne = originals.userFindOne;
  Student.findOne = originals.studentFindOne;
  Department.findById = originals.departmentFindById;
  Faculty.findOne = originals.facultyFindOne;
  MentorAssignment.findOne = originals.assignmentFindOne;
  MentoringSession.find = originals.sessionFind;
  MentoringSession.countDocuments = originals.sessionCountDocuments;
  MentoringSession.findOne = originals.sessionFindOne;
  AuditLog.create = originals.auditCreate;
});

test("student mentor endpoint returns only the authenticated student's active assignment", async () => {
  const student = mockOwnStudentAndUser();
  MentorAssignment.findOne = (filter) => {
    assert.deepEqual(filter, {
      student: ids.studentUser,
      department: ids.department,
      active: true,
      status: "active",
    });
    return {
      select() { return this; },
      lean() { return Promise.resolve({ mentor: ids.mentorUser, status: "active", assignmentDate: new Date("2026-01-01") }); },
    };
  };
  User.findOne = (filter) => {
    assert.deepEqual(filter, {
      _id: ids.mentorUser,
      role: "Faculty/Mentor",
      status: "active",
      department: ids.department,
    });
    return {
      select() { return this; },
      lean() { return Promise.resolve({ _id: ids.mentorUser, name: "Assigned Mentor", email: "mentor@institution.edu" }); },
    };
  };
  Faculty.findOne = () => ({
    select() { return this; },
    lean() { return Promise.resolve({ facultyId: "FAC-10", designation: "Senior Lecturer" }); },
  });

  const response = await request(app)
    .get("/api/student/mentor")
    .set("Cookie", `mentor_session=${signAccessToken(student)}`);
  assert.equal(response.status, 200);
  assert.equal(response.body.mentor.name, "Assigned Mentor");
  assert.equal(response.body.mentor.facultyId, "FAC-10");
  assert.equal(response.body.mentor.department.name, "Computing");
  assert.equal(response.body.assignment.status, "active");

  const noClientIdentity = await request(app)
    .get(`/api/student/mentor?studentId=${ids.otherStudentUser}`)
    .set("Cookie", `mentor_session=${signAccessToken(student)}`);
  assert.equal(noClientIdentity.status, 400);
});

test("student mentoring history applies safe filters and paginates only owned sessions", async () => {
  const student = mockOwnStudentAndUser();
  const filters = [];
  MentoringSession.find = (filter) => {
    filters.push(filter);
    return mockQuery([sessionRecord()]);
  };
  MentoringSession.countDocuments = async (filter) => {
    filters.push(filter);
    return 3;
  };
  const response = await request(app)
    .get("/api/student/mentoring-history")
    .query({
      status: "Completed",
      type: "Academic Guidance",
      from: "2026-11-01",
      to: "2026-11-03",
      page: 2,
      pageSize: 2,
    })
    .set("Cookie", `mentor_session=${signAccessToken(student)}`);
  assert.equal(response.status, 200);
  assert.deepEqual(filters[0], {
    student: ids.studentUser,
    status: "Completed",
    type: "Academic Guidance",
    sessionDate: {
      $gte: new Date("2026-11-01T00:00:00.000Z"),
      $lt: new Date("2026-11-04T00:00:00.000Z"),
    },
  });
  assert.equal(response.body.pagination.page, 2);
  assert.equal(response.body.pagination.pages, 2);
  assert.equal(response.body.sessions[0].studentVisibleSummary, "We reviewed the study plan.");
  assert.equal("discussionSummary" in response.body.sessions[0], false);
  assert.equal("privateMentorNotes" in response.body.sessions[0], false);

  const invalid = await request(app)
    .get("/api/student/mentoring-history?status=Unknown")
    .set("Cookie", `mentor_session=${signAccessToken(student)}`);
  assert.equal(invalid.status, 400);
});

test("only the owner can submit one feedback record for a completed session", async () => {
  const student = mockOwnStudentAndUser();
  let feedbackSession = sessionRecord();
  let saves = 0;
  feedbackSession.save = async function save() { saves += 1; };
  MentoringSession.findOne = (filter) => {
    assert.deepEqual(filter, { _id: ids.session, student: ids.studentUser });
    return Promise.resolve(feedbackSession);
  };
  AuditLog.create = async () => ({});
  const csrf = await authenticated(student);
  const submitted = await request(app)
    .post(`/api/student/mentoring-sessions/${ids.session}/feedback`)
    .set("Cookie", csrf.cookie)
    .set("X-CSRF-Token", csrf.token)
    .send({ rating: 5, comment: "Helpful planning session." });
  assert.equal(submitted.status, 201);
  assert.equal(submitted.body.feedback.rating, 5);
  assert.equal(feedbackSession.studentFeedback.comment, "Helpful planning session.");
  assert.equal(saves, 1);

  const duplicate = await request(app)
    .post(`/api/student/mentoring-sessions/${ids.session}/feedback`)
    .set("Cookie", csrf.cookie)
    .set("X-CSRF-Token", csrf.token)
    .send({ rating: 4, comment: "" });
  assert.equal(duplicate.status, 409);

  MentoringSession.findOne = async () => null;
  const anotherStudent = { ...student, _id: ids.otherStudentUser };
  User.findById = () => mockQuery(anotherStudent);
  Student.findOne = (filter) => {
    assert.deepEqual(filter, { user: ids.otherStudentUser, status: "active" });
    return mockQuery({
      _id: "64b000000000000000000012",
      user: ids.otherStudentUser,
      department: ids.department,
    });
  };
  const otherCsrf = await authenticated(anotherStudent);
  const inaccessible = await request(app)
    .post(`/api/student/mentoring-sessions/${ids.session}/feedback`)
    .set("Cookie", otherCsrf.cookie)
    .set("X-CSRF-Token", otherCsrf.token)
    .send({ rating: 5 });
  assert.equal(inaccessible.status, 404);
});
