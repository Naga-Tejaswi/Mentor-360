import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import request from "supertest";
import app from "./app.js";
import AcademicSettings from "./models/AcademicSettings.js";
import AttendanceRecord from "./models/AttendanceRecord.js";
import AuditLog from "./models/AuditLog.js";
import Department from "./models/Department.js";
import { signAccessToken } from "./middleware/auth.js";
import MentorAssignment from "./models/MentorAssignment.js";
import MentoringSession from "./models/MentoringSession.js";
import Notification from "./models/Notification.js";
import StudentRequest from "./models/StudentRequest.js";
import Student from "./models/Student.js";
import SupportRiskAssessment from "./models/SupportRiskAssessment.js";
import User from "./models/User.js";
import {
  REQUEST_CATEGORIES,
  REQUEST_STATUS_TRANSITIONS,
  REQUEST_STATUSES,
  SESSION_STATUS_TRANSITIONS,
  SESSION_TYPES,
  isAllowedRequestTransition,
  isAllowedSessionTransition,
  safeSession,
  safeStudentRequest,
  validateRequestBody,
  validateSessionBody,
} from "./routes/support.js";

process.env.JWT_SECRET = "test-jwt-secret-that-is-long-enough-for-security";
process.env.CSRF_SECRET = "test-csrf-secret-that-is-long-enough-for-security";
process.env.NODE_ENV = "test";

const userId = "64b000000000000000000001";
const mentorId = "64b000000000000000000003";
const otherStudentId = "64b000000000000000000006";
const departmentId = "64b000000000000000000010";

function mockQuery(value) {
  const query = {
    select() { return query; },
    sort() { return query; },
    skip() { return query; },
    limit() { return query; },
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

describe("Phase 6 mentoring support backend", () => {
  const originalFindById = User.findById;
  const originalNotificationUpdate = Notification.findOneAndUpdate;
  const originalNotificationUpdateMany = Notification.updateMany;

  after(() => {
    User.findById = originalFindById;
    Notification.findOneAndUpdate = originalNotificationUpdate;
    Notification.updateMany = originalNotificationUpdateMany;
  });

  it("defines and enforces the request status transition graph", () => {
    assert.deepEqual(REQUEST_STATUSES, Object.keys(REQUEST_STATUS_TRANSITIONS));
    assert.deepEqual(REQUEST_STATUS_TRANSITIONS, {
      Open: ["In Progress", "Closed"],
      "In Progress": ["Awaiting Student Response", "Resolved", "Closed"],
      "Awaiting Student Response": ["In Progress", "Resolved", "Closed"],
      Resolved: ["Closed"],
      Closed: [],
    });
    for (const [from, toValues] of Object.entries(REQUEST_STATUS_TRANSITIONS)) {
      for (const to of REQUEST_STATUSES) {
        assert.equal(isAllowedRequestTransition(from, to), toValues.includes(to));
      }
    }
    assert.equal(isAllowedRequestTransition("Open", "Resolved"), false);
    assert.equal(isAllowedRequestTransition("Closed", "Open"), false);
  });

  it("defines and enforces the mentoring session transition graph", () => {
    assert.deepEqual(SESSION_STATUS_TRANSITIONS, {
      Scheduled: ["Completed", "Cancelled"],
      Completed: [],
      Cancelled: [],
    });
    assert.equal(isAllowedSessionTransition("Scheduled", "Completed"), true);
    assert.equal(isAllowedSessionTransition("Scheduled", "Cancelled"), true);
    assert.equal(isAllowedSessionTransition("Completed", "Scheduled"), false);
  });

  it("validates exact request categories and rejects unsupported request fields", () => {
    assert.deepEqual(REQUEST_CATEGORIES, [
      "Academic Difficulty",
      "Attendance Concern",
      "Assignment or Internal Assessment",
      "Personal or Well-being Support",
      "Mentor Appointment",
      "Administrative Support",
      "Other",
      "Attendance Issue",
      "Meeting Request",
      "Career Guidance",
      "Course-Related Concern",
      "General Support",
    ]);
    assert.equal(validateRequestBody({
      category: "Academic Difficulty",
      subject: "Course planning",
      description: "I would like to discuss next semester.",
    }), null);
    assert.match(validateRequestBody({
      category: "other",
      subject: "Help",
      description: "Please help.",
    }), /Category must be one of/);
    assert.match(validateRequestBody({
      category: "Career Guidance",
      subject: "Help",
      description: "Please help.",
      studentId: userId,
    }), /Unsupported field/);
    assert.equal(validateRequestBody({
      category: "Meeting Request",
      subject: "Academic guidance",
      description: "I would like to discuss course planning.",
      meetingPreferences: {
        sessionType: "Academic Guidance",
        preferredAt: new Date(Date.now() + 86400000).toISOString(),
        meetingMode: "Online",
      },
    }), null);
    assert.equal(validateRequestBody({
      category: "Mentor Appointment",
      subject: "Academic guidance",
      description: "I would like to discuss course planning.",
      meetingPreferences: {
        sessionType: "Academic Guidance",
        preferredAt: new Date(Date.now() + 86400000).toISOString(),
        meetingMode: "Online",
      },
    }), null);
    assert.match(validateRequestBody({
      category: "Meeting Request",
      subject: "Academic guidance",
      description: "I would like to discuss course planning.",
      meetingPreferences: {
        sessionType: "Academic Guidance",
        preferredAt: new Date(Date.now() - 86400000).toISOString(),
        meetingMode: "Online",
      },
    }), /future/i);
  });

  it("validates session types, dates, schedules, and rejects unknown fields", () => {
    assert.deepEqual(SESSION_TYPES, [
      "Academic Guidance",
      "Attendance Discussion",
      "Career Guidance",
      "General Mentoring",
      "Other",
    ]);
    const body = {
      studentId: userId,
      sessionDate: "2026-11-01T10:00:00.000Z",
      type: "Academic Guidance",
      sessionEnd: "2026-11-01T10:30:00.000Z",
      sessionMode: "Online",
      meetingLink: "https://meet.example.edu/room",
      actionPlan: "Review coursework",
      followUpDate: "2026-11-03T10:00:00.000Z",
      followUpCompleted: false,
    };
    assert.equal(validateSessionBody(body), null);
    assert.match(validateSessionBody({ ...body, type: "phone" }), /type must be one of/);
    assert.match(validateSessionBody({ ...body, privateNote: "unsupported" }), /Unsupported field/);
    assert.match(validateSessionBody({ ...body, followUpDate: "tomorrow" }), /ISO 8601/);
    assert.match(validateSessionBody({ ...body, meetingLink: "javascript:alert(1)" }), /HTTPS URL/);
  });

  it("never serializes private mentor notes in student or management serializers", () => {
    const rawSession = {
      _id: userId,
      student: { _id: "64b000000000000000000002", name: "Student" },
      mentor: { _id: "64b000000000000000000003", name: "Mentor" },
      department: "64b000000000000000000010",
      sessionDate: new Date("2026-11-01T10:00:00Z"),
      type: "Academic Guidance",
      status: "Scheduled",
      discussionSummary: "Public discussion summary",
      studentVisibleSummary: "Shared summary",
      privateMentorNotes: "not for student or dashboard",
    };
    const session = safeSession(rawSession);
    const mentorSession = safeSession(rawSession, { includePrivateMentorNotes: true });
    const rawRequest = {
      _id: userId,
      student: { _id: "64b000000000000000000002", name: "Student" },
      assignedMentor: { _id: "64b000000000000000000003", name: "Mentor" },
      requestId: "REQ-TEST",
      category: "Academic Difficulty",
      subject: "Course planning",
      description: "Discuss course choices",
      priority: "Medium",
      status: "Open",
      responseHistory: [],
      privateMentorNotes: "not for student or dashboard",
    };
    const studentRequest = safeStudentRequest(rawRequest);
    const mentorRequest = safeStudentRequest(rawRequest, { includePrivateMentorNotes: true });
    assert.equal("privateMentorNotes" in session, false);
    assert.equal("privateMentorNotes" in studentRequest, false);
    assert.equal(JSON.stringify(session).includes("not for student or dashboard"), false);
    assert.equal("discussionSummary" in session, false);
    assert.equal("studentConcerns" in session, false);
    assert.equal(safeSession(rawSession, { includeStaffDetails: true }).discussionSummary, "Public discussion summary");
    assert.equal(JSON.stringify(studentRequest).includes("not for student or dashboard"), false);
    assert.equal(mentorSession.privateMentorNotes, "not for student or dashboard");
    assert.equal(mentorRequest.privateMentorNotes, "not for student or dashboard");
  });

  it("stores constrained status/category values and keeps private notes unselected by default", () => {
    assert.deepEqual(StudentRequest.schema.path("category").enumValues, REQUEST_CATEGORIES);
    assert.deepEqual(StudentRequest.schema.path("status").enumValues, REQUEST_STATUSES);
    assert.deepEqual(MentoringSession.schema.path("type").enumValues, SESSION_TYPES);
    assert.deepEqual(MentoringSession.schema.path("status").enumValues, ["Scheduled", "Completed", "Cancelled"]);
    assert.ok(StudentRequest.schema.path("requestId"));
    assert.ok(StudentRequest.schema.path("assignedMentor"));
    assert.ok(StudentRequest.schema.path("responseHistory"));
    for (const field of [
      "sessionDate", "sessionEnd", "sessionMode", "location", "meetingLink", "studentFeedback",
      "studentConcerns", "discussionSummary", "actionPlan",
      "followUpDate", "followUpCompleted", "studentVisibleSummary",
    ]) assert.ok(MentoringSession.schema.path(field));
    assert.equal(MentoringSession.schema.path("privateMentorNotes").options.select, false);
    assert.equal(StudentRequest.schema.path("privateMentorNotes").options.select, false);
    assert.ok(Notification.schema.indexes().some(([keys]) => keys.recipient === 1 && keys.createdAt === -1));
  });

  it("requires authentication on the new read and write endpoints", async () => {
    const responses = await Promise.all([
      request(app).get("/api/mentoring-sessions"),
      request(app).get("/api/mentoring-sessions/students"),
      request(app).post("/api/mentoring-sessions").send({}),
      request(app).patch(`/api/mentoring-sessions/${userId}`).send({}),
      request(app).get("/api/student-requests"),
      request(app).post("/api/student-requests").send({}),
      request(app).get(`/api/student-requests/${userId}`),
      request(app).patch(`/api/student-requests/${userId}`).send({}),
      request(app).get("/api/support/dashboard"),
      request(app).get("/api/mentor/dashboard"),
      request(app).get("/api/notifications"),
      request(app).patch(`/api/notifications/${userId}/read`).send({}),
    ]);
    assert.ok(responses.every((response) => response.status === 401));
  });

  it("returns mentor dashboard counts from current assigned database records", async () => {
    const originals = {
      userFindById: User.findById,
      assignmentFind: MentorAssignment.find,
      studentFind: Student.find,
      attendanceAggregate: AttendanceRecord.aggregate,
      riskCount: SupportRiskAssessment.countDocuments,
      settingsFindOne: AcademicSettings.findOne,
      requestCount: StudentRequest.countDocuments,
      sessionCount: MentoringSession.countDocuments,
    };
    const profileId = "64b000000000000000000040";
    const secondProfileId = "64b000000000000000000041";
    const secondUserId = "64b000000000000000000042";
    const mentor = {
      _id: mentorId,
      role: "Faculty/Mentor",
      department: departmentId,
      status: "active",
      tokenVersion: 0,
    };
    const studentProfiles = [
      { _id: profileId, user: { _id: userId, status: "active" }, status: "active" },
      { _id: secondProfileId, user: { _id: secondUserId, status: "inactive" }, status: "inactive" },
    ];
    try {
      User.findById = (id) => mockQuery(id === mentorId ? mentor : null);
      MentorAssignment.find = (filter) => {
        assert.deepEqual(filter, { mentor: mentorId, department: departmentId, active: true });
        return mockQuery([
          { student: userId, studentProfile: profileId },
          { student: secondUserId, studentProfile: secondProfileId },
        ]);
      };
      Student.find = (filter) => {
        assert.equal(filter.department, departmentId);
        assert.deepEqual(filter.$or, [
          { _id: { $in: [profileId, secondProfileId] } },
          { user: { $in: [userId, secondUserId] } },
        ]);
        return mockQuery(studentProfiles);
      };
      AttendanceRecord.aggregate = async () => [
        { _id: profileId, totalClasses: 10, attendedClasses: 7 },
      ];
      SupportRiskAssessment.countDocuments = async (filter) => {
        assert.deepEqual(filter.student.$in, [profileId, secondProfileId]);
        assert.deepEqual(filter.category.$in, ["High Support Need", "Very High Support Need"]);
        return 1;
      };
      AcademicSettings.findOne = () => ({
        sort: () => ({
          select: () => ({
            lean: async () => ({ minimumAttendancePercentage: 75 }),
          }),
        }),
      });
      StudentRequest.countDocuments = async (filter) => {
        assert.deepEqual(filter.student.$in, [userId, secondUserId]);
        return 3;
      };
      MentoringSession.countDocuments = async (filter) => {
        assert.deepEqual(filter.student.$in, [userId, secondUserId]);
        return filter.status === "Scheduled" ? 2 : 4;
      };
      const csrf = await csrfFor(mentor);
      const response = await request(app)
        .get("/api/mentor/dashboard")
        .set("Cookie", csrf.cookie);
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.counts, {
        totalAssignedStudents: 2,
        activeStudents: 1,
        supportNeedStudents: 1,
        lowAttendanceStudents: 1,
        minimumAttendancePercentage: 75,
        pendingSupportRequests: 3,
        upcomingSessions: 2,
        completedSessions: 4,
      });
    } finally {
      User.findById = originals.userFindById;
      MentorAssignment.find = originals.assignmentFind;
      Student.find = originals.studentFind;
      AttendanceRecord.aggregate = originals.attendanceAggregate;
      SupportRiskAssessment.countDocuments = originals.riskCount;
      AcademicSettings.findOne = originals.settingsFindOne;
      StudentRequest.countDocuments = originals.requestCount;
      MentoringSession.countDocuments = originals.sessionCount;
    }
  });

  it("returns only safe choices for a mentor's current assigned students", async () => {
    const originalUserFind = User.find;
    const originalAssignmentFind = MentorAssignment.find;
    const studentId = "64b000000000000000000002";
    const mentor = {
      _id: userId,
      role: "Faculty/Mentor",
      department: "64b000000000000000000010",
      status: "active",
      tokenVersion: 0,
    };
    const queryResult = (value) => {
      const result = Promise.resolve(value);
      result.select = () => result;
      result.sort = () => result;
      return result;
    };
    try {
      User.findById = (id) => queryResult(id === userId ? mentor : null);
      MentorAssignment.find = (filter) => {
        assert.deepEqual(filter, {
          mentor: userId,
          department: mentor.department,
          active: true,
        });
        return queryResult([{ student: studentId }]);
      };
      User.find = (filter) => {
        assert.deepEqual(filter, {
          _id: { $in: [studentId] },
          role: "Student",
          status: "active",
          department: mentor.department,
        });
        return queryResult([{ _id: studentId, name: "Assigned Student" }]);
      };
      const response = await request(app)
        .get("/api/mentoring-sessions/students")
        .set("Cookie", `mentor_session=${signAccessToken(mentor)}`);
      assert.equal(response.status, 200);
      assert.deepEqual(response.body, {
        students: [{ id: studentId, name: "Assigned Student" }],
      });
    } finally {
      User.find = originalUserFind;
      MentorAssignment.find = originalAssignmentFind;
      User.findById = originalFindById;
    }
  });

  it("creates a student request using the authenticated student and their assigned mentor", async () => {
    const originals = {
      userFindById: User.findById,
      userFindOne: User.findOne,
      assignmentFindOne: MentorAssignment.findOne,
      requestCreate: StudentRequest.create,
      notificationCreate: Notification.create,
      notificationUpdate: Notification.updateOne,
      departmentFindById: Department.findById,
      auditCreate: AuditLog.create,
    };
    const student = {
      _id: userId,
      name: "Signed-in Student",
      role: "Student",
      department: departmentId,
      status: "active",
      tokenVersion: 0,
    };
    const mentor = { _id: mentorId, name: "Assigned Mentor", department: departmentId };
    const requestId = "64b000000000000000000030";
    let created;
    try {
      User.findById = (id) => mockQuery(id === userId ? student : null);
      MentorAssignment.findOne = (filter) => {
        assert.deepEqual(filter, { student: userId, department: departmentId, active: true });
        return mockQuery({ mentor: mentorId });
      };
      User.findOne = (filter) => {
        assert.deepEqual(filter, {
          _id: mentorId,
          role: "Faculty/Mentor",
          department: departmentId,
          status: "active",
        });
        return mockQuery(mentor);
      };
      StudentRequest.create = async (body) => {
        created = body;
        return {
          ...body,
          _id: requestId,
          toObject() { return { ...this }; },
        };
      };
      Notification.create = async () => ({});
      Notification.updateOne = async () => ({ upsertedCount: 0 });
      Department.findById = () => mockQuery({ hod: null });
      AuditLog.create = async () => ({});
      const csrf = await csrfFor(student);
      const response = await request(app)
        .post("/api/student-requests")
        .set("Cookie", csrf.cookie)
        .set("X-CSRF-Token", csrf.token)
        .send({
          category: "Meeting Request",
          subject: "Course planning session",
          description: "Please help me plan my courses.",
          priority: "High",
          meetingPreferences: {
            sessionType: "Academic Guidance",
            preferredAt: new Date(Date.now() + 86400000).toISOString(),
            meetingMode: "Online",
          },
        });
      assert.equal(response.status, 201);
      assert.equal(created.student, userId);
      assert.equal(created.assignedMentor, mentorId);
      assert.equal(created.department, departmentId);
      assert.equal(created.status, "Open");
      assert.deepEqual(created.statusHistory, [{ status: "Open", changedBy: userId }]);
      assert.equal(created.meetingPreferences.sessionType, "Academic Guidance");
      assert.equal(created.meetingPreferences.meetingMode, "Online");
      assert.equal(response.body.request.student.id, userId);
      assert.equal(response.body.request.assignedMentor.id, mentorId);
      assert.equal(response.body.request.priority, "High");
      assert.equal(response.body.request.meetingPreferences.meetingMode, "Online");
    } finally {
      User.findById = originals.userFindById;
      User.findOne = originals.userFindOne;
      MentorAssignment.findOne = originals.assignmentFindOne;
      StudentRequest.create = originals.requestCreate;
      Notification.create = originals.notificationCreate;
      Notification.updateOne = originals.notificationUpdate;
      Department.findById = originals.departmentFindById;
      AuditLog.create = originals.auditCreate;
    }
  });

  it("filters and paginates only the authenticated student's requests", async () => {
    const originals = {
      userFindById: User.findById,
      requestFind: StudentRequest.find,
      requestCount: StudentRequest.countDocuments,
    };
    const student = {
      _id: userId,
      role: "Student",
      department: departmentId,
      status: "active",
      tokenVersion: 0,
    };
    const requestId = "64b000000000000000000033";
    let requestFilter;
    let queryOptions = {};
    try {
      User.findById = () => mockQuery(student);
      StudentRequest.find = (filter) => {
        requestFilter = filter;
        const query = {
          sort(value) { queryOptions.sort = value; return query; },
          skip(value) { queryOptions.skip = value; return query; },
          limit(value) { queryOptions.limit = value; return query; },
          populate() { return query; },
          lean() {
            return Promise.resolve([{
              _id: requestId,
              requestId: "REQ-FILTER",
              student: { _id: userId, name: "Signed-in Student" },
              assignedMentor: { _id: mentorId, name: "Assigned Mentor" },
              category: "Academic Difficulty",
              subject: "Calculus help",
              description: "Help with the next exam.",
              priority: "High",
              status: "In Progress",
              responseHistory: [],
              statusHistory: [],
            }]);
          },
        };
        return query;
      };
      StudentRequest.countDocuments = async () => 1;
      const response = await request(app)
        .get("/api/student-requests?search=Calc&category=Academic%20Difficulty&priority=High&status=In%20Progress&sort=oldest&page=2&pageSize=5")
        .set("Cookie", `mentor_session=${signAccessToken(student)}`);

      assert.equal(response.status, 200);
      assert.equal(requestFilter.student, userId);
      assert.equal(requestFilter.category, "Academic Difficulty");
      assert.equal(requestFilter.priority, "High");
      assert.equal(requestFilter.status, "In Progress");
      assert.equal(requestFilter.$or[0].subject.$regex, "Calc");
      assert.deepEqual(queryOptions.sort, { createdAt: 1, _id: 1 });
      assert.equal(queryOptions.skip, 5);
      assert.equal(queryOptions.limit, 5);
      assert.deepEqual(response.body.pagination, { page: 2, pageSize: 5, total: 1, pages: 1 });
      assert.equal(response.body.requests[0].student.id, userId);
    } finally {
      User.findById = originals.userFindById;
      StudentRequest.find = originals.requestFind;
      StudentRequest.countDocuments = originals.requestCount;
    }
  });

  it("allows an owner to reply to an awaiting request and denies replies to another student's request", async () => {
    const originals = {
      userFindById: User.findById,
      requestFindOne: StudentRequest.findOne,
      departmentFindById: Department.findById,
      notificationUpdate: Notification.updateOne,
      auditCreate: AuditLog.create,
    };
    const student = {
      _id: userId,
      role: "Student",
      department: departmentId,
      status: "active",
      tokenVersion: 0,
    };
    const requestId = "64b000000000000000000034";
    let currentRequest;
    let saved = 0;
    try {
      User.findById = () => mockQuery(student);
      StudentRequest.findOne = (filter) => {
        if (filter._id !== requestId || filter.student !== userId) return mockQuery(null);
        const query = mockQuery(currentRequest);
        query.populate = (path) => {
          if (path === "responseHistory.respondedBy") {
            currentRequest.responseHistory = currentRequest.responseHistory.map((entry) => ({
              ...entry,
              respondedBy: {
                _id: entry.respondedBy,
                name: "Signed-in Student",
                role: "Student",
              },
            }));
          }
          return query;
        };
        return query;
      };
      Department.findById = () => mockQuery({ hod: null });
      Notification.updateOne = async () => ({ upsertedCount: 0 });
      AuditLog.create = async () => ({});
      currentRequest = {
        _id: requestId,
        requestId: "REQ-REPLY",
        student: { _id: userId, name: "Signed-in Student", department: departmentId },
        assignedMentor: { _id: mentorId, name: "Assigned Mentor" },
        department: departmentId,
        category: "Academic Difficulty",
        subject: "Course support",
        description: "I have added my requested details.",
        priority: "Medium",
        status: "Awaiting Student Response",
        responseHistory: [],
        statusHistory: [{ status: "Awaiting Student Response", changedBy: mentorId, note: "Private internal note." }],
        async save() { saved += 1; },
      };
      const csrf = await csrfFor(student);
      const reply = await request(app)
        .post(`/api/student-requests/${requestId}/replies`)
        .set("Cookie", csrf.cookie)
        .set("X-CSRF-Token", csrf.token)
        .send({ message: "I have attached the missing course information." });

      assert.equal(reply.status, 201);
      assert.equal(currentRequest.status, "In Progress");
      assert.equal(
        typeof currentRequest.responseHistory[0].respondedBy === "object"
          ? currentRequest.responseHistory[0].respondedBy._id
          : currentRequest.responseHistory[0].respondedBy,
        userId,
      );
      assert.equal(reply.body.request.responseHistory[0].response, "I have attached the missing course information.");
      assert.equal(reply.body.request.status, "In Progress");
      assert.equal(JSON.stringify(reply.body).includes("Private internal note."), false);
      assert.equal(saved, 1);

      const anotherStudentsRequest = await request(app)
        .post("/api/student-requests/64b000000000000000000035/replies")
        .set("Cookie", csrf.cookie)
        .set("X-CSRF-Token", csrf.token)
        .send({ message: "Unauthorized message." });
      assert.equal(anotherStudentsRequest.status, 404);
      assert.equal(saved, 1);
    } finally {
      User.findById = originals.userFindById;
      StudentRequest.findOne = originals.requestFindOne;
      Department.findById = originals.departmentFindById;
      Notification.updateOne = originals.notificationUpdate;
      AuditLog.create = originals.auditCreate;
    }
  });

  it("allows a student to cancel only their own still-open request", async () => {
    const originals = {
      userFindById: User.findById,
      requestFindOne: StudentRequest.findOne,
      notificationCreate: Notification.create,
      auditCreate: AuditLog.create,
    };
    const student = {
      _id: userId,
      role: "Student",
      department: departmentId,
      status: "active",
      tokenVersion: 0,
    };
    const requestId = "64b000000000000000000032";
    let currentRequest;
    try {
      User.findById = () => mockQuery(student);
      StudentRequest.findOne = (filter) => {
        assert.deepEqual(filter, { _id: requestId, student: userId });
        return mockQuery(currentRequest);
      };
      Notification.create = async () => ({});
      AuditLog.create = async () => ({});
      currentRequest = {
        _id: requestId,
        requestId: "REQ-CANCEL",
        student: userId,
        assignedMentor: mentorId,
        department: departmentId,
        category: "Meeting Request",
        subject: "Guidance session",
        description: "Course planning support.",
        status: "Open",
        statusHistory: [],
        responseHistory: [],
        async save() {},
      };
      const csrf = await csrfFor(student);
      const cancelled = await request(app)
        .post(`/api/student-requests/${requestId}/cancel`)
        .set("Cookie", csrf.cookie)
        .set("X-CSRF-Token", csrf.token)
        .send({});
      assert.equal(cancelled.status, 200);
      assert.equal(currentRequest.status, "Closed");
      assert.equal(currentRequest.statusHistory[0].note, "Cancelled by student.");

      StudentRequest.findOne = () => mockQuery(null);
      const notOwned = await request(app)
        .post(`/api/student-requests/${requestId}/cancel`)
        .set("Cookie", csrf.cookie)
        .set("X-CSRF-Token", csrf.token)
        .send({});
      assert.equal(notOwned.status, 404);
    } finally {
      User.findById = originals.userFindById;
      StudentRequest.findOne = originals.requestFindOne;
      Notification.create = originals.notificationCreate;
      AuditLog.create = originals.auditCreate;
    }
  });

  it("lets only the assigned mentor respond, appends history, and rejects invalid transitions", async () => {
    const originals = {
      userFindById: User.findById,
      userFindOne: User.findOne,
      assignmentExists: MentorAssignment.exists,
      requestFindOne: StudentRequest.findOne,
      requestFindById: StudentRequest.findById,
      notificationCreate: Notification.create,
      auditCreate: AuditLog.create,
    };
    const mentor = {
      _id: mentorId,
      role: "Faculty/Mentor",
      department: departmentId,
      status: "active",
      tokenVersion: 0,
    };
    const student = { _id: userId, name: "Assigned Student", department: departmentId };
    const requestId = "64b000000000000000000031";
    let current;
    let saved = 0;
    let queryFilter;
    try {
      User.findById = (id) => mockQuery(id === mentorId ? mentor : null);
      User.findOne = (filter) => mockQuery(
        filter._id === userId && filter.role === "Student" ? student : null,
      );
      MentorAssignment.exists = async (filter) => {
        assert.deepEqual(filter, {
          mentor: mentorId,
          student: userId,
          department: departmentId,
          active: true,
        });
        return { _id: "active-assignment" };
      };
      StudentRequest.findOne = (filter) => {
        queryFilter = filter;
        return mockQuery(current);
      };
      StudentRequest.findById = () => mockQuery({
        ...current,
        _id: requestId,
        student: { _id: userId, name: student.name },
        assignedMentor: { _id: mentorId, name: "Assigned Mentor" },
      });
      Notification.create = async () => ({});
      AuditLog.create = async () => ({});
      current = {
        _id: requestId,
        student: userId,
        assignedMentor: mentorId,
        department: departmentId,
        category: "Academic Difficulty",
        subject: "Course planning",
        description: "Need course advice.",
        priority: "Medium",
        status: "Open",
        responseHistory: [],
        statusHistory: [{ status: "Open", changedBy: userId, note: "", changedAt: new Date() }],
        async save() { saved += 1; },
      };
      const csrf = await csrfFor(mentor);
      const updated = await request(app)
        .patch(`/api/student-requests/${requestId}`)
        .set("Cookie", csrf.cookie)
        .set("X-CSRF-Token", csrf.token)
        .send({ response: "Let's review your course plan.", status: "In Progress", note: "Meeting arranged." });
      assert.equal(updated.status, 200);
      assert.deepEqual(queryFilter, { _id: requestId, assignedMentor: mentorId, department: departmentId });
      assert.equal(current.responseHistory.length, 1);
      assert.equal(current.responseHistory[0].response, "Let's review your course plan.");
      assert.equal(current.responseHistory[0].respondedBy, mentorId);
      assert.equal(current.statusHistory.length, 2);
      assert.equal(current.statusHistory[1].status, "In Progress");
      assert.equal(current.statusHistory[1].changedBy, mentorId);
      assert.equal(current.statusHistory[1].note, "Meeting arranged.");
      assert.equal(updated.body.request.responseHistory.length, 1);

      current.status = "Closed";
      const rejected = await request(app)
        .patch(`/api/student-requests/${requestId}`)
        .set("Cookie", csrf.cookie)
        .set("X-CSRF-Token", csrf.token)
        .send({ status: "In Progress" });
      assert.equal(rejected.status, 400);
      assert.match(rejected.body.message, /Cannot transition request/);
      assert.equal(saved, 1);
    } finally {
      User.findById = originals.userFindById;
      User.findOne = originals.userFindOne;
      MentorAssignment.exists = originals.assignmentExists;
      StudentRequest.findOne = originals.requestFindOne;
      StudentRequest.findById = originals.requestFindById;
      Notification.create = originals.notificationCreate;
      AuditLog.create = originals.auditCreate;
    }
  });

  it("denies cross-student session access and omits private notes from a student's session list", async () => {
    const originals = {
      userFindById: User.findById,
      sessionFind: MentoringSession.find,
      requestFindOne: StudentRequest.findOne,
    };
    const student = {
      _id: userId,
      role: "Student",
      department: departmentId,
      status: "active",
      tokenVersion: 0,
    };
    const sessionId = "64b000000000000000000032";
    let sessionFilter;
    let requestFilter;
    try {
      User.findById = (id) => mockQuery(id === userId ? student : null);
      MentoringSession.find = (filter) => {
        sessionFilter = filter;
        return {
          sort() { return this; },
          limit() { return this; },
          populate() { return this; },
          lean: async () => [{
            _id: sessionId,
            student: { _id: userId, name: "Signed-in Student", department: departmentId },
            mentor: { _id: mentorId, name: "Assigned Mentor" },
            department: departmentId,
            sessionDate: new Date("2026-11-01T10:00:00.000Z"),
            type: "Academic Guidance",
            status: "Scheduled",
            privateMentorNotes: "confidential",
            studentVisibleSummary: "Public summary",
          }],
        };
      };
      StudentRequest.findOne = (filter) => {
        requestFilter = filter;
        return mockQuery(null);
      };
      const csrf = await csrfFor(student);
      const crossStudent = await request(app)
        .get(`/api/mentoring-sessions?studentId=${otherStudentId}`)
        .set("Cookie", csrf.cookie);
      assert.equal(crossStudent.status, 403);

      const sessionList = await request(app)
        .get("/api/mentoring-sessions")
        .set("Cookie", csrf.cookie);
      assert.equal(sessionList.status, 200);
      assert.deepEqual(sessionFilter, { student: userId });
      assert.equal(sessionList.body.sessions[0].student.id, userId);
      assert.equal("privateMentorNotes" in sessionList.body.sessions[0], false);
      assert.equal(JSON.stringify(sessionList.body).includes("confidential"), false);

      const anotherStudentsRequest = await request(app)
        .get(`/api/student-requests/${sessionId}`)
        .set("Cookie", csrf.cookie);
      assert.equal(anotherStudentsRequest.status, 404);
      assert.deepEqual(requestFilter, { student: userId, _id: sessionId });
    } finally {
      User.findById = originals.userFindById;
      MentoringSession.find = originals.sessionFind;
      StudentRequest.findOne = originals.requestFindOne;
    }
  });

  it("allows the assigned mentor to mark a session follow-up complete", async () => {
    const originals = {
      userFindById: User.findById,
      userFindOne: User.findOne,
      assignmentExists: MentorAssignment.exists,
      sessionFindOne: MentoringSession.findOne,
      sessionFindById: MentoringSession.findById,
      notificationCreate: Notification.create,
      auditCreate: AuditLog.create,
    };
    const mentor = {
      _id: mentorId,
      role: "Faculty/Mentor",
      department: departmentId,
      status: "active",
      tokenVersion: 0,
    };
    const student = { _id: userId, name: "Assigned Student", department: departmentId };
    const sessionId = "64b000000000000000000033";
    let sessionFilter;
    let saved = 0;
    let session;
    try {
      User.findById = (id) => mockQuery(id === mentorId ? mentor : null);
      User.findOne = () => mockQuery(student);
      MentorAssignment.exists = async () => ({ _id: "active-assignment" });
      MentoringSession.findOne = (filter) => {
        sessionFilter = filter;
        return mockQuery(session);
      };
      MentoringSession.findById = () => ({
        select() { return this; },
        populate() { return this; },
        lean: async () => ({
          ...session,
          _id: sessionId,
          student: { _id: userId, name: student.name },
          mentor: { _id: mentorId, name: "Assigned Mentor" },
        }),
      });
      Notification.create = async () => ({});
      AuditLog.create = async () => ({});
      session = {
        _id: sessionId,
        student: userId,
        mentor: mentorId,
        department: departmentId,
        sessionDate: new Date("2026-11-01T10:00:00.000Z"),
        type: "General Mentoring",
        followUpDate: new Date("2026-11-02T10:00:00.000Z"),
        followUpCompleted: false,
        status: "Scheduled",
        async save() { saved += 1; },
      };
      const csrf = await csrfFor(mentor);
      const response = await request(app)
        .patch(`/api/mentoring-sessions/${sessionId}`)
        .set("Cookie", csrf.cookie)
        .set("X-CSRF-Token", csrf.token)
        .send({ followUpCompleted: true });
      assert.equal(response.status, 200);
      assert.deepEqual(sessionFilter, { _id: sessionId, mentor: mentorId, department: departmentId });
      assert.equal(session.followUpCompleted, true);
      assert.equal(saved, 1);
      assert.equal(response.body.session.followUpCompleted, true);
    } finally {
      User.findById = originals.userFindById;
      User.findOne = originals.userFindOne;
      MentorAssignment.exists = originals.assignmentExists;
      MentoringSession.findOne = originals.sessionFindOne;
      MentoringSession.findById = originals.sessionFindById;
      Notification.create = originals.notificationCreate;
      AuditLog.create = originals.auditCreate;
    }
  });

  it("marks notifications read only when the authenticated user owns them", async () => {
    const notificationId = "64b000000000000000000020";
    const student = {
      _id: userId,
      role: "Student",
      department: "64b000000000000000000010",
      status: "active",
      tokenVersion: 0,
    };
    let updateFilter;
    User.findById = (id) => {
      const result = Promise.resolve(id === userId ? student : null);
      result.select = () => result;
      return result;
    };
    Notification.findOneAndUpdate = (filter) => {
      updateFilter = filter;
      return {
        lean: async () => ({
          _id: notificationId,
          recipient: userId,
          type: "request_updated",
          title: "Request updated",
          message: "Your request changed.",
          resourceType: "StudentRequest",
          resourceId: notificationId,
          readAt: new Date("2026-10-30T00:00:00.000Z"),
          createdAt: new Date("2026-10-29T00:00:00.000Z"),
        }),
      };
    };
    const csrf = await request(app).get("/api/auth/csrf");
    const csrfCookie = csrf.headers["set-cookie"][0].split(";")[0];
    const response = await request(app)
      .patch(`/api/notifications/${notificationId}/read`)
      .set("Cookie", `${csrfCookie}; mentor_session=${signAccessToken(student)}`)
      .set("X-CSRF-Token", csrf.body.csrfToken);
    assert.equal(response.status, 200);
    assert.deepEqual(updateFilter, { _id: notificationId, recipient: userId });
    assert.equal(response.body.notification.id, notificationId);
  });

  it("marks only the authenticated user's unread notifications as read", async () => {
    const student = {
      _id: userId,
      role: "Student",
      department: "64b000000000000000000010",
      status: "active",
      tokenVersion: 0,
    };
    let updateFilter;
    User.findById = (id) => {
      const result = Promise.resolve(id === userId ? student : null);
      result.select = () => result;
      return result;
    };
    Notification.updateMany = async (filter) => {
      updateFilter = filter;
      return { modifiedCount: 3 };
    };
    const csrf = await request(app).get("/api/auth/csrf");
    const csrfCookie = csrf.headers["set-cookie"][0].split(";")[0];
    const response = await request(app)
      .patch("/api/notifications/read-all")
      .set("Cookie", `${csrfCookie}; mentor_session=${signAccessToken(student)}`)
      .set("X-CSRF-Token", csrf.body.csrfToken);

    assert.equal(response.status, 200);
    assert.deepEqual(updateFilter, { recipient: userId, readAt: null });
    assert.equal(response.body.updatedCount, 3);
  });

  it("requires CSRF on each authenticated support write", async () => {
    const authenticatedStudent = {
      _id: userId,
      role: "Student",
      department: "64b000000000000000000010",
      status: "active",
      tokenVersion: 0,
    };
    User.findById = (id) => {
      const result = Promise.resolve(id === userId ? authenticatedStudent : null);
      result.select = () => result;
      return result;
    };
    const cookie = `mentor_session=${signAccessToken(authenticatedStudent)}`;
    const paths = [
      request(app).post("/api/mentoring-sessions").send({}),
      request(app).patch(`/api/mentoring-sessions/${userId}`).send({}),
      request(app).post("/api/student-requests").send({}),
      request(app).patch(`/api/student-requests/${userId}`).send({}),
      request(app).patch(`/api/notifications/${userId}/read`).send({}),
      request(app).patch("/api/notifications/read-all").send({}),
    ];
    const responses = await Promise.all(paths.map((operation) => operation.set("Cookie", cookie)));
    assert.ok(responses.every((response) => response.status === 403));
    assert.ok(responses.every((response) => /Security token/.test(response.body.message)));
  });
});
