import { Router } from "express";
import mongoose from "mongoose";
import AcademicRecord from "../models/AcademicRecord.js";
import AttendanceRecord from "../models/AttendanceRecord.js";
import AuditLog from "../models/AuditLog.js";
import Department from "../models/Department.js";
import Faculty from "../models/Faculty.js";
import Feedback from "../models/Feedback.js";
import MentorAssignment from "../models/MentorAssignment.js";
import MentoringSession from "../models/MentoringSession.js";
import Student from "../models/Student.js";
import StudentRequest, { STUDENT_REQUEST_STATUSES } from "../models/StudentRequest.js";
import SupportRiskAssessment from "../models/SupportRiskAssessment.js";
import Subject from "../models/Subject.js";
import User from "../models/User.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { requireCsrf } from "../middleware/csrf.js";
import { buildFeedbackAnalytics, minimumFeedbackResponses } from "./feedback.js";

const router = Router();
const reportNames = Object.freeze([
  "students",
  "assignments",
  "attendance",
  "academics",
  "sessions",
  "requests",
  "feedback",
  "support-indicators",
  "departments",
]);
const MAX_LIMIT = 100;
const MAX_SEARCH_LENGTH = 100;
const DAY_MS = 86_400_000;

function fail(response, status, message) {
  return response.status(status).json({ status: "error", message });
}

function idOf(value) {
  return value?._id?.toString?.() ?? value?.toString?.() ?? null;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function validDate(value, label) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return { error: `${label} must use YYYY-MM-DD format.` };
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    return { error: `${label} must be a valid calendar date.` };
  }
  return { date };
}

export function parseReportFilters(query) {
  const filters = {};
  if (query.from !== undefined) {
    const parsed = validDate(query.from, "from");
    if (parsed.error) return parsed;
    filters.from = parsed.date;
  }
  if (query.to !== undefined) {
    const parsed = validDate(query.to, "to");
    if (parsed.error) return parsed;
    filters.to = new Date(parsed.date.getTime() + DAY_MS);
  }
  if (filters.from && filters.to && filters.from >= filters.to) {
    return { error: "from cannot be later than to." };
  }
  if (query.departmentId !== undefined && !mongoose.isValidObjectId(query.departmentId)) {
    return { error: "departmentId must be a valid ID." };
  }
  if (query.search !== undefined &&
    (typeof query.search !== "string" || query.search.length > MAX_SEARCH_LENGTH)) {
    return { error: `search must be ${MAX_SEARCH_LENGTH} characters or fewer.` };
  }
  if (query.status !== undefined &&
    (typeof query.status !== "string" || query.status.length > 40)) {
    return { error: "status must be a valid status filter." };
  }
  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 25 : Number(query.limit);
  if (!Number.isInteger(page) || page < 1) return { error: "page must be a positive integer." };
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    return { error: `limit must be an integer from 1 to ${MAX_LIMIT}.` };
  }
  filters.page = page;
  filters.limit = limit;
  filters.skip = (page - 1) * limit;
  filters.search = query.search?.trim() ?? "";
  filters.status = query.status;
  filters.departmentId = query.departmentId;
  return filters;
}

export function csvSafeCell(value) {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (/^\s*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll("\"", "\"\"")}"`;
}

export function toCsv(columns, rows) {
  return [
    columns.map((column) => csvSafeCell(column.label)).join(","),
    ...rows.map((row) => columns.map((column) => csvSafeCell(row[column.key])).join(",")),
  ].join("\r\n");
}

function reportColumns(type) {
  const columns = {
    students: [
      ["studentId", "Student ID"], ["fullName", "Name"], ["email", "Email"],
      ["department", "Department"], ["academicYear", "Academic Year"],
      ["semester", "Semester"], ["section", "Section"], ["enrollmentStatus", "Enrollment Status"],
    ],
    assignments: [
      ["studentId", "Student ID"], ["studentName", "Student"], ["mentorName", "Mentor"],
      ["facultyId", "Faculty ID"], ["department", "Department"], ["assignedAt", "Assigned At"], ["status", "Status"],
    ],
    attendance: [
      ["studentId", "Student ID"], ["studentName", "Student"], ["subjectCode", "Subject"],
      ["department", "Department"], ["conductedSessions", "Conducted"], ["attendedSessions", "Attended"], ["percentage", "Attendance %"],
    ],
    academics: [
      ["studentId", "Student ID"], ["studentName", "Student"], ["subjectCode", "Subject"],
      ["semester", "Semester"], ["internalMarks", "Internal Marks"], ["maximumMarks", "Maximum Marks"],
      ["assignmentsCompleted", "Assignments Completed"], ["assignmentsTotal", "Assignments Total"], ["backlog", "Backlog"],
    ],
    sessions: [
      ["studentName", "Student"], ["mentorName", "Mentor"], ["sessionDate", "Session Date"],
      ["type", "Type"], ["status", "Status"], ["followUpDate", "Follow-up Date"], ["followUpCompleted", "Follow-up Complete"],
    ],
    requests: [
      ["requestId", "Request ID"], ["studentName", "Student"], ["mentorName", "Mentor"],
      ["subject", "Subject"], ["category", "Category"], ["priority", "Priority"], ["status", "Status"], ["createdAt", "Created At"],
    ],
    feedback: [
      ["academicYear", "Academic Year"], ["semester", "Semester"], ["responseCount", "Responses"],
      ["averageRating", "Average Rating"], ["insufficientResponses", "Insufficient Responses"],
    ],
    "support-indicators": [
      ["studentId", "Student ID"], ["studentName", "Student"], ["department", "Department"],
      ["score", "Score"], ["category", "Category"], ["calculatedAt", "Calculated At"], ["ruleVersion", "Rule Version"],
    ],
    departments: [
      ["department", "Department"], ["departmentCode", "Department Code"], ["students", "Students"],
      ["faculty", "Faculty"], ["activeAssignments", "Active Assignments"],
    ],
  };
  return columns[type].map(([key, label]) => ({ key, label }));
}

function roleCanRead(type, role) {
  if (role === "Admin") return true;
  if (role === "Principal") return ["feedback", "support-indicators", "departments", "requests"].includes(type);
  if (role === "HOD") return true;
  if (role === "Faculty/Mentor") return ["students", "assignments", "attendance", "academics", "sessions", "requests", "support-indicators"].includes(type);
  if (role === "Student") return ["students", "assignments", "attendance", "academics", "sessions", "requests", "support-indicators"].includes(type);
  return false;
}

function itemPage(rows, total, filters) {
  return {
    items: rows,
    pagination: {
      page: filters.page,
      limit: filters.limit,
      total,
      pages: Math.ceil(total / filters.limit),
    },
  };
}

function dateQuery(field, filters) {
  const range = {};
  if (filters.from) range.$gte = filters.from;
  if (filters.to) range.$lt = filters.to;
  return Object.keys(range).length ? { [field]: range } : {};
}

async function getScope(user, filters, response) {
  const scope = {};
  if (user.role === "HOD") {
    if (!user.department || !mongoose.isValidObjectId(user.department)) {
      fail(response, 403, "The HOD account must be assigned to a valid department.");
      return null;
    }
    if (filters.departmentId && idOf(filters.departmentId) !== idOf(user.department)) {
      fail(response, 403, "You do not have access to another department.");
      return null;
    }
    scope.departmentId = user.department;
  } else if (user.role === "Faculty/Mentor") {
    if (!user.department) {
      fail(response, 403, "The mentor account must belong to a department.");
      return null;
    }
    if (filters.departmentId && idOf(filters.departmentId) !== idOf(user.department)) {
      fail(response, 403, "You do not have access to another department.");
      return null;
    }
    scope.departmentId = user.department;
    const assignments = await MentorAssignment.find({ mentor: user._id, active: true }).select("student studentProfile");
    scope.studentUserIds = assignments.map((item) => item.student);
    scope.studentProfileIds = assignments.map((item) => item.studentProfile).filter(Boolean);
  } else if (user.role === "Student") {
    if (filters.departmentId && idOf(filters.departmentId) !== idOf(user.department)) {
      fail(response, 403, "You do not have access to another department.");
      return null;
    }
    scope.studentUserIds = [user._id];
    scope.departmentId = user.department ?? null;
  } else if (filters.departmentId) {
    const department = await Department.exists({ _id: filters.departmentId, status: "active" });
    if (!department) {
      fail(response, 404, "Department not found.");
      return null;
    }
    scope.departmentId = filters.departmentId;
  }
  return scope;
}

function profileQuery(scope) {
  const query = { status: "active" };
  if (scope.departmentId) query.department = scope.departmentId;
  if (scope.studentUserIds) query.user = { $in: scope.studentUserIds };
  return query;
}

async function executeReport(type, user, filters, scope) {
  const search = filters.search ? new RegExp(escapeRegex(filters.search), "i") : null;
  const deptFilter = scope.departmentId ? { department: scope.departmentId } : {};
  const activeProfileFilter = profileQuery(scope);
  let rows = [];
  let total = 0;
  let aggregateOnly = false;

  if (type === "students") {
    if (user.role === "Principal") return { error: "Student-level reports are not available to Principals." };
    const query = { ...activeProfileFilter, ...dateQuery("createdAt", filters) };
    if (search) query.$or = [{ studentId: search }, { fullName: search }, { institutionalEmail: search }];
    [total, rows] = await Promise.all([
      Student.countDocuments(query),
      Student.find(query).sort({ fullName: 1 }).skip(filters.skip).limit(filters.limit)
        .populate("user", "name email").populate("department", "name").lean(),
    ]);
    rows = rows.map((item) => ({
      studentId: item.studentId,
      fullName: item.fullName,
      email: item.user?.email ?? item.institutionalEmail,
      department: item.department?.name ?? "",
      academicYear: item.academicYear,
      semester: item.semester,
      section: item.section,
      enrollmentStatus: item.enrollmentStatus,
    }));
  } else if (type === "assignments") {
    if (user.role === "Student") {
      const query = { student: user._id };
      if (scope.departmentId) query.department = scope.departmentId;
      Object.assign(query, dateQuery("assignmentDate", filters));
      total = await MentorAssignment.countDocuments(query);
      rows = await MentorAssignment.find(query).sort({ assignmentDate: -1 }).skip(filters.skip).limit(filters.limit)
        .populate("student", "name").populate("mentor", "name")
        .populate("department", "name").populate("studentProfile", "studentId")
        .populate("facultyProfile", "facultyId").lean();
    } else {
      const query = {
        active: true,
        ...(scope.departmentId ? { department: scope.departmentId } : {}),
        ...dateQuery("assignmentDate", filters),
      };
      if (scope.studentUserIds) query.student = { $in: scope.studentUserIds };
      if (search) {
        const [matchingStudents, matchingFaculty, matchingMentors] = await Promise.all([
          Student.find({
            ...activeProfileFilter,
            $or: [{ studentId: search }, { fullName: search }, { institutionalEmail: search }],
          }).select("_id user"),
          Faculty.find({
            ...(scope.departmentId ? { department: scope.departmentId } : {}),
            status: "active",
            $or: [{ facultyId: search }, { designation: search }],
          }).select("_id user"),
          User.find({
            role: "Faculty/Mentor",
            ...(scope.departmentId ? { department: scope.departmentId } : {}),
            name: search,
          }).select("_id"),
        ]);
        query.$or = [
          { studentProfile: { $in: matchingStudents.map((item) => item._id) } },
          { student: { $in: matchingStudents.map((item) => item.user) } },
          { facultyProfile: { $in: matchingFaculty.map((item) => item._id) } },
          { mentor: { $in: matchingMentors.map((item) => item._id) } },
        ];
        if (scope.studentUserIds) query.student = { $in: scope.studentUserIds };
      }
      total = await MentorAssignment.countDocuments(query);
      rows = await MentorAssignment.find(query).sort({ assignmentDate: -1 }).skip(filters.skip).limit(filters.limit)
        .populate("student", "name").populate("mentor", "name")
        .populate("department", "name").populate("studentProfile", "studentId")
        .populate("facultyProfile", "facultyId").lean();
    }
    rows = rows.map((item) => ({
      studentId: item.studentProfile?.studentId ?? "",
      studentName: item.student?.name ?? "",
      mentorName: item.mentor?.name ?? "",
      facultyId: item.facultyProfile?.facultyId ?? "",
      department: item.department?.name ?? "",
      assignedAt: item.assignmentDate,
      status: item.active ? "active" : item.status,
    }));
  } else if (type === "attendance") {
    if (user.role === "Principal") return { error: "Student-level attendance reports are not available to Principals." };
    const profiles = await Student.find(activeProfileFilter).select("_id studentId fullName department user")
      .populate("department", "name").lean();
    const ids = profiles.map((profile) => profile._id);
    const match = { student: { $in: ids }, ...dateQuery("sessionDate", filters) };
    if (search) {
      const [matchingProfiles, matchingSubjects] = await Promise.all([
        Student.find({
          ...activeProfileFilter,
          $or: [{ studentId: search }, { fullName: search }, { institutionalEmail: search }],
        }).select("_id"),
        Subject.find({ $or: [{ code: search }, { name: search }] }).select("_id"),
      ]);
      match.$or = [
        { student: { $in: matchingProfiles.map((profile) => profile._id) } },
        { subject: { $in: matchingSubjects.map((subject) => subject._id) } },
      ];
    }
    const pipeline = [
      { $match: match },
      { $group: { _id: { student: "$student", subject: "$subject" }, conductedSessions: { $sum: 1 }, attendedSessions: { $sum: { $cond: ["$attended", 1, 0] } } } },
      { $sort: { "_id.student": 1 } },
    ];
    const grouped = await AttendanceRecord.aggregate(pipeline);
    const subjectIds = grouped.map((item) => item._id.subject);
    const subjectRows = subjectIds.length
      ? await Subject.find({ _id: { $in: subjectIds } }).select("code").lean()
      : [];
    const subjectCodes = new Map(subjectRows.map((subject) => [idOf(subject), subject.code]));
    rows = grouped.map((item) => {
      const profile = profiles.find((row) => idOf(row._id) === idOf(item._id.student));
      return {
        studentId: profile?.studentId ?? "",
        studentName: profile?.fullName ?? "",
        subjectCode: subjectCodes.get(idOf(item._id.subject)) ?? idOf(item._id.subject),
        department: profile?.department?.name ?? "",
        conductedSessions: item.conductedSessions,
        attendedSessions: item.attendedSessions,
        percentage: item.conductedSessions
          ? Math.round((item.attendedSessions / item.conductedSessions) * 10000) / 100
          : null,
      };
    });
    total = rows.length;
    rows = rows.slice(filters.skip, filters.skip + filters.limit);
  } else if (type === "academics") {
    if (user.role === "Principal") return { error: "Student-level academic reports are not available to Principals." };
    const profiles = await Student.find(activeProfileFilter).select("_id studentId fullName user")
      .lean();
    const profileIds = profiles.map((item) => item._id);
    const query = { student: { $in: profileIds } };
    if (filters.from || filters.to) query.updatedAt = { ...dateQuery("updatedAt", filters) }.updatedAt;
    if (search) {
      const [matchingProfiles, matchingSubjects] = await Promise.all([
        Student.find({
          ...activeProfileFilter,
          $or: [{ studentId: search }, { fullName: search }, { institutionalEmail: search }],
        }).select("_id"),
        Subject.find({ $or: [{ code: search }, { name: search }] }).select("_id"),
      ]);
      query.$or = [
        { student: { $in: matchingProfiles.map((item) => item._id) } },
        { subject: { $in: matchingSubjects.map((item) => item._id) } },
      ];
    }
    [total, rows] = await Promise.all([
      AcademicRecord.countDocuments(query),
      AcademicRecord.find(query).sort({ updatedAt: -1 }).skip(filters.skip).limit(filters.limit)
        .populate("student", "studentId fullName").populate("subject", "code name").lean(),
    ]);
    rows = rows.map((item) => ({
      studentId: item.student?.studentId ?? "",
      studentName: item.student?.fullName ?? "",
      subjectCode: item.subject?.code ?? "",
      semester: item.semester,
      internalMarks: item.internalMarks ?? null,
      maximumMarks: item.maxMarks ?? null,
      assignmentsCompleted: item.assignmentsCompleted ?? null,
      assignmentsTotal: item.assignmentsTotal ?? null,
      backlog: item.backlog ?? null,
    }));
  } else if (type === "sessions") {
    if (user.role === "Principal") return { error: "Individual session reports are not available to Principals." };
    const query = { ...deptFilter, ...dateQuery("sessionDate", filters) };
    if (scope.studentUserIds) {
      if (user.role === "Faculty/Mentor") query.mentor = user._id;
      query.student = { $in: scope.studentUserIds };
    } else if (user.role === "Student") {
      query.student = user._id;
    }
    if (search) {
      const matchingUsers = await User.find({
        role: { $in: ["Student", "Faculty/Mentor"] },
        ...(scope.departmentId ? { department: scope.departmentId } : {}),
        name: search,
      }).select("_id");
      const matchingIds = matchingUsers.map((item) => item._id);
      query.$or = [
        { type: search },
        { status: search },
        { student: { $in: matchingIds } },
        { mentor: { $in: matchingIds } },
      ];
    }
    [total, rows] = await Promise.all([
      MentoringSession.countDocuments(query),
      MentoringSession.find(query).sort({ sessionDate: -1 }).skip(filters.skip).limit(filters.limit)
        .populate("student", "name").populate("mentor", "name").lean(),
    ]);
    rows = rows.map((item) => ({
      studentName: item.student?.name ?? "",
      mentorName: item.mentor?.name ?? "",
      sessionDate: item.sessionDate,
      type: item.type,
      status: item.status,
      followUpDate: item.followUpDate,
      followUpCompleted: item.followUpCompleted,
    }));
  } else if (type === "requests") {
    const query = { ...deptFilter, ...dateQuery("createdAt", filters) };
    if (filters.status) query.status = filters.status;
    if (scope.studentUserIds) {
      if (user.role === "Student") query.student = user._id;
      else if (user.role === "Faculty/Mentor") query.assignedMentor = user._id;
    }
    if (user.role === "Principal") {
      aggregateOnly = true;
      const grouped = await StudentRequest.aggregate([
        { $match: query },
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]);
      rows = grouped.map((item) => ({ status: item._id, count: item.count }));
      total = rows.length;
      return { rows: rows.slice(filters.skip, filters.skip + filters.limit), total, aggregateOnly };
    }
    if (search) {
      const matchingUsers = user.role === "Principal"
        ? []
        : await User.find({
            role: { $in: ["Student", "Faculty/Mentor"] },
            ...(scope.departmentId ? { department: scope.departmentId } : {}),
            name: search,
          }).select("_id");
      const matchingIds = matchingUsers.map((item) => item._id);
      query.$or = [
        { subject: search },
        { category: search },
        { status: search },
        { student: { $in: matchingIds } },
        { assignedMentor: { $in: matchingIds } },
      ];
    }
    [total, rows] = await Promise.all([
      StudentRequest.countDocuments(query),
      StudentRequest.find(query).sort({ createdAt: -1 }).skip(filters.skip).limit(filters.limit)
        .populate("student", "name").populate("assignedMentor", "name").lean(),
    ]);
    rows = rows.map((item) => ({
      requestId: item.requestId,
      studentName: item.student?.name ?? "",
      mentorName: item.assignedMentor?.name ?? "",
      subject: item.subject,
      category: item.category,
      priority: item.priority,
      status: item.status,
      createdAt: item.createdAt,
    }));
  } else if (type === "feedback") {
    const query = { ...(scope.departmentId ? { department: scope.departmentId } : {}), ...dateQuery("submittedAt", filters) };
    if (search) query.$or = [{ academicYear: search }, { semester: search }];
    if (user.role === "Faculty/Mentor") query.mentor = user._id;
    const items = await Feedback.find(query)
      .select("ratings academicYear semester submittedAt +department +mentor")
      .populate("department", "name").populate("mentor", "name").lean();
    const analytics = buildFeedbackAnalytics(items, minimumFeedbackResponses());
    const trendRows = analytics.ratingTrends.map((row) => ({
      academicYear: row.academicYear,
      semester: row.semester,
      responseCount: row.responseCount,
      averageRating: row.averageRating,
      insufficientResponses: false,
    }));
    rows = trendRows;
    total = rows.length;
    return {
      rows: rows.slice(filters.skip, filters.skip + filters.limit),
      total,
      analytics,
      aggregateOnly: true,
    };
  } else if (type === "support-indicators") {
    if (user.role === "Principal") aggregateOnly = true;
    const query = { status: "available" };
    if (scope.studentProfileIds) {
      query.student = { $in: scope.studentProfileIds };
    } else if (scope.studentUserIds) {
      const profiles = await Student.find({ user: { $in: scope.studentUserIds } }).select("_id");
      query.student = { $in: profiles.map((item) => item._id) };
    }
    if (scope.departmentId) {
      const profiles = await Student.find({ department: scope.departmentId }).select("_id");
      query.student = { $in: profiles.map((item) => item._id) };
    }
    if (filters.from || filters.to) query.calculatedAt = { ...dateQuery("calculatedAt", filters) }.calculatedAt;
    if (search && !aggregateOnly) {
      const matchingProfiles = await Student.find({
        ...activeProfileFilter,
        $or: [{ studentId: search }, { fullName: search }, { institutionalEmail: search }],
      }).select("_id");
      query.student = { $in: matchingProfiles.map((profile) => profile._id) };
    }
    if (aggregateOnly) {
      const grouped = await SupportRiskAssessment.aggregate([
        { $match: query },
        { $group: { _id: "$category", count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]);
      rows = grouped.map((item) => ({ category: item._id, count: item.count }));
      total = rows.length;
      return { rows: rows.slice(filters.skip, filters.skip + filters.limit), total, aggregateOnly };
    }
    [total, rows] = await Promise.all([
      SupportRiskAssessment.countDocuments(query),
      SupportRiskAssessment.find(query).sort({ score: -1 }).skip(filters.skip).limit(filters.limit)
        .populate("student", "studentId fullName department").lean(),
    ]);
    rows = rows.map((item) => ({
      studentId: item.student?.studentId ?? "",
      studentName: item.student?.fullName ?? "",
      department: idOf(item.student?.department),
      score: item.score,
      category: item.category,
      calculatedAt: item.calculatedAt,
      ruleVersion: item.ruleVersion,
    }));
  } else if (type === "departments") {
    const departments = await Department.find({
      status: "active",
      ...dateQuery("createdAt", filters),
      ...(scope.departmentId ? { _id: scope.departmentId } : {}),
      ...(search ? { $or: [{ name: search }, { code: search }] } : {}),
    }).sort({ name: 1 }).skip(filters.skip).limit(filters.limit).lean();
    const query = {
      status: "active",
      ...dateQuery("createdAt", filters),
      ...(scope.departmentId ? { _id: scope.departmentId } : {}),
      ...(search ? { $or: [{ name: search }, { code: search }] } : {}),
    };
    total = await Department.countDocuments(query);
    rows = await Promise.all(departments.map(async (department) => {
      const [students, faculty, activeAssignments] = await Promise.all([
        Student.countDocuments({ department: department._id, status: "active" }),
        Faculty.countDocuments({ department: department._id, status: "active" }),
        MentorAssignment.countDocuments({ department: department._id, active: true }),
      ]);
      return {
        department: department.name,
        departmentCode: department.code,
        students,
        faculty,
        activeAssignments,
      };
    }));
  }

  return { rows, total, aggregateOnly };
}

router.use((request, response, next) => {
  const isReportsPath = request.path.startsWith("/reports/");
  const isAuditPath = request.path.startsWith("/admin/audit-logs");
  if (!isReportsPath && !isAuditPath) return next();
  return requireAuth(request, response, next);
});

router.get("/reports/types", (request, response) => {
  response.json({
    reports: reportNames,
    available: reportNames.filter((type) => roleCanRead(type, request.authUser.role)),
  });
});

router.get("/reports/:type", async (request, response) => {
  const { type } = request.params;
  if (!reportNames.includes(type)) return fail(response, 404, "Report type not found.");
  if (!roleCanRead(type, request.authUser.role)) return fail(response, 403, "You do not have permission to access this report.");
  if (request.query.format !== undefined && !["csv", "json"].includes(request.query.format)) {
    return fail(response, 400, "format must be csv or json.");
  }
  const filters = parseReportFilters(request.query);
  if (filters.error) return fail(response, 400, filters.error);
  if (filters.status && (type !== "requests" || !STUDENT_REQUEST_STATUSES.includes(filters.status))) {
    return fail(response, 400, "status is supported only for requests and must be a valid request status.");
  }
  const scope = await getScope(request.authUser, filters, response);
  if (!scope) return;
  if (request.authUser.role === "Principal" && filters.departmentId && !["feedback", "support-indicators", "departments"].includes(type)) {
    return fail(response, 403, "Principal access is limited to aggregate reports.");
  }
  const result = await executeReport(type, request.authUser, filters, scope);
  if (result.error) return fail(response, 403, result.error);
  const columns = reportColumns(type);
  if (["students", "assignments", "attendance", "academics", "sessions", "requests", "support-indicators"].includes(type)) {
    await AuditLog.create({
      actor: request.authUser._id,
      action: "report.sensitive_access",
      entityType: "Report",
      entityId: type,
      summary: `Accessed ${type} report.`,
      metadata: {
        departmentId: scope.departmentId ? idOf(scope.departmentId) : null,
        resultCount: result.total,
      },
    });
  }
  if (request.query.format === "csv") {
    response.type("text/csv").attachment(`${type}-report-${new Date().toISOString().slice(0, 10)}.csv`);
    return response.send(toCsv(columns, result.rows));
  }
  return response.json({
    reportType: type,
    columns,
    ...itemPage(result.rows, result.total, filters),
    ...(result.aggregateOnly ? { aggregateOnly: true } : {}),
    ...(result.analytics ? { analytics: result.analytics } : {}),
  });
});

router.get("/admin/audit-logs", requireRole("Admin", "Principal"), async (request, response) => {
  const filters = parseReportFilters(request.query);
  if (filters.error) return fail(response, 400, filters.error);
  const query = {};
  if (filters.from || filters.to) query.createdAt = { ...dateQuery("createdAt", filters) }.createdAt;
  if (filters.search) {
    const search = new RegExp(escapeRegex(filters.search), "i");
    query.$or = [{ action: search }, { entityType: search }, { entityId: search }, { summary: search }];
  }
  const [total, events] = await Promise.all([
    AuditLog.countDocuments(query),
    AuditLog.find(query).sort({ createdAt: -1 }).skip(filters.skip).limit(filters.limit)
      .populate("actor", "name role").lean(),
  ]);
  return response.json({
    ...itemPage(events.map((event) => ({
      id: idOf(event),
      actor: event.actor ? { name: event.actor.name, role: event.actor.role } : null,
      action: event.action,
      entityType: event.entityType,
      entityId: event.entityId,
      summary: event.summary,
      metadata: event.metadata ?? {},
      timestamp: event.createdAt,
    })), total, filters),
  });
});

router.use((request, response, next) => {
  if (!request.path.startsWith("/admin/audit-logs") || ["GET", "HEAD", "OPTIONS"].includes(request.method)) return next();
  return requireCsrf(request, response, next);
});

export default router;
