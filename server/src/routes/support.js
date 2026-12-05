import { randomUUID } from "node:crypto";
import { Router } from "express";
import mongoose from "mongoose";
import AuditLog from "../models/AuditLog.js";
import AcademicSettings from "../models/AcademicSettings.js";
import AttendanceRecord from "../models/AttendanceRecord.js";
import Department from "../models/Department.js";
import MentorAssignment from "../models/MentorAssignment.js";
import MentoringSession from "../models/MentoringSession.js";
import Notification from "../models/Notification.js";
import Student from "../models/Student.js";
import StudentRequest, {
  MEETING_MODES,
  MEETING_SESSION_TYPES,
  STUDENT_REQUEST_CATEGORIES,
  STUDENT_REQUEST_PRIORITIES,
  STUDENT_REQUEST_STATUSES,
  STUDENT_SUBMISSION_PRIORITIES,
} from "../models/StudentRequest.js";
import SupportRiskAssessment from "../models/SupportRiskAssessment.js";
import User from "../models/User.js";
import { createNotification } from "../services/notifications.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCsrf } from "../middleware/csrf.js";

export const REQUEST_CATEGORIES = STUDENT_REQUEST_CATEGORIES;
export const REQUEST_STATUSES = STUDENT_REQUEST_STATUSES;
export const REQUEST_STATUS_TRANSITIONS = Object.freeze({
  Open: Object.freeze(["In Progress", "Closed"]),
  "In Progress": Object.freeze(["Awaiting Student Response", "Resolved", "Closed"]),
  "Awaiting Student Response": Object.freeze(["In Progress", "Resolved", "Closed"]),
  Resolved: Object.freeze(["Closed"]),
  Closed: Object.freeze([]),
});
export const SESSION_TYPES = Object.freeze([
  "Academic Guidance",
  "Attendance Discussion",
  "Career Guidance",
  "General Mentoring",
  "Other",
]);
export const SESSION_STATUSES = Object.freeze(["Scheduled", "Completed", "Cancelled"]);
export const SESSION_STATUS_TRANSITIONS = Object.freeze({
  Scheduled: Object.freeze(["Completed", "Cancelled"]),
  Completed: Object.freeze([]),
  Cancelled: Object.freeze([]),
});

const router = Router();
const safeId = (value) => value?._id?.toString?.() ?? value?.toString?.() ?? null;
const isValidId = (value) => mongoose.isValidObjectId(value);
const requestFields = ["category", "subject", "description", "priority", "meetingPreferences"];
const sessionFields = [
  "studentId",
  "sessionDate",
  "sessionEnd",
  "type",
  "sessionMode",
  "location",
  "meetingLink",
  "studentConcerns",
  "discussionSummary",
  "actionPlan",
  "followUpDate",
  "followUpCompleted",
  "status",
  "studentVisibleSummary",
  "privateMentorNotes",
];
const requestPatchFields = [
  "status",
  "response",
  "privateMentorNotes",
  "note",
  "priority",
  "resolutionSummary",
];
const dateTimePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

function fail(response, status, message) {
  response.status(status).json({ status: "error", message });
}

function idEquals(left, right) {
  return left != null && right != null && safeId(left) === safeId(right);
}

function validDateTime(value) {
  return typeof value === "string" && dateTimePattern.test(value) && !Number.isNaN(Date.parse(value));
}

export function isAllowedRequestTransition(from, to) {
  return Boolean(REQUEST_STATUS_TRANSITIONS[from]?.includes(to));
}

export function isAllowedSessionTransition(from, to) {
  return Boolean(SESSION_STATUS_TRANSITIONS[from]?.includes(to));
}

export function validateRequestBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return "A JSON object is required.";
  const unsupported = Object.keys(body).find((field) => !requestFields.includes(field));
  if (unsupported) return `Unsupported field: ${unsupported}.`;
  if (!body.category || !body.subject || !body.description) {
    return "Category, subject, and description are required.";
  }
  if (!REQUEST_CATEGORIES.includes(body.category)) {
    return `Category must be one of: ${REQUEST_CATEGORIES.join(", ")}.`;
  }
  if (typeof body.subject !== "string" || !body.subject.trim() || body.subject.trim().length > 160) {
    return "Subject must contain 1 to 160 characters.";
  }
  if (typeof body.description !== "string" || !body.description.trim() || body.description.trim().length > 3000) {
    return "Description must contain 1 to 3000 characters.";
  }
  if (body.priority !== undefined && !STUDENT_SUBMISSION_PRIORITIES.includes(body.priority)) {
    return `Priority must be one of: ${STUDENT_SUBMISSION_PRIORITIES.join(", ")}.`;
  }
  if (body.meetingPreferences !== undefined) {
    const preferences = body.meetingPreferences;
    if (!["Meeting Request", "Mentor Appointment"].includes(body.category)) {
      return "Meeting preferences are only valid for a mentor appointment request.";
    }
    if (!preferences || typeof preferences !== "object" || Array.isArray(preferences)) {
      return "meetingPreferences must be an object.";
    }
    const unsupportedPreference = Object.keys(preferences).find(
      (field) => !["sessionType", "preferredAt", "meetingMode"].includes(field),
    );
    if (unsupportedPreference) return `Unsupported meeting preference: ${unsupportedPreference}.`;
    if (!MEETING_SESSION_TYPES.includes(preferences.sessionType)) {
      return `sessionType must be one of: ${MEETING_SESSION_TYPES.join(", ")}.`;
    }
    if (!validDateTime(preferences.preferredAt) || Date.parse(preferences.preferredAt) <= Date.now()) {
      return "preferredAt must be a future ISO 8601 date-time.";
    }
    if (!MEETING_MODES.includes(preferences.meetingMode)) {
      return `meetingMode must be one of: ${MEETING_MODES.join(", ")}.`;
    }
  }
  return null;
}

export function validateSessionBody(body, { partial = false } = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return "A JSON object is required.";
  const unsupported = Object.keys(body).find((field) => !sessionFields.includes(field));
  if (unsupported) return `Unsupported field: ${unsupported}.`;
  if (!partial && (!body.studentId || !body.sessionDate || !body.type)) {
    return "studentId, sessionDate, and type are required.";
  }
  if (body.studentId !== undefined && !isValidId(body.studentId)) return "studentId must be a valid user ID.";
  if (body.sessionDate !== undefined && !validDateTime(body.sessionDate)) {
    return "sessionDate must be an ISO 8601 date-time.";
  }
  if (body.sessionEnd !== undefined && body.sessionEnd !== null && !validDateTime(body.sessionEnd)) {
    return "sessionEnd must be an ISO 8601 date-time or null.";
  }
  if (
    body.sessionDate !== undefined &&
    body.sessionEnd !== undefined &&
    body.sessionEnd !== null &&
    Date.parse(body.sessionEnd) <= Date.parse(body.sessionDate)
  ) return "sessionEnd must be after sessionDate.";
  if (body.type !== undefined && !SESSION_TYPES.includes(body.type)) {
    return `type must be one of: ${SESSION_TYPES.join(", ")}.`;
  }
  if (body.sessionMode !== undefined && !MEETING_MODES.includes(body.sessionMode)) {
    return `sessionMode must be one of: ${MEETING_MODES.join(", ")}.`;
  }
  for (const [field, maximum] of [["location", 200], ["meetingLink", 500]]) {
    if (body[field] !== undefined && (
      typeof body[field] !== "string" ||
      body[field].length > maximum
    )) return `${field} must be a string of ${maximum} characters or fewer.`;
  }
  if (body.meetingLink) {
    try {
      if (new URL(body.meetingLink).protocol !== "https:") throw new Error("invalid protocol");
    } catch {
      return "meetingLink must be a valid HTTPS URL.";
    }
  }
  for (const [field, maximum] of [
    ["studentConcerns", 3000],
    ["discussionSummary", 5000],
    ["actionPlan", 5000],
    ["studentVisibleSummary", 5000],
    ["privateMentorNotes", 5000],
  ]) {
    if (body[field] !== undefined && (typeof body[field] !== "string" || body[field].length > maximum)) {
      return `${field} must be a string of ${maximum} characters or fewer.`;
    }
  }
  if (body.followUpDate !== undefined && body.followUpDate !== null && !validDateTime(body.followUpDate)) {
    return "followUpDate must be an ISO 8601 date-time or null.";
  }
  if (body.followUpCompleted !== undefined && typeof body.followUpCompleted !== "boolean") {
    return "followUpCompleted must be a boolean.";
  }
  if (body.status !== undefined && !SESSION_STATUSES.includes(body.status)) {
    return `status must be one of: ${SESSION_STATUSES.join(", ")}.`;
  }
  return null;
}

export function safeSession(session, {
  includePrivateMentorNotes = false,
  includeStaffDetails = false,
} = {}) {
  const student = session.student && typeof session.student === "object"
    ? { id: safeId(session.student), name: session.student.name }
    : { id: safeId(session.student) };
  const mentor = session.mentor && typeof session.mentor === "object"
    ? { id: safeId(session.mentor), name: session.mentor.name }
    : { id: safeId(session.mentor) };
  const result = {
    id: safeId(session),
    student,
    mentor,
    departmentId: safeId(session.department),
    sessionDate: session.sessionDate,
    sessionEnd: session.sessionEnd ?? null,
    type: session.type,
    sessionMode: session.sessionMode ?? null,
    location: session.location ?? "",
    meetingLink: session.meetingLink ?? "",
    actionPlan: session.actionPlan ?? "",
    followUpDate: session.followUpDate ?? null,
    followUpCompleted: session.followUpCompleted ?? false,
    status: session.status,
    studentVisibleSummary: session.studentVisibleSummary ?? "",
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
  if (includeStaffDetails) {
    result.studentConcerns = session.studentConcerns ?? "";
    result.discussionSummary = session.discussionSummary ?? "";
  }
  if (includePrivateMentorNotes) result.privateMentorNotes = session.privateMentorNotes ?? "";
  return result;
}

export function safeStudentRequest(item, {
  includePrivateMentorNotes = false,
  includeStatusNotes = true,
} = {}) {
  const student = item.student && typeof item.student === "object"
    ? { id: safeId(item.student), name: item.student.name }
    : { id: safeId(item.student) };
  const assignedMentor = item.assignedMentor && typeof item.assignedMentor === "object"
    ? { id: safeId(item.assignedMentor), name: item.assignedMentor.name }
    : { id: safeId(item.assignedMentor) };
  const result = {
    id: safeId(item),
    requestId: item.requestId,
    student,
    assignedMentor,
    departmentId: safeId(item.department),
    category: item.category,
    subject: item.subject,
    description: item.description,
    priority: item.priority,
    status: item.status,
    meetingPreferences: item.meetingPreferences
      ? {
          sessionType: item.meetingPreferences.sessionType,
          preferredAt: item.meetingPreferences.preferredAt,
          meetingMode: item.meetingPreferences.meetingMode,
        }
      : null,
    responseHistory: (item.responseHistory ?? []).map((entry) => ({
      response: entry.response,
      respondedBy: safeId(entry.respondedBy),
      author: entry.respondedBy && typeof entry.respondedBy === "object"
        ? {
            id: safeId(entry.respondedBy),
            name: entry.respondedBy.name ?? null,
            role: entry.respondedBy.role ?? null,
          }
        : null,
      createdAt: entry.createdAt,
    })),
    statusHistory: (item.statusHistory ?? []).map((entry) => ({
      status: entry.status,
      changedBy: safeId(entry.changedBy),
      ...(includeStatusNotes ? { note: entry.note ?? "" } : {}),
      changedByUser: entry.changedBy && typeof entry.changedBy === "object"
        ? {
            id: safeId(entry.changedBy),
            name: entry.changedBy.name ?? null,
            role: entry.changedBy.role ?? null,
          }
        : null,
      changedAt: entry.changedAt,
    })),
    resolvedAt: item.resolvedAt ?? null,
    resolutionSummary: item.resolutionSummary ?? "",
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
  if (includePrivateMentorNotes) result.privateMentorNotes = item.privateMentorNotes ?? "";
  return result;
}

function safeNotification(item) {
  return {
    id: safeId(item),
    type: item.type,
    title: item.title,
    message: item.message,
    resourceType: item.resourceType,
    resourceId: safeId(item.resourceId),
    readAt: item.readAt ?? null,
    createdAt: item.createdAt,
  };
}

async function writeAudit(user, action, entityType, entityId, summary) {
  await AuditLog.create({
    actor: user._id,
    actorRole: user.role,
    action,
    entityType,
    entityId: safeId(entityId),
    summary,
  });
}

async function notify(recipient, type, title, message, resourceType, resourceId, eventKey) {
  if (recipient) await createNotification({
    recipient,
    type,
    title,
    message,
    resourceType,
    resourceId,
    eventKey,
  });
}

async function activeStudentsForMentor(user) {
  const assignments = await MentorAssignment.find({
    mentor: user._id,
    department: user.department,
    active: true,
  }).select("student");
  const ids = assignments.map((item) => safeId(item.student));
  if (!ids.length) return [];
  const students = await User.find({
    _id: { $in: ids },
    role: "Student",
    status: "active",
    department: user.department,
  }).select("_id");
  return students.map((item) => safeId(item));
}

async function activeStudentsInDepartment(departmentId) {
  const students = await User.find({
    role: "Student",
    status: "active",
    department: departmentId,
  }).select("_id");
  return students.map((item) => safeId(item));
}

async function hasCurrentAssignment(mentor, student) {
  return Boolean(await MentorAssignment.exists({
    mentor: mentor._id,
    student: safeId(student),
    department: mentor.department,
    active: true,
  }));
}

async function resolveStudentForMentor(mentor, studentId) {
  if (!isValidId(studentId)) return null;
  const student = await User.findOne({
    _id: studentId,
    role: "Student",
    status: "active",
    department: mentor.department,
  }).select("_id name department");
  if (!student || !(await hasCurrentAssignment(mentor, student._id))) return null;
  return student;
}

async function scopedResourceQuery(user) {
  if (user.role === "Admin") return {};
  if (user.role === "HOD") {
    return {
      department: user.department,
      student: { $in: await activeStudentsInDepartment(user.department) },
    };
  }
  if (user.role === "Faculty/Mentor") {
    return {
      department: user.department,
      student: { $in: await activeStudentsForMentor(user) },
    };
  }
  if (user.role === "Student") return { student: user._id };
  return null;
}

async function getVisibleRequest(user, requestId) {
  if (!isValidId(requestId)) return null;
  const scope = await scopedResourceQuery(user);
  if (!scope) return null;
  let query = StudentRequest.findOne({ ...scope, _id: requestId });
  if (user.role === "Faculty/Mentor") query = query.select("+privateMentorNotes");
  const item = await query.populate("student", "name department")
    .populate("assignedMentor", "name")
    .populate("responseHistory.respondedBy", "name role")
    .populate("statusHistory.changedBy", "name role")
    .lean();
  if (!item) return null;
  if (user.role === "Faculty/Mentor" &&
    (!idEquals(item.student?.department, user.department) ||
      !idEquals(item.assignedMentor?._id, user._id) ||
      !(await hasCurrentAssignment(user, item.student?._id)))) return null;
  if (user.role === "Student" && !idEquals(item.student?._id, user._id)) return null;
  if (user.role === "HOD" && !idEquals(item.student?.department, user.department)) return null;
  return item;
}

async function notifyMentorAndHod(
  mentor,
  departmentId,
  type,
  title,
  message,
  resourceType,
  resourceId,
  eventKey,
) {
  const recipients = [mentor._id];
  const department = await Department.findById(departmentId).select("hod");
  if (department?.hod && !idEquals(department.hod, mentor._id)) recipients.push(department.hod);
  await Promise.all(recipients.map((recipient) =>
    notify(
      recipient,
      type,
      title,
      message,
      resourceType,
      resourceId,
      eventKey ? `${eventKey}:${safeId(recipient)}` : undefined,
    ),
  ));
}

router.use((request, response, next) => {
  const isSupportPath =
    /^\/mentoring-sessions(?:\/|$)/.test(request.path) ||
    /^\/student-requests(?:\/|$)/.test(request.path) ||
    request.path === "/support/dashboard" ||
    request.path === "/mentor/dashboard" ||
    /^\/notifications(?:\/|$)/.test(request.path);
  if (!isSupportPath) return next();
  return requireAuth(request, response, () => {
    if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return next();
    return requireCsrf(request, response, next);
  });
});

router.get("/mentoring-sessions/students", async (request, response) => {
  const user = request.authUser;
  if (user.role !== "Faculty/Mentor") return fail(response, 403, "Only mentors can view their assigned student choices.");
  const ids = await activeStudentsForMentor(user);
  const students = ids.length
    ? await User.find({ _id: { $in: ids }, role: "Student", status: "active", department: user.department })
      .select("_id name").sort({ name: 1 })
    : [];
  return response.json({ students: students.map((student) => ({ id: safeId(student), name: student.name })) });
});

router.get("/mentoring-sessions", async (request, response) => {
  const user = request.authUser;
  if (!["Admin", "HOD", "Faculty/Mentor", "Student"].includes(user.role)) {
    return fail(response, 403, "You do not have permission to access mentoring session details.");
  }
  const query = await scopedResourceQuery(user);
  if (!query) return fail(response, 403, "You do not have access to mentoring sessions.");
  if (user.role === "Faculty/Mentor") query.mentor = user._id;
  if (request.query.studentId !== undefined) {
    if (!isValidId(request.query.studentId)) return fail(response, 400, "studentId must be a valid user ID.");
    if (user.role === "Student" && !idEquals(user._id, request.query.studentId)) {
      return fail(response, 403, "You do not have access to this student.");
    }
    if (user.role === "HOD") {
      const student = await User.findOne({
        _id: request.query.studentId,
        role: "Student",
        status: "active",
        department: user.department,
      }).select("_id");
      if (!student) return fail(response, 403, "You do not have access to this student.");
    }
    if (user.role === "Faculty/Mentor" &&
      !(await resolveStudentForMentor(user, request.query.studentId))) {
      return fail(response, 403, "You do not have access to this student.");
    }
    query.student = request.query.studentId;
  }
  if (request.query.upcoming !== undefined && !["true", "false"].includes(request.query.upcoming)) {
    return fail(response, 400, "upcoming must be true or false.");
  }
  if (request.query.upcoming === "true") {
    query.sessionDate = { $gte: new Date() };
    query.status = "Scheduled";
  } else if (request.query.upcoming === "false") {
    query.sessionDate = { $lt: new Date() };
  }
  let sessionsQuery = MentoringSession.find(query);
  if (user.role === "Faculty/Mentor") sessionsQuery = sessionsQuery.select("+privateMentorNotes");
  const sessions = await sessionsQuery.sort({ sessionDate: request.query.upcoming === "true" ? 1 : -1 })
    .limit(100).populate("student", "name department").populate("mentor", "name").lean();
  const visible = [];
  for (const session of sessions) {
    if (user.role === "Faculty/Mentor" &&
      (!idEquals(session.student?.department, user.department) ||
        !idEquals(session.mentor?._id, user._id) ||
        !(await hasCurrentAssignment(user, session.student?._id)))) continue;
    if (user.role === "HOD" && !idEquals(session.student?.department, user.department)) continue;
    if (user.role === "Student" && !idEquals(session.student?._id, user._id)) continue;
    visible.push(safeSession(session, {
      includePrivateMentorNotes: user.role === "Faculty/Mentor" && idEquals(session.mentor?._id, user._id),
      includeStaffDetails: user.role !== "Student",
    }));
  }
  return response.json({ sessions: visible });
});

router.post("/mentoring-sessions", async (request, response) => {
  const user = request.authUser;
  if (user.role !== "Faculty/Mentor") return fail(response, 403, "Only assigned mentors can create mentoring sessions.");
  const validation = validateSessionBody(request.body);
  if (validation) return fail(response, 400, validation);
  if (request.body.status !== undefined) return fail(response, 400, "Session status is assigned by the server.");
  const student = await resolveStudentForMentor(user, request.body.studentId);
  if (!student) return fail(response, 403, "You do not have access to this student.");
  const session = await MentoringSession.create({
    mentor: user._id,
    student: student._id,
    department: user.department,
    sessionDate: new Date(request.body.sessionDate),
    sessionEnd: request.body.sessionEnd ? new Date(request.body.sessionEnd) : null,
    type: request.body.type,
    sessionMode: request.body.sessionMode,
    location: request.body.location?.trim() ?? "",
    meetingLink: request.body.meetingLink?.trim() ?? "",
    studentConcerns: request.body.studentConcerns?.trim() ?? "",
    discussionSummary: request.body.discussionSummary?.trim() ?? "",
    actionPlan: request.body.actionPlan?.trim() ?? "",
    followUpDate: request.body.followUpDate ? new Date(request.body.followUpDate) : null,
    followUpCompleted: request.body.followUpCompleted ?? false,
    status: "Scheduled",
    studentVisibleSummary: request.body.studentVisibleSummary?.trim() ?? "",
    privateMentorNotes: request.body.privateMentorNotes ?? "",
  });
  await Promise.all([
    notify(student._id, "session_created", "Mentoring session scheduled", "Your mentor scheduled a mentoring session.", "MentoringSession", session._id),
    writeAudit(user, "mentoring-session.created", "MentoringSession", session._id, "Created a mentoring session."),
    ...(session.followUpDate
      ? [notify(user._id, "followup_scheduled", "Follow-up scheduled", "A follow-up was added to a mentoring session.", "MentoringSession", session._id)]
      : []),
  ]);
  const result = await MentoringSession.findById(session._id).select("+privateMentorNotes")
    .populate("student", "name department").populate("mentor", "name").lean();
  return response.status(201).json({
    session: safeSession(result, { includePrivateMentorNotes: true, includeStaffDetails: true }),
  });
});

router.patch("/mentoring-sessions/:id", async (request, response) => {
  const user = request.authUser;
  if (user.role !== "Faculty/Mentor") return fail(response, 403, "Only the assigned mentor can edit mentoring sessions.");
  if (!isValidId(request.params.id)) return fail(response, 404, "Mentoring session not found.");
  const validation = validateSessionBody(request.body, { partial: true });
  if (validation) return fail(response, 400, validation);
  if (!Object.keys(request.body ?? {}).length) return fail(response, 400, "At least one field is required.");
  const session = await MentoringSession.findOne({
    _id: request.params.id,
    mentor: user._id,
    department: user.department,
  }).select("+privateMentorNotes");
  if (!session || !(await resolveStudentForMentor(user, safeId(session.student)))) {
    return fail(response, 404, "Mentoring session not found.");
  }
  if (request.body.studentId !== undefined && !idEquals(request.body.studentId, session.student)) {
    return fail(response, 400, "studentId cannot be changed.");
  }
  if (request.body.status !== undefined && request.body.status !== session.status &&
    !isAllowedSessionTransition(session.status, request.body.status)) {
    return fail(response, 400, `Cannot transition session from ${session.status} to ${request.body.status}.`);
  }
  const fields = sessionFields.filter((field) =>
    !["studentId", "sessionDate", "sessionEnd", "followUpDate", "status"].includes(field));
  for (const field of fields) if (request.body[field] !== undefined) session[field] = request.body[field];
  if (request.body.sessionDate !== undefined) session.sessionDate = new Date(request.body.sessionDate);
  if (request.body.sessionEnd !== undefined) {
    session.sessionEnd = request.body.sessionEnd ? new Date(request.body.sessionEnd) : null;
  }
  if (session.sessionEnd && session.sessionEnd <= session.sessionDate) {
    return fail(response, 400, "sessionEnd must be after sessionDate.");
  }
  if (request.body.followUpDate !== undefined) {
    session.followUpDate = request.body.followUpDate ? new Date(request.body.followUpDate) : null;
  }
  if (request.body.status !== undefined) session.status = request.body.status;
  await session.save();
  await Promise.all([
    notify(session.student, session.status === "Completed" ? "session_completed" : "session_updated",
      session.status === "Completed" ? "Mentoring session completed" : "Mentoring session updated",
      session.status === "Completed" ? "Your mentor marked a mentoring session complete." : "Your mentor updated a mentoring session.",
      "MentoringSession", session._id),
    writeAudit(user, session.status === "Completed" ? "mentoring-session.completed" : "mentoring-session.updated",
      "MentoringSession", session._id, `Updated mentoring session (${session.status}).`),
    ...(request.body.followUpDate ? [notify(user._id, "followup_scheduled", "Follow-up schedule updated",
      "A follow-up schedule was updated.", "MentoringSession", session._id)] : []),
  ]);
  const result = await MentoringSession.findById(session._id).select("+privateMentorNotes")
    .populate("student", "name department").populate("mentor", "name").lean();
  return response.json({
    session: safeSession(result, { includePrivateMentorNotes: true, includeStaffDetails: true }),
  });
});

router.get("/student-requests", async (request, response) => {
  const user = request.authUser;
  if (!["Admin", "HOD", "Faculty/Mentor", "Student"].includes(user.role)) {
    return fail(response, 403, "You do not have permission to access individual student requests.");
  }
  const query = await scopedResourceQuery(user);
  if (!query) return fail(response, 403, "You do not have access to student requests.");
  if (user.role === "Faculty/Mentor") query.assignedMentor = user._id;
  const allowedQueryFields = ["status", "category", "priority", "search", "page", "pageSize", "sort"];
  const unsupported = Object.keys(request.query).find((field) => !allowedQueryFields.includes(field));
  if (unsupported) return fail(response, 400, `Unsupported request filter: ${unsupported}.`);
  if (request.query.status !== undefined) {
    if (typeof request.query.status !== "string") return fail(response, 400, "status must be a single status value.");
    if (!REQUEST_STATUSES.includes(request.query.status)) return fail(response, 400, "Invalid request status filter.");
    query.status = request.query.status;
  }
  if (request.query.category !== undefined) {
    if (typeof request.query.category !== "string") return fail(response, 400, "category must be a single category value.");
    if (!REQUEST_CATEGORIES.includes(request.query.category)) return fail(response, 400, "Invalid request category filter.");
    query.category = request.query.category;
  }
  if (request.query.priority !== undefined) {
    if (typeof request.query.priority !== "string" ||
      !STUDENT_REQUEST_PRIORITIES.includes(request.query.priority)) {
      return fail(response, 400, "Invalid request priority filter.");
    }
    query.priority = request.query.priority;
  }
  if (request.query.search !== undefined) {
    if (typeof request.query.search !== "string" || request.query.search.trim().length > 100) {
      return fail(response, 400, "search must contain at most 100 characters.");
    }
    const search = request.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (search) query.$or = [
      { subject: { $regex: search, $options: "i" } },
      { requestId: { $regex: search, $options: "i" } },
    ];
  }
  const page = request.query.page === undefined ? 1 : Number(request.query.page);
  const pageSize = request.query.pageSize === undefined ? 100 : Number(request.query.pageSize);
  if (!Number.isInteger(page) || page < 1) return fail(response, 400, "page must be a positive integer.");
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    return fail(response, 400, "pageSize must be an integer from 1 to 100.");
  }
  const sort = request.query.sort ?? "newest";
  if (!["newest", "oldest", "updated"].includes(sort)) {
    return fail(response, 400, "sort must be newest, oldest, or updated.");
  }
  const sortOrder = sort === "oldest"
    ? { createdAt: 1, _id: 1 }
    : sort === "updated"
      ? { updatedAt: -1, _id: -1 }
      : { createdAt: -1, _id: -1 };
  let requestsQuery = StudentRequest.find(query);
  if (user.role === "Faculty/Mentor") requestsQuery = requestsQuery.select("+privateMentorNotes");
  requestsQuery = requestsQuery
    .sort(sortOrder)
    .skip((page - 1) * pageSize)
    .limit(pageSize)
    .populate("student", "name department")
    .populate("assignedMentor", "name role")
    .populate("responseHistory.respondedBy", "name role")
    .populate("statusHistory.changedBy", "name role")
    .lean();
  const [total, items] = await Promise.all([
    StudentRequest.countDocuments(query),
    requestsQuery,
  ]);
  const requests = [];
  for (const item of items) {
    if (user.role === "Faculty/Mentor" &&
      (!idEquals(item.student?.department, user.department) ||
        !idEquals(item.assignedMentor?._id, user._id) ||
        !(await hasCurrentAssignment(user, item.student?._id)))) continue;
    if (user.role === "HOD" && !idEquals(item.student?.department, user.department)) continue;
    if (user.role === "Student" && !idEquals(item.student?._id, user._id)) continue;
    requests.push(safeStudentRequest(item, {
      includePrivateMentorNotes: user.role === "Faculty/Mentor" && idEquals(item.assignedMentor?._id, user._id),
      includeStatusNotes: user.role !== "Student",
    }));
  }
  return response.json({
    requests,
    pagination: {
      page,
      pageSize,
      total,
      pages: Math.ceil(total / pageSize),
    },
  });
});

router.post("/student-requests", async (request, response) => {
  const user = request.authUser;
  if (user.role !== "Student") return fail(response, 403, "Only students can create their own support requests.");
  const validation = validateRequestBody(request.body);
  if (validation) return fail(response, 400, validation);
  const assignment = await MentorAssignment.findOne({
    student: user._id,
    department: user.department,
    active: true,
  }).select("mentor");
  if (!assignment) return fail(response, 409, "A current mentor assignment is required to submit a support request.");
  const mentor = await User.findOne({
    _id: assignment.mentor,
    role: "Faculty/Mentor",
    department: user.department,
    status: "active",
  }).select("_id name department");
  if (!mentor) return fail(response, 409, "The assigned mentor is not currently available.");
  const item = await StudentRequest.create({
    requestId: randomUUID(),
    student: user._id,
    assignedMentor: mentor._id,
    department: user.department,
    category: request.body.category,
    subject: request.body.subject.trim(),
    description: request.body.description.trim(),
    priority: request.body.priority ?? "Medium",
    meetingPreferences: request.body.meetingPreferences
      ? {
          sessionType: request.body.meetingPreferences.sessionType,
          preferredAt: new Date(request.body.meetingPreferences.preferredAt),
          meetingMode: request.body.meetingPreferences.meetingMode,
        }
      : null,
    status: "Open",
    statusHistory: [{ status: "Open", changedBy: user._id }],
  });
  await Promise.all([
    notifyMentorAndHod(mentor, user.department, "request_created", "New student support request",
      "A student submitted a support request.", "StudentRequest", item._id),
    notify(
      user._id,
      "request_created",
      "Support request submitted",
      "Your support request was submitted to your assigned mentor.",
      "StudentRequest",
      item._id,
      `student-request:created:${safeId(item)}`,
    ),
    writeAudit(user, "student-request.created", "StudentRequest", item._id, "Submitted a support request."),
  ]);
  return response.status(201).json({
    request: safeStudentRequest(
      { ...item.toObject(), student: user, assignedMentor: mentor },
      { includeStatusNotes: false },
    ),
  });
});

router.get("/student-requests/:id", async (request, response) => {
  const user = request.authUser;
  if (user.role === "Principal") return fail(response, 403, "Principal access is limited to aggregated support metrics.");
  const item = await getVisibleRequest(user, request.params.id);
  if (!item) return fail(response, 404, "Student request not found.");
  return response.json({
    request: safeStudentRequest(item, {
      includePrivateMentorNotes: user.role === "Faculty/Mentor" && idEquals(item.assignedMentor?._id, user._id),
      includeStatusNotes: user.role !== "Student",
    }),
  });
});

router.post("/student-requests/:id/replies", async (request, response) => {
  const user = request.authUser;
  if (user.role !== "Student") return fail(response, 403, "Only students can reply to their own support requests.");
  if (!isValidId(request.params.id)) return fail(response, 404, "Student request not found.");
  const body = request.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return fail(response, 400, "A JSON object is required.");
  }
  const unsupported = Object.keys(body).find((field) => field !== "message");
  if (unsupported) return fail(response, 400, `Unsupported reply field: ${unsupported}.`);
  if (typeof body.message !== "string" || !body.message.trim() || body.message.trim().length > 3000) {
    return fail(response, 400, "Message must contain 1 to 3000 characters.");
  }
  const item = await StudentRequest.findOne({
    _id: request.params.id,
    student: user._id,
  });
  if (!item) return fail(response, 404, "Student request not found.");
  if (!["Open", "In Progress", "Awaiting Student Response"].includes(item.status)) {
    return fail(response, 409, "This request is closed to replies. Contact your mentor to discuss next steps.");
  }

  const previousStatus = item.status;
  const repliedAt = new Date();
  item.responseHistory.push({
    response: body.message.trim(),
    respondedBy: user._id,
    createdAt: repliedAt,
  });
  if (previousStatus === "Awaiting Student Response") {
    item.status = "In Progress";
    item.statusHistory.push({
      status: "In Progress",
      changedBy: user._id,
      note: "Student provided a follow-up message.",
      changedAt: repliedAt,
    });
  }
  await item.save();
  const eventKey = `student-request:reply:${safeId(item)}:${repliedAt.getTime()}`;
  await Promise.all([
    notifyMentorAndHod(
      { _id: item.assignedMentor },
      item.department,
      "request_response",
      "Student replied to a support request",
      "A student added a follow-up message to a support request.",
      "StudentRequest",
      item._id,
      eventKey,
    ),
    writeAudit(user, "student-request.reply_submitted", "StudentRequest", item._id,
      "Student added a follow-up message to a support request."),
  ]);
  const updated = await getVisibleRequest(user, item._id);
  return response.status(201).json({
    request: safeStudentRequest(updated, { includeStatusNotes: false }),
  });
});

router.post("/student-requests/:id/cancel", async (request, response) => {
  const user = request.authUser;
  if (user.role !== "Student") return fail(response, 403, "Only students can cancel their own pending requests.");
  if (!isValidId(request.params.id)) return fail(response, 404, "Student request not found.");
  if (
    !request.body ||
    typeof request.body !== "object" ||
    Array.isArray(request.body) ||
    Object.keys(request.body).length
  ) return fail(response, 400, "Cancellation does not accept request fields.");
  const item = await StudentRequest.findOne({
    _id: request.params.id,
    student: user._id,
  });
  if (!item) return fail(response, 404, "Student request not found.");
  if (item.status !== "Open") {
    return fail(response, 409, "Only requests awaiting a mentor response can be cancelled.");
  }
  item.status = "Closed";
  item.statusHistory.push({
    status: "Closed",
    changedBy: user._id,
    note: "Cancelled by student.",
    changedAt: new Date(),
  });
  await item.save();
  await Promise.all([
    notify(
      item.assignedMentor,
      "request_updated",
      "Student cancelled a support request",
      "A student cancelled a pending mentoring request.",
      "StudentRequest",
      item._id,
    ),
    writeAudit(user, "student-request.cancelled", "StudentRequest", item._id, "Student cancelled a pending request."),
  ]);
  return response.json({
    message: "Request cancelled.",
    request: safeStudentRequest(item, { includeStatusNotes: false }),
  });
});

router.patch("/student-requests/:id", async (request, response) => {
  const user = request.authUser;
  if (user.role !== "Faculty/Mentor") return fail(response, 403, "Only the assigned mentor can respond to student requests.");
  if (!isValidId(request.params.id)) return fail(response, 404, "Student request not found.");
  if (!request.body || typeof request.body !== "object" || Array.isArray(request.body)) {
    return fail(response, 400, "A JSON object is required.");
  }
  const unsupported = Object.keys(request.body).find((field) => !requestPatchFields.includes(field));
  if (unsupported) return fail(response, 400, `Unsupported field: ${unsupported}.`);
  if (!Object.keys(request.body).length) return fail(response, 400, "At least one field is required.");
  if (request.body.status !== undefined && !REQUEST_STATUSES.includes(request.body.status)) {
    return fail(response, 400, `status must be one of: ${REQUEST_STATUSES.join(", ")}.`);
  }
  if (request.body.priority !== undefined && !STUDENT_REQUEST_PRIORITIES.includes(request.body.priority)) {
    return fail(response, 400, `priority must be one of: ${STUDENT_REQUEST_PRIORITIES.join(", ")}.`);
  }
  for (const field of ["response", "privateMentorNotes", "note"]) {
    const max = field === "privateMentorNotes" ? 5000 : 3000;
    if (request.body[field] !== undefined &&
      (typeof request.body[field] !== "string" || request.body[field].length > max)) {
      return fail(response, 400, `${field} must be a string of ${max} characters or fewer.`);
    }
  }
  if (request.body.resolutionSummary !== undefined &&
    (typeof request.body.resolutionSummary !== "string" ||
      request.body.resolutionSummary.trim().length > 3000)) {
    return fail(response, 400, "resolutionSummary must contain at most 3000 characters.");
  }
  const item = await StudentRequest.findOne({
    _id: request.params.id,
    assignedMentor: user._id,
    department: user.department,
  }).select("+privateMentorNotes");
  if (!item || !(await resolveStudentForMentor(user, safeId(item.student)))) {
    return fail(response, 404, "Student request not found.");
  }
  if (request.body.status !== undefined && request.body.status !== item.status &&
    !isAllowedRequestTransition(item.status, request.body.status)) {
    return fail(response, 400, `Cannot transition request from ${item.status} to ${request.body.status}.`);
  }
  if (request.body.resolutionSummary !== undefined &&
    request.body.status !== "Resolved" &&
    item.status !== "Resolved") {
    return fail(response, 400, "resolutionSummary can only be updated for a resolved request.");
  }
  const previousStatus = item.status;
  const hasResponse = typeof request.body.response === "string" && request.body.response.trim().length > 0;
  if (request.body.response !== undefined && request.body.response.trim()) {
    item.responseHistory.push({
      response: request.body.response.trim(),
      respondedBy: user._id,
      createdAt: new Date(),
    });
  }
  if (request.body.privateMentorNotes !== undefined) item.privateMentorNotes = request.body.privateMentorNotes;
  if (request.body.resolutionSummary !== undefined) {
    item.resolutionSummary = request.body.resolutionSummary.trim();
  }
  if (request.body.priority !== undefined) item.priority = request.body.priority;
  if (request.body.status !== undefined && request.body.status !== item.status) {
    item.status = request.body.status;
    if (request.body.status === "Resolved") item.resolvedAt = new Date();
    item.statusHistory.push({
      status: request.body.status,
      changedBy: user._id,
      note: request.body.note?.trim() ?? "",
      changedAt: new Date(),
    });
  }
  await item.save();
  const notifications = [];
  if (hasResponse) {
    notifications.push(notify(
      item.student,
      "request_response",
      "Your mentor responded",
      "Your mentor added a response to your support request.",
      "StudentRequest",
      item._id,
    ));
  }
  if (item.status !== previousStatus) {
    const statusMessage = item.status === "Awaiting Student Response"
      ? "Your mentor requested a follow-up on your support request."
      : item.status === "Resolved"
        ? "Your support request has been resolved."
        : item.status === "Closed"
          ? "Your support request has been closed."
          : `Your support request is now ${item.status}.`;
    notifications.push(notify(
      item.student,
      "request_updated",
      item.status === "Resolved"
        ? "Your support request was resolved"
        : item.status === "Awaiting Student Response"
          ? "Your mentor needs a reply"
          : "Your support request status changed",
      statusMessage,
      "StudentRequest",
      item._id,
    ));
  }
  await Promise.all([
    ...notifications,
    writeAudit(
      user,
      item.status !== previousStatus ? "request.status_changed" : "student-request.updated",
      "StudentRequest",
      item._id,
      item.status !== previousStatus
        ? `Changed support request status from ${previousStatus} to ${item.status}.`
        : "Responded to or updated a support request.",
    ),
  ]);
  const result = await StudentRequest.findById(item._id).select("+privateMentorNotes")
    .populate("student", "name").populate("assignedMentor", "name").lean();
  return response.json({ request: safeStudentRequest(result, { includePrivateMentorNotes: true }) });
});

router.get("/support/dashboard", async (request, response) => {
  const user = request.authUser;
  if (!["Admin", "Principal", "HOD", "Faculty/Mentor", "Student"].includes(user.role)) {
    return fail(response, 403, "You do not have permission to access support dashboards.");
  }
  if (user.role === "Principal") {
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [sessionStatuses, requestStatuses, sessionTrend, requestTrend] = await Promise.all([
      MentoringSession.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
      StudentRequest.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
      MentoringSession.aggregate([
        { $match: { createdAt: { $gte: since } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      StudentRequest.aggregate([
        { $match: { createdAt: { $gte: since } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
    ]);
    const counts = (rows) => Object.fromEntries(rows.map((row) => [row._id, row.count]));
    return response.json({
      role: user.role,
      counts: { sessions: counts(sessionStatuses), requests: counts(requestStatuses) },
      trends: {
        days: 30,
        sessions: sessionTrend.map(({ _id, count }) => ({ date: _id, count })),
        requests: requestTrend.map(({ _id, count }) => ({ date: _id, count })),
      },
    });

  }
  const scope = await scopedResourceQuery(user);
  if (!scope) return fail(response, 403, "You do not have access to support dashboards.");
  const sessionScope = { ...scope };
  const requestScope = { ...scope };
  if (user.role === "Faculty/Mentor") {
    sessionScope.mentor = user._id;
    requestScope.assignedMentor = user._id;
  }
  const now = new Date();
  const [upcoming, pendingRequests, overdue, recentActivity, upcomingCount, pendingCount, overdueCountRows] = await Promise.all([
    MentoringSession.find({ ...sessionScope, sessionDate: { $gte: now }, status: "Scheduled" })
      .sort({ sessionDate: 1 }).limit(8).populate("student", "name").populate("mentor", "name").lean(),
    StudentRequest.find({ ...requestScope, status: "Open" }).sort({ createdAt: -1 }).limit(8)
      .populate("student", "name department").populate("assignedMentor", "name").lean(),
    MentoringSession.find({ ...sessionScope, status: "Scheduled", followUpDate: { $lt: now }, followUpCompleted: false })
      .limit(100).populate("student", "name").lean(),
    Notification.find({ recipient: user._id }).sort({ createdAt: -1 }).limit(8).lean(),
    MentoringSession.countDocuments({ ...sessionScope, sessionDate: { $gte: now }, status: "Scheduled" }),
    StudentRequest.countDocuments({ ...requestScope, status: "Open" }),
    MentoringSession.countDocuments({
      ...sessionScope,
      status: "Scheduled",
      followUpDate: { $lt: now },
      followUpCompleted: false,
    }),
  ]);
  const visibleUpcoming = [];
  for (const session of upcoming) {
    if (user.role === "Faculty/Mentor" &&
      (!idEquals(session.mentor?._id, user._id) ||
        !(await hasCurrentAssignment(user, session.student?._id)))) continue;
    if (user.role === "Student" && !idEquals(session.student?._id, user._id)) continue;
    visibleUpcoming.push(safeSession(session));
  }
  const visibleRequests = [];
  for (const item of pendingRequests) {
    if (user.role === "Faculty/Mentor" &&
      (!idEquals(item.assignedMentor?._id, user._id) ||
        !(await hasCurrentAssignment(user, item.student?._id)))) continue;
    if (user.role === "HOD" && !idEquals(item.student?.department, user.department)) continue;
    if (user.role === "Student" && !idEquals(item.student?._id, user._id)) continue;
    visibleRequests.push(safeStudentRequest(item, {
      includeStatusNotes: user.role !== "Student",
    }));
  }
  const visibleOverdue = overdue.filter((session) =>
    user.role !== "Faculty/Mentor" ||
    (idEquals(session.mentor, user._id) && idEquals(session.student?.department, user.department)),
  ).filter((session) => user.role !== "Student" || idEquals(session.student?._id, user._id))
    .map((session) => ({
      sessionId: safeId(session),
      student: session.student && typeof session.student === "object"
        ? { id: safeId(session.student), name: session.student.name }
        : { id: safeId(session.student) },
      sessionDate: session.sessionDate,
      followUpDate: session.followUpDate,
      followUpCompleted: session.followUpCompleted,
    }));
  return response.json({
    role: user.role,
    counts: {
      upcomingSessions: upcomingCount,
      pendingRequests: pendingCount,
      overdueFollowups: overdueCountRows,
    },
    upcomingSessions: visibleUpcoming,
    pendingRequests: visibleRequests,
    overdueFollowups: visibleOverdue,
    recentActivity: recentActivity.map(safeNotification),
  });
});

router.get("/mentor/dashboard", async (request, response) => {
  const user = request.authUser;
  if (user.role !== "Faculty/Mentor") {
    return fail(response, 403, "Only mentors can access the mentor dashboard.");
  }
  if (!user.department) {
    return fail(response, 403, "A department must be assigned before viewing the mentor dashboard.");
  }

  const assignments = await MentorAssignment.find({
    mentor: user._id,
    department: user.department,
    active: true,
  }).select("student studentProfile").lean();
  const assignedUserIds = [...new Set(assignments.map(({ student }) => safeId(student)).filter(Boolean))];
  const assignedProfileIds = [...new Set(assignments.map(({ studentProfile }) => safeId(studentProfile)).filter(Boolean))];
  const assignmentStudentFilter = {
    department: user.department,
    $or: [
      { _id: { $in: assignedProfileIds } },
      { user: { $in: assignedUserIds } },
    ],
  };
  const students = assignedUserIds.length || assignedProfileIds.length
    ? await Student.find(assignmentStudentFilter).select("_id user status").populate("user", "status").lean()
    : [];
  const studentProfileIds = students.map(({ _id }) => _id);
  const studentUserIds = students.map(({ user }) => safeId(user)).filter(Boolean);
  const activeStudentCount = students.filter((student) =>
    student.status === "active" && student.user?.status === "active").length;
  const now = new Date();

  const [
    attendanceRows,
    riskSupportCount,
    settings,
    pendingRequests,
    upcomingSessions,
    completedSessions,
  ] = await Promise.all([
    studentProfileIds.length
      ? AttendanceRecord.aggregate([
          { $match: { student: { $in: studentProfileIds } } },
          {
            $group: {
              _id: "$student",
              totalClasses: { $sum: 1 },
              attendedClasses: { $sum: { $cond: ["$attended", 1, 0] } },
            },
          },
        ])
      : [],
    studentProfileIds.length
      ? SupportRiskAssessment.countDocuments({
          student: { $in: studentProfileIds },
          category: { $in: ["High Support Need", "Very High Support Need"] },
        })
      : 0,
    AcademicSettings.findOne().sort({ updatedAt: -1 }).select("minimumAttendancePercentage").lean(),
    studentUserIds.length
      ? StudentRequest.countDocuments({
          assignedMentor: user._id,
          student: { $in: studentUserIds },
          department: user.department,
          status: { $in: ["Open", "In Progress", "Awaiting Student Response"] },
        })
      : 0,
    studentUserIds.length
      ? MentoringSession.countDocuments({
          mentor: user._id,
          student: { $in: studentUserIds },
          department: user.department,
          sessionDate: { $gte: now },
          status: "Scheduled",
        })
      : 0,
    studentUserIds.length
      ? MentoringSession.countDocuments({
          mentor: user._id,
          student: { $in: studentUserIds },
          department: user.department,
          status: "Completed",
        })
      : 0,
  ]);
  const minimumAttendancePercentage = settings?.minimumAttendancePercentage ?? null;
  const lowAttendanceStudents = minimumAttendancePercentage === null
    ? null
    : attendanceRows.filter(({ totalClasses, attendedClasses }) =>
        totalClasses > 0 && (attendedClasses / totalClasses) * 100 < minimumAttendancePercentage,
      ).length;

  response.json({
    counts: {
      totalAssignedStudents: students.length,
      activeStudents: activeStudentCount,
      supportNeedStudents: riskSupportCount,
      lowAttendanceStudents,
      minimumAttendancePercentage,
      pendingSupportRequests: pendingRequests,
      upcomingSessions,
      completedSessions,
    },
  });
});

router.get("/notifications", async (request, response) => {
  if (request.authUser.role === "Principal") {
    return response.json({ notifications: [], unreadCount: 0 });
  }
  const now = new Date();
  const reminderHorizon = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  if (["Student", "Faculty/Mentor"].includes(request.authUser.role)) {
    const sessions = await MentoringSession.find({
      $or: [
        {
          status: "Scheduled",
          sessionDate: { $gte: now, $lte: reminderHorizon },
          ...(request.authUser.role === "Student"
            ? { student: request.authUser._id }
            : { mentor: request.authUser._id }),
        },
        {
          status: { $ne: "Cancelled" },
          followUpDate: { $gte: now, $lte: reminderHorizon },
          followUpCompleted: false,
          ...(request.authUser.role === "Student"
            ? { student: request.authUser._id }
            : { mentor: request.authUser._id }),
        },
      ],
    }).select("student mentor sessionDate followUpDate type");
    await Promise.all(sessions.flatMap((session) => {
      const reminders = [];
      if (session.sessionDate >= now && session.sessionDate <= reminderHorizon) {
        reminders.push(createNotification({
          recipient: request.authUser._id,
          type: "meeting_upcoming",
          title: "Upcoming mentoring meeting",
          message: "A mentoring meeting is scheduled within the next two days.",
          resourceType: "MentoringSession",
          resourceId: session._id,
          eventKey: `meeting:${safeId(session)}:${safeId(request.authUser)}`,
        }));
      }
      if (session.followUpDate && session.followUpDate >= now && session.followUpDate <= reminderHorizon &&
        !session.followUpCompleted) {
        reminders.push(createNotification({
          recipient: request.authUser._id,
          type: "followup_approaching",
          title: "Follow-up approaching",
          message: "A mentoring follow-up is due within the next two days.",
          resourceType: "MentoringSession",
          resourceId: session._id,
          eventKey: `followup:${safeId(session)}:${safeId(request.authUser)}`,
        }));
      }
      return reminders;
    }));
  }
  const parsedLimit = Number.parseInt(request.query.limit, 10);
  const limit = Number.isInteger(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 100) : 20;
  const notifications = await Notification.find({ recipient: request.authUser._id })
    .sort({ createdAt: -1 }).limit(limit).lean();
  const unreadCount = await Notification.countDocuments({ recipient: request.authUser._id, readAt: null });
  return response.json({ notifications: notifications.map(safeNotification), unreadCount });
});

router.patch("/notifications/read-all", async (request, response) => {
  if (request.authUser.role === "Principal") {
    return fail(response, 403, "Principal access is limited to aggregated support metrics.");
  }
  const result = await Notification.updateMany(
    { recipient: request.authUser._id, readAt: null },
    { $set: { readAt: new Date() } },
  );
  return response.json({ updatedCount: result.modifiedCount ?? result.nModified ?? 0 });
});

router.patch("/notifications/:id/read", async (request, response) => {
  if (request.authUser.role === "Principal") {
    return fail(response, 403, "Principal access is limited to aggregated support metrics.");
  }
  if (!isValidId(request.params.id)) return fail(response, 404, "Notification not found.");
  const notification = await Notification.findOneAndUpdate(
    { _id: request.params.id, recipient: request.authUser._id },
    { $set: { readAt: new Date() } },
    { new: true, runValidators: true },
  ).lean();
  if (!notification) return fail(response, 404, "Notification not found.");
  return response.json({ notification: safeNotification(notification) });
});

export default router;
