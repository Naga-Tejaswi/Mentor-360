import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import request from "supertest";
import app from "./app.js";
import AuditLog from "./models/AuditLog.js";
import Feedback from "./models/Feedback.js";
import MentorAssignment from "./models/MentorAssignment.js";
import Notification from "./models/Notification.js";
import User from "./models/User.js";
import { signAccessToken } from "./middleware/auth.js";
import {
  averageRating,
  buildFeedbackAnalytics,
  isAnonymousFeedbackEnabled,
  serializeFeedback,
  validateFeedbackBody,
} from "./routes/feedback.js";

process.env.JWT_SECRET = "test-jwt-secret-that-is-long-enough-for-security";
process.env.CSRF_SECRET = "test-csrf-secret-that-is-long-enough-for-security";
process.env.NODE_ENV = "test";

const studentId = "64b000000000000000000001";
const mentorId = "64b000000000000000000003";
const departmentId = "64b000000000000000000010";
const principalId = "64b000000000000000000011";
const originals = {
  userFindById: User.findById,
  assignmentFindOne: MentorAssignment.findOne,
  feedbackCreate: Feedback.create,
  feedbackFind: Feedback.find,
  feedbackCountDocuments: Feedback.countDocuments,
  feedbackFindById: Feedback.findById,
  auditCreate: AuditLog.create,
  notificationUpdateOne: Notification.updateOne,
  notificationFindOne: Notification.findOne,
};

function mockQuery(value) {
  const query = {
    select() { return query; },
    populate() { return query; },
    sort() { return query; },
    skip() { return query; },
    limit() { return query; },
    lean() { return query; },
    then(resolve, reject) {
      return Promise.resolve(value).then(resolve, reject);
    },
  };
  return query;
}

function authUser(role, id, department = departmentId) {
  return {
    _id: id,
    role,
    department,
    status: "active",
    tokenVersion: 0,
  };
}

async function authenticated(user, csrf = true) {
  const cookies = [];
  let token;
  if (csrf) {
    const response = await request(app).get("/api/auth/csrf");
    cookies.push(response.headers["set-cookie"][0].split(";")[0]);
    token = response.body.csrfToken;
  }
  cookies.push(`mentor_session=${signAccessToken(user)}`);
  return {
    headers: {
      Cookie: cookies.join("; "),
      ...(token ? { "x-csrf-token": token } : {}),
    },
  };
}

function validBody() {
  return {
    category: "Academic Support",
    ratings: {
      communication: 4,
      mentorAvailability: 5,
      academicGuidance: 3,
      concernResolution: 4,
    },
    confidentialComment: "A private comment that must not appear in audit logs.",
    academicYear: "2026-2027",
    semester: "Fall",
    confirmed: true,
  };
}

afterEach(() => {
  User.findById = originals.userFindById;
  MentorAssignment.findOne = originals.assignmentFindOne;
  Feedback.create = originals.feedbackCreate;
  Feedback.find = originals.feedbackFind;
  Feedback.countDocuments = originals.feedbackCountDocuments;
  Feedback.findById = originals.feedbackFindById;
  AuditLog.create = originals.auditCreate;
  Notification.updateOne = originals.notificationUpdateOne;
  Notification.findOne = originals.notificationFindOne;
  delete process.env.FEEDBACK_ANONYMOUS;
  delete process.env.FEEDBACK_MIN_RESPONSES;
});

describe("Phase 7 feedback backend", () => {
  it("requires explicit confirmation and validates every rating from 1 through 5", () => {
    assert.equal(validateFeedbackBody(validBody()), null);
    assert.match(validateFeedbackBody({ ...validBody(), confirmed: false }), /confirmation/i);
    for (const value of [0, 6, 2.5, "4"]) {
      const error = validateFeedbackBody({
        ...validBody(),
        ratings: { ...validBody().ratings, communication: value },
      });
      assert.match(error, /integer from 1 to 5/);
    }
    assert.match(
      validateFeedbackBody({ ...validBody(), extra: "client identity" }),
      /Unsupported field/,
    );
  });

  it("returns no identity in ordinary serializers when anonymous feedback is enabled by default", () => {
    assert.equal(isAnonymousFeedbackEnabled(), true);
    const result = serializeFeedback({
      _id: "feedback-id",
      submitter: { _id: studentId, name: "Student Name" },
      mentor: { _id: mentorId, name: "Mentor Name" },
      category: "Academic Support",
      ratings: validBody().ratings,
      academicYear: "2026-2027",
      semester: "Fall",
      submittedAt: new Date("2026-10-30T00:00:00.000Z"),
      status: "Submitted",
    });
    assert.equal(Object.hasOwn(result, "submitter"), false);
    assert.equal(Object.hasOwn(result, "mentor"), false);
    assert.equal(Object.hasOwn(result, "confidentialComment"), false);
  });

  it("exposes only the authenticated feedback privacy and response-threshold policy", async () => {
    process.env.FEEDBACK_ANONYMOUS = "true";
    process.env.FEEDBACK_MIN_RESPONSES = "7";
    const user = authUser("Student", studentId);
    User.findById = (id) => mockQuery(id === studentId ? user : null);
    const auth = await authenticated(user, false);
    const response = await request(app).get("/api/feedback/policy").set(auth.headers);
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, {
      anonymousFeedbackEnabled: true,
      minimumResponses: 7,
    });
    assert.equal(JSON.stringify(response.body).includes(studentId), false);
  });

  it("returns only the authenticated student's safe feedback history", async () => {
    const user = authUser("Student", studentId);
    User.findById = (id) => mockQuery(id === studentId ? user : null);
    let capturedFilter;
    Feedback.find = (filter) => {
      capturedFilter = filter;
      return mockQuery([{
        _id: "64b000000000000000000040",
        submitter: { _id: studentId },
        category: "Academic Support",
        ratings: validBody().ratings,
        academicYear: "2026-2027",
        semester: "Fall",
        submittedAt: new Date("2026-10-30T00:00:00.000Z"),
        status: "Submitted",
        confidentialComment: "Must never appear in student history.",
      }]);
    };
    Feedback.countDocuments = async (filter) => {
      assert.deepEqual(filter, { submitter: studentId });
      return 1;
    };
    const auth = await authenticated(user, false);
    const response = await request(app).get("/api/feedback/mine").set(auth.headers);
    assert.equal(response.status, 200);
    assert.deepEqual(capturedFilter, { submitter: studentId });
    assert.equal(response.body.data.length, 1);
    assert.equal(response.body.data[0].category, "Academic Support");
    assert.equal(response.body.data[0].confidentialComment, undefined);
    assert.equal(JSON.stringify(response.body).includes("Must never appear"), false);
  });

  it("defines the unique student/mentor/term index", () => {
    const indexes = Feedback.schema.indexes();
    assert.equal(
      indexes.some(([keys, options]) =>
        options.unique === true &&
        keys.submitter === 1 &&
        keys.mentor === 1 &&
        keys.academicYear === 1 &&
        keys.semester === 1),
      true,
    );
  });

  it("reports aggregate trends and suppresses named groups below the threshold", () => {
    const items = Array.from({ length: 5 }, (_, index) => ({
      ratings: validBody().ratings,
      academicYear: "2026-2027",
      semester: "Fall",
      department: { _id: departmentId, name: "Engineering" },
      mentor: { _id: mentorId, name: "Mentor Name" },
      confidentialComment: `private-${index}`,
    }));
    items.push({
      ...items[0],
      department: { _id: "64b000000000000000000012", name: "Hidden Department" },
      mentor: { _id: "64b000000000000000000013", name: "Hidden Mentor" },
    });
    items.push({
      ratings: validBody().ratings,
      academicYear: "2025-2026",
      semester: "Spring",
    });
    const result = buildFeedbackAnalytics(items, 5);
    assert.equal(result.summary.responseCount, 7);
    assert.equal(result.summary.averageRating, 4);
    assert.deepEqual(result.departmentSummary, [{
      departmentName: "Engineering",
      responseCount: 5,
      averageRating: 4,
    }]);
    assert.deepEqual(result.mentorTrends, [{
      mentorName: "Mentor Name",
      responseCount: 5,
      averageRating: 4,
    }]);
    assert.deepEqual(result.insufficient, { periodCount: 1, departmentCount: 1, mentorCount: 1 });
    assert.equal(result.ratingTrends[0].responseCount, 6);
    assert.equal(result.ratingTrends.length, 1);
    assert.equal(result.summary.insufficientResponses, false);
    assert.equal(JSON.stringify(result).includes(studentId), false);
    assert.equal(JSON.stringify(result).includes(mentorId), false);
    assert.equal(JSON.stringify(result).includes("private-"), false);
    assert.equal(averageRating(items[0]), 4);
  });

  it("withholds overall averages below the configured response minimum", () => {
    const single = buildFeedbackAnalytics([{
      ratings: validBody().ratings,
      academicYear: "2026-2027",
      semester: "Fall",
      department: { _id: departmentId, name: "Engineering" },
      mentor: { _id: mentorId, name: "Mentor Name" },
    }], 5);
    assert.equal(single.summary.responseCount, 1);
    assert.equal(single.summary.averageRating, null);
    assert.equal(single.summary.insufficientResponses, true);
    assert.deepEqual(single.ratingTrends, []);
    assert.deepEqual(single.departmentSummary, []);
    assert.deepEqual(single.mentorTrends, []);
  });

  it("rejects duplicate student/mentor/term submissions with a clear conflict", async () => {
    const user = authUser("Student", studentId);
    User.findById = (id) => mockQuery(id === studentId ? user : null);
    MentorAssignment.findOne = () => mockQuery({ mentor: mentorId, department: departmentId });
    Feedback.create = async () => {
      const duplicate = new Error("duplicate key");
      duplicate.code = 11000;
      throw duplicate;
    };
    const auth = await authenticated(user);
    const response = await request(app).post("/api/feedback").set(auth.headers).send(validBody());
    assert.equal(response.status, 409);
    assert.match(response.body.message, /already been submitted/i);
  });

  it("derives student and mentor from authentication and active assignment", async () => {
    const user = authUser("Student", studentId);
    User.findById = (id) => mockQuery(id === studentId ? user : null);
    let assignmentFilter;
    MentorAssignment.findOne = (filter) => {
      assignmentFilter = filter;
      return mockQuery({ mentor: mentorId, department: departmentId });
    };
    Feedback.create = async (data) => ({
      _id: "64b000000000000000000030",
      ...data,
      submittedAt: new Date("2026-10-30T00:00:00.000Z"),
    });
    const auth = await authenticated(user);
    const response = await request(app)
      .post("/api/feedback")
      .set(auth.headers)
      .send(validBody());
    assert.equal(response.status, 201);
    assert.deepEqual(assignmentFilter, { student: studentId, active: true, status: "active" });
    assert.equal(response.body.feedback.confirmed, true);
    assert.equal(response.body.feedback.submitter, undefined);
    assert.equal(response.body.feedback.mentor, undefined);
  });

  it("requires CSRF protection when submitting feedback", async () => {
    const user = authUser("Student", studentId);
    User.findById = (id) => mockQuery(id === studentId ? user : null);
    const auth = await authenticated(user, false);
    const response = await request(app).post("/api/feedback").set(auth.headers).send(validBody());
    assert.equal(response.status, 403);
    assert.match(response.body.message, /security token/i);
  });

  it("does not grant Principal or mentor access to individual feedback lists or comments", async () => {
    User.findById = (id) => mockQuery(
      id === principalId
        ? authUser("Principal", principalId, null)
        : authUser("Faculty/Mentor", mentorId),
    );
    const principalAuth = await authenticated(authUser("Principal", principalId, null), false);
    const principalManage = await request(app)
      .get("/api/feedback/manage")
      .set(principalAuth.headers);
    const mentorAuth = await authenticated(authUser("Faculty/Mentor", mentorId), false);
    const mentorManage = await request(app)
      .get("/api/feedback/manage")
      .set(mentorAuth.headers);
    assert.equal(principalManage.status, 403);
    assert.equal(mentorManage.status, 403);
  });

  it("denies Principal access to individual serious feedback", async () => {
    const principal = authUser("Principal", principalId, null);
    User.findById = (id) => mockQuery(id === principalId ? principal : null);
    const auth = await authenticated(principal, false);
    const response = await request(app).get("/api/feedback/reviews").set(auth.headers);
    assert.equal(response.status, 403);
  });

  it("scopes HOD management queries to the authenticated department", async () => {
    const hodId = "64b000000000000000000014";
    const hod = authUser("HOD", hodId);
    User.findById = (id) => mockQuery(id === hodId ? hod : null);
    let capturedFilter;
    Feedback.find = (filter) => {
      capturedFilter = filter;
      return mockQuery([]);
    };
    Feedback.countDocuments = async () => 0;
    const auth = await authenticated(hod, false);
    const response = await request(app).get("/api/feedback/manage").set(auth.headers);
    assert.equal(response.status, 200);
    assert.equal(capturedFilter.department.toString(), departmentId);
    assert.deepEqual(response.body.data, []);
  });

  it("keeps anonymous ordinary feedback responses free of submitter and confidential data", async () => {
    process.env.FEEDBACK_ANONYMOUS = "true";
    const adminId = "64b000000000000000000015";
    const admin = authUser("Admin", adminId, null);
    User.findById = (id) => mockQuery(id === adminId ? admin : null);
    Feedback.find = () => mockQuery([{
      _id: "64b000000000000000000040",
      submitter: { _id: studentId, name: "Must Stay Hidden" },
      mentor: { _id: mentorId, name: "Mentor Name" },
      category: "Academic Support",
      ratings: validBody().ratings,
      academicYear: "2026-2027",
      semester: "Fall",
      submittedAt: new Date("2026-10-30T00:00:00.000Z"),
      status: "Submitted",
      confidentialComment: "Must stay private",
    }]);
    Feedback.countDocuments = async () => 1;
    const auth = await authenticated(admin, false);
    const response = await request(app).get("/api/feedback/manage").set(auth.headers);
    assert.equal(response.status, 200);
    assert.equal(response.body.data[0].submitter, undefined);
    assert.equal(response.body.data[0].mentor, undefined);
    assert.equal(response.body.data[0].confidentialComment, undefined);
    assert.equal(JSON.stringify(response.body).includes("Must Stay Hidden"), false);
    assert.equal(JSON.stringify(response.body).includes("Must stay private"), false);
  });

  it("allows HOD review actions, returns action history, and never audits confidential comments", async () => {
    const hodId = "64b000000000000000000016";
    const feedback = {
      _id: "64b000000000000000000041",
      submitter: { _id: studentId, name: "Student Name" },
      mentor: { _id: mentorId, name: "Mentor Name" },
      department: departmentId,
      category: "Serious Concern",
      ratings: validBody().ratings,
      academicYear: "2026-2027",
      semester: "Fall",
      submittedAt: new Date("2026-10-30T00:00:00.000Z"),
      status: "Open",
      confidentialComment: "Sensitive report details",
      reviewHistory: [],
      save: async () => {},
    };
    const hod = authUser("HOD", hodId);
    User.findById = (id) => mockQuery(id === hodId ? hod : null);
    Feedback.findById = () => mockQuery(feedback);
    const auditEntries = [];
    AuditLog.create = async (entry) => auditEntries.push(entry);
    Notification.updateOne = async () => ({ upsertedCount: 1 });
    Notification.findOne = () => mockQuery(null);
    const auth = await authenticated(hod);
    const response = await request(app)
      .patch(`/api/feedback/${feedback._id}/review`)
      .set(auth.headers)
      .send({ action: "In Review" });
    assert.equal(response.status, 200);
    assert.equal(response.body.feedback.confidentialComment, "Sensitive report details");
    assert.deepEqual(response.body.feedback.reviewHistory.map((entry) => entry.action), ["In Review"]);
    assert.equal(auditEntries.length, 1);
    assert.equal(auditEntries[0].action, "feedback.review_updated");
    assert.equal(JSON.stringify(auditEntries).includes("Sensitive report details"), false);
  });

  it("includes resolved serious concerns in the review history list", async () => {
    const hodId = "64b000000000000000000017";
    const hod = authUser("HOD", hodId);
    User.findById = (id) => mockQuery(id === hodId ? hod : null);
    let capturedFilter;
    Feedback.find = (filter) => {
      capturedFilter = filter;
      return mockQuery([]);
    };
    Feedback.countDocuments = async () => 0;
    const auth = await authenticated(hod, false);
    const response = await request(app).get("/api/feedback/reviews").set(auth.headers);
    assert.equal(response.status, 200);
    assert.equal(capturedFilter.category, "Serious Concern");
    assert.equal(Object.hasOwn(capturedFilter, "status"), false);
  });

  it("does not allow Principal to review individual concerns", async () => {
    const principal = authUser("Principal", principalId, null);
    const feedbackId = "64b000000000000000000020";
    const feedback = {
      _id: feedbackId,
      category: "Serious Concern",
      status: "Open",
      department: departmentId,
      confidentialComment: "must never enter the audit log",
      reviewHistory: [],
      save: async () => {},
    };
    User.findById = (id) => mockQuery(id === principalId ? principal : null);
    Feedback.findById = () => mockQuery(feedback);
    const auditEntries = [];
    AuditLog.create = async (entry) => auditEntries.push(entry);
    const auth = await authenticated(principal);
    const response = await request(app)
      .patch(`/api/feedback/${feedbackId}/review`)
      .set(auth.headers)
      .send({ action: "In Review" });
    assert.equal(response.status, 403);
    assert.equal(feedback.reviewHistory.length, 0);
    assert.equal(auditEntries.length, 0);
    assert.equal(JSON.stringify(auditEntries).includes("must never enter"), false);
  });

  it("does not allow an HOD to review feedback from another department", async () => {
    const hodId = "64b000000000000000000014";
    const hod = authUser("HOD", hodId, departmentId);
    const feedback = {
      _id: "64b000000000000000000021",
      category: "Serious Concern",
      status: "Open",
      department: "64b000000000000000000022",
      reviewHistory: [],
    };
    User.findById = (id) => mockQuery(id === hodId ? hod : null);
    Feedback.findById = () => mockQuery(feedback);
    const auth = await authenticated(hod);
    const response = await request(app)
      .patch(`/api/feedback/${feedback._id}/review`)
      .set(auth.headers)
      .send({ action: "In Review" });
    assert.equal(response.status, 403);
  });
});
