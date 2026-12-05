import { Router } from "express";
import mongoose from "mongoose";
import AcademicRecord from "../models/AcademicRecord.js";
import AcademicSettings from "../models/AcademicSettings.js";
import AttendanceRecord from "../models/AttendanceRecord.js";
import AuditLog from "../models/AuditLog.js";
import Department from "../models/Department.js";
import Faculty from "../models/Faculty.js";
import Feedback from "../models/Feedback.js";
import MentorAssignment from "../models/MentorAssignment.js";
import MentoringSession from "../models/MentoringSession.js";
import SemesterResult from "../models/SemesterResult.js";
import Student from "../models/Student.js";
import StudentAcademicSummary from "../models/StudentAcademicSummary.js";
import StudentRequest from "../models/StudentRequest.js";
import Subject from "../models/Subject.js";
import SupportRiskAssessment from "../models/SupportRiskAssessment.js";
import User from "../models/User.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { minimumFeedbackResponses } from "./feedback.js";

const router = Router();
const DAY_MS = 24 * 60 * 60 * 1000;

function fail(response, status, message) {
  response.status(status).json({ status: "error", message });
}

function idOf(value) {
  return value?._id?.toString?.() ?? value?.toString?.() ?? null;
}

function parseDate(value, label) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return { error: `${label} must use YYYY-MM-DD format.` };
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    return { error: `${label} must be a valid calendar date.` };
  }
  return { date };
}

export function parseDashboardFilters(query, now = new Date()) {
  const endDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const fromDate = new Date(endDate.getTime() - 29 * DAY_MS);
  const fromResult = query.from === undefined
    ? { date: fromDate }
    : parseDate(query.from, "from");
  if (fromResult.error) return { error: fromResult.error };
  const toResult = query.to === undefined
    ? { date: endDate }
    : parseDate(query.to, "to");
  if (toResult.error) return { error: toResult.error };
  if (fromResult.date > toResult.date) {
    return { error: "from cannot be later than to." };
  }
  return {
    from: fromResult.date,
    toExclusive: new Date(toResult.date.getTime() + DAY_MS),
    fromDate: fromResult.date.toISOString().slice(0, 10),
    toDate: toResult.date.toISOString().slice(0, 10),
  };
}

function dateMatch(field, filters) {
  return { [field]: { $gte: filters.from, $lt: filters.toExclusive } };
}

function groupByDepartment(rows, key = "_id") {
  return new Map(rows.map((row) => [idOf(row[key]), row]));
}

function resultOrEmpty(map, departmentId) {
  return map.get(idOf(departmentId)) ?? {};
}

function aggregatePercent(attended, total) {
  return total > 0 ? Math.round((attended / total) * 10000) / 100 : null;
}

function feedbackAveragePipeline(match) {
  return [
    { $match: match },
    {
      $project: {
        department: 1,
        submittedAt: 1,
        academicYear: 1,
        semester: 1,
        overall: {
          $avg: [
            "$ratings.communication",
            "$ratings.mentorAvailability",
            "$ratings.academicGuidance",
            "$ratings.concernResolution",
          ],
        },
      },
    },
  ];
}

export async function collectLeadershipDashboard(departments, filters, { includeMentorDetails = false } = {}) {
  const departmentIds = departments.map((department) => department._id);
  const studentFilter = { department: { $in: departmentIds }, status: "active" };
  const students = await Student.find(studentFilter).select("_id department").lean();
  const [facultyCounts, assignments, requestRows, sessionRows, sessionTrends, overdueCounts, attendanceRows, attendanceTrends, riskRows, feedbackRows, feedbackPeriodRows] = await Promise.all([
    Faculty.aggregate([
      { $match: { department: { $in: departmentIds }, status: "active" } },
      { $group: { _id: "$department", count: { $sum: 1 } } },
    ]),
    MentorAssignment.aggregate([
      { $match: { department: { $in: departmentIds }, active: true } },
      { $group: { _id: "$department", count: { $sum: 1 }, mentors: { $push: "$mentor" } } },
    ]),
    StudentRequest.aggregate([
      { $match: { department: { $in: departmentIds }, ...dateMatch("createdAt", filters) } },
      { $group: { _id: { department: "$department", status: "$status" }, count: { $sum: 1 } } },
    ]),
    MentoringSession.aggregate([
      { $match: { department: { $in: departmentIds }, ...dateMatch("sessionDate", filters) } },
      { $group: { _id: { department: "$department", status: "$status" }, count: { $sum: 1 } } },
    ]),
    MentoringSession.aggregate([
      { $match: { department: { $in: departmentIds }, ...dateMatch("sessionDate", filters) } },
      {
        $group: {
          _id: {
            department: "$department",
            date: { $dateToString: { format: "%Y-%m-%d", date: "$sessionDate" } },
          },
          total: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ["$status", "Completed"] }, 1, 0] } },
        },
      },
      { $sort: { "_id.date": 1 } },
    ]),
    MentoringSession.aggregate([
      {
        $match: {
          department: { $in: departmentIds },
          followUpDate: { $lt: new Date() },
          followUpCompleted: false,
          status: { $ne: "Cancelled" },
        },
      },
      { $group: { _id: "$department", count: { $sum: 1 } } },
    ]),
    AttendanceRecord.aggregate([
      { $match: { student: { $in: students.map((student) => student._id) }, ...dateMatch("sessionDate", filters) } },
      {
        $group: {
          _id: "$student",
          conducted: { $sum: 1 },
          attended: { $sum: { $cond: ["$attended", 1, 0] } },
        },
      },
    ]),
    AttendanceRecord.aggregate([
      { $match: { student: { $in: students.map((student) => student._id) }, ...dateMatch("sessionDate", filters) } },
      {
        $group: {
          _id: {
            student: "$student",
            date: { $dateToString: { format: "%Y-%m-%d", date: "$sessionDate" } },
          },
          conducted: { $sum: 1 },
          attended: { $sum: { $cond: ["$attended", 1, 0] } },
        },
      },
      { $sort: { "_id.date": 1 } },
    ]),
    SupportRiskAssessment.aggregate([
      { $match: { student: { $in: students.map((student) => student._id) } } },
      { $group: { _id: { student: "$student", category: "$category", status: "$status" } } },
    ]),
    Feedback.aggregate(feedbackAveragePipeline({
      department: { $in: departmentIds },
      ...dateMatch("submittedAt", filters),
    }).concat([
      { $group: { _id: "$department", responseCount: { $sum: 1 }, ratingTotal: { $sum: "$overall" } } },
    ])),
    Feedback.aggregate(feedbackAveragePipeline({
      department: { $in: departmentIds },
      ...dateMatch("submittedAt", filters),
    }).concat([
      {
        $group: {
          _id: {
            department: "$department",
            academicYear: "$academicYear",
            semester: "$semester",
          },
          responseCount: { $sum: 1 },
          ratingTotal: { $sum: "$overall" },
        },
      },
    ])),
  ]);

  const profilesById = new Map(students.map((student) => [idOf(student._id), idOf(student.department)]));
  const attendanceByDepartment = new Map();
  for (const row of attendanceRows) {
    const departmentId = profilesById.get(idOf(row._id));
    if (!departmentId) continue;
    const current = attendanceByDepartment.get(departmentId) ?? { conducted: 0, attended: 0 };
    current.conducted += row.conducted;
    current.attended += row.attended;
    attendanceByDepartment.set(departmentId, current);
  }
  const attendanceTrendByDepartment = new Map();
  for (const row of attendanceTrends) {
    const departmentId = profilesById.get(idOf(row._id.student));
    if (!departmentId) continue;
    const key = `${departmentId}:${row._id.date}`;
    const current = attendanceTrendByDepartment.get(key) ?? {
      departmentId,
      date: row._id.date,
      conducted: 0,
      attended: 0,
    };
    current.conducted += row.conducted;
    current.attended += row.attended;
    attendanceTrendByDepartment.set(key, current);
  }

  const riskByDepartment = new Map();
  for (const row of riskRows) {
    const studentId = idOf(row._id.student);
    const departmentId = profilesById.get(studentId);
    if (!departmentId) continue;
    const current = riskByDepartment.get(departmentId) ?? { requiringSupport: 0, assessed: new Set() };
    if (row._id.status === "available") {
      current.assessed.add(studentId);
      if (["High Support Need", "Very High Support Need"].includes(row._id.category)) {
        current.requiringSupport += 1;
      }
    }
    riskByDepartment.set(departmentId, current);
  }

  const facultyByDepartment = groupByDepartment(facultyCounts);
  const assignmentByDepartment = groupByDepartment(assignments);
  const overdueByDepartment = groupByDepartment(overdueCounts);
  const feedbackByDepartment = groupByDepartment(feedbackRows);
  const minimumResponses = minimumFeedbackResponses();
  const departmentSummaries = departments.map((department) => {
    const departmentId = idOf(department._id);
    const profileIds = students
      .filter((student) => idOf(student.department) === departmentId)
      .map((student) => idOf(student._id));
    const scopedRequestRows = requestRows.filter((row) => idOf(row._id.department) === departmentId);
    const scopedSessionRows = sessionRows.filter((row) => idOf(row._id.department) === departmentId);
    const scopedSessionTrends = sessionTrends
      .filter((row) => idOf(row._id.department) === departmentId)
      .map((row) => ({
        date: row._id.date,
        total: row.total,
        completed: row.completed,
      }));
    const attendance = attendanceByDepartment.get(departmentId) ?? { conducted: 0, attended: 0 };
    const risk = riskByDepartment.get(departmentId) ?? { requiringSupport: 0, assessed: new Set() };
    const requestsByStatus = Object.fromEntries(
      scopedRequestRows.map((row) => [row._id.status, row.count]),
    );
    const sessionsByStatus = Object.fromEntries(
      scopedSessionRows.map((row) => [row._id.status, row.count]),
    );
    const totalSessions = Object.values(sessionsByStatus).reduce((sum, count) => sum + count, 0);
    const feedback = resultOrEmpty(feedbackByDepartment, department._id);
    const responseCount = feedback.responseCount ?? 0;
    const summary = {
      departmentId,
      departmentName: department.name,
      totals: {
        students: profileIds.length,
        faculty: resultOrEmpty(facultyByDepartment, department._id).count ?? 0,
        activeMentorAssignments: resultOrEmpty(assignmentByDepartment, department._id).count ?? 0,
      },
      support: {
        requiringAcademicSupport: risk.requiringSupport,
        insufficientRiskData: Math.max(0, profileIds.length - risk.assessed.size),
      },
      requests: {
        open: requestsByStatus.Open ?? 0,
        unresolved: (requestsByStatus.Open ?? 0) + (requestsByStatus["In Progress"] ?? 0),
        byStatus: requestsByStatus,
      },
      overdueFollowUps: resultOrEmpty(overdueByDepartment, department._id).count ?? 0,
      mentoring: {
        total: totalSessions,
        completed: sessionsByStatus.Completed ?? 0,
        completionRate: totalSessions > 0
          ? Math.round(((sessionsByStatus.Completed ?? 0) / totalSessions) * 10000) / 100
          : null,
        byStatus: sessionsByStatus,
        trends: scopedSessionTrends,
      },
      attendance: {
        conductedSessions: attendance.conducted,
        attendedSessions: attendance.attended,
        percentage: aggregatePercent(attendance.attended, attendance.conducted),
        trends: [...attendanceTrendByDepartment.values()]
          .filter((row) => row.departmentId === departmentId)
          .map(({ date, conducted, attended }) => ({
            date,
            conducted,
            attended,
            percentage: aggregatePercent(attended, conducted),
          }))
          .sort((left, right) => left.date.localeCompare(right.date)),
      },
      feedback: {
        responseCount,
        minimumResponses,
        insufficientResponses: responseCount < minimumResponses,
        averageRating: responseCount >= minimumResponses
          ? Math.round((feedback.ratingTotal / responseCount) * 100) / 100
          : null,
        trends: feedbackPeriodRows
          .filter((row) => idOf(row._id.department) === departmentId && row.responseCount >= minimumResponses)
          .map((row) => ({
            academicYear: row._id.academicYear,
            semester: row._id.semester,
            responseCount: row.responseCount,
            averageRating: Math.round((row.ratingTotal / row.responseCount) * 100) / 100,
          })),
        withheldPeriodGroups: feedbackPeriodRows.filter(
          (row) => idOf(row._id.department) === departmentId && row.responseCount < minimumResponses,
        ).length,
      },
    };
    return summary;
  });

  const overall = departmentSummaries.reduce((result, department) => {
    for (const key of ["students", "faculty", "activeMentorAssignments"]) {
      result.totals[key] += department.totals[key];
    }
    for (const key of ["requiringAcademicSupport", "insufficientRiskData"]) {
      result.support[key] += department.support[key];
    }
    result.requests.open += department.requests.open;
    result.requests.unresolved += department.requests.unresolved;
    result.overdueFollowUps += department.overdueFollowUps;
    result.mentoring.total += department.mentoring.total;
    result.mentoring.completed += department.mentoring.completed;
    result.attendance.conductedSessions += department.attendance.conductedSessions;
    result.attendance.attendedSessions += department.attendance.attendedSessions;
    result.feedback.responseCount += department.feedback.responseCount;
    result.feedback.ratingTotal += (
      resultOrEmpty(feedbackByDepartment, department.departmentId).ratingTotal ?? 0
    );
    return result;
  }, {
    totals: { students: 0, faculty: 0, activeMentorAssignments: 0, departments: departments.length },
    support: { requiringAcademicSupport: 0, insufficientRiskData: 0 },
    requests: { open: 0, unresolved: 0 },
    overdueFollowUps: 0,
    mentoring: { total: 0, completed: 0, completionRate: null },
    attendance: { conductedSessions: 0, attendedSessions: 0, percentage: null },
    feedback: {
      responseCount: 0,
      ratingTotal: 0,
      minimumResponses,
      averageRating: null,
      insufficientResponses: true,
    },
  });
  overall.mentoring.completionRate = overall.mentoring.total > 0
    ? Math.round((overall.mentoring.completed / overall.mentoring.total) * 10000) / 100
    : null;
  overall.attendance.percentage = aggregatePercent(
    overall.attendance.attendedSessions,
    overall.attendance.conductedSessions,
  );
  overall.feedback.insufficientResponses = overall.feedback.responseCount < minimumResponses;
  overall.feedback.averageRating = overall.feedback.insufficientResponses
    ? null
    : Math.round((overall.feedback.ratingTotal / overall.feedback.responseCount) * 100) / 100;
  delete overall.feedback.ratingTotal;

  let mentorWorkload = [];
  let recentMentorActivity = [];
  let overdueFollowUps = [];
  if (includeMentorDetails && departments.length === 1) {
    const departmentId = departments[0]._id;
    const activeAssignmentCounts = new Map(
      (resultOrEmpty(assignmentByDepartment, departmentId).mentors ?? [])
        .reduce((counts, mentorId) => {
          const key = idOf(mentorId);
          counts.set(key, (counts.get(key) ?? 0) + 1);
          return counts;
        }, new Map()),
    );
    const facultyProfiles = await Faculty.find({ department: departmentId, status: "active" })
      .select("user facultyId designation assignedMenteeCount maxMenteeCapacity")
      .lean();
    const mentorIds = facultyProfiles.map((facultyProfile) => facultyProfile.user);
    const [mentorUsers, mentorSessions, overdueSessions] = await Promise.all([
      User.find({ _id: { $in: mentorIds }, role: "Faculty/Mentor", status: "active" })
        .select("name")
        .lean(),
      MentoringSession.aggregate([
        {
          $match: {
            department: departmentId,
            mentor: { $in: mentorIds },
            ...dateMatch("sessionDate", filters),
          },
        },
        {
          $group: {
            _id: "$mentor",
            totalSessions: { $sum: 1 },
            completedSessions: { $sum: { $cond: [{ $eq: ["$status", "Completed"] }, 1, 0] } },
            lastActivityAt: { $max: "$sessionDate" },
          },
        },
      ]),
      MentoringSession.aggregate([
        {
          $match: {
            department: departmentId,
            followUpDate: { $lt: new Date() },
            followUpCompleted: false,
            status: { $ne: "Cancelled" },
          },
        },
        { $project: { student: 1, mentor: 1, followUpDate: 1, type: 1 } },
        { $sort: { followUpDate: 1 } },
        { $limit: 50 },
      ]),
    ]);
    const followUpUserIds = overdueSessions.flatMap((session) => [session.student, session.mentor]);
    const followUpUsers = followUpUserIds.length
      ? await User.find({ _id: { $in: followUpUserIds } }).select("name").lean()
      : [];
    const userNames = new Map(
      [...mentorUsers, ...followUpUsers].map((person) => [idOf(person._id), person.name]),
    );
    const sessionsByMentor = new Map(mentorSessions.map((item) => [idOf(item._id), item]));
    mentorWorkload = facultyProfiles.map((facultyProfile) => {
      const session = sessionsByMentor.get(idOf(facultyProfile.user)) ?? {};
      return {
        mentorId: idOf(facultyProfile.user),
        mentorName: userNames.get(idOf(facultyProfile.user)) ?? "Faculty mentor",
        facultyId: facultyProfile.facultyId,
        designation: facultyProfile.designation,
        activeMentees: activeAssignmentCounts.get(idOf(facultyProfile.user)) ?? 0,
        maximumMentees: facultyProfile.maxMenteeCapacity,
        sessions: session.totalSessions ?? 0,
        completedSessions: session.completedSessions ?? 0,
        lastActivityAt: session.lastActivityAt ?? null,
      };
    });
    recentMentorActivity = mentorWorkload
      .filter((mentor) => mentor.lastActivityAt)
      .sort((left, right) => new Date(right.lastActivityAt) - new Date(left.lastActivityAt))
      .slice(0, 8)
      .map(({ mentorId: _mentorId, ...mentor }) => mentor);
    overdueFollowUps = overdueSessions.map((session) => ({
      studentName: userNames.get(idOf(session.student)) ?? "Student",
      mentorName: userNames.get(idOf(session.mentor)) ?? "Faculty mentor",
      type: session.type,
      followUpDate: session.followUpDate,
    }));
  }

  return {
    filters: { from: filters.fromDate, to: new Date(filters.toExclusive.getTime() - DAY_MS).toISOString().slice(0, 10) },
    overall,
    departmentSummaries,
    ...(includeMentorDetails ? { mentorWorkload, recentMentorActivity, overdueFollowUps } : {}),
  };
}

async function getAuthorizedDepartments(request, response) {
  const user = request.authUser;
  if (user.role === "HOD") {
    if (!user.department || !mongoose.isValidObjectId(user.department)) {
      fail(response, 403, "The HOD account must be assigned to a valid department.");
      return null;
    }
    if (request.query.departmentId !== undefined &&
      (!mongoose.isValidObjectId(request.query.departmentId) ||
        idOf(request.query.departmentId) !== idOf(user.department))) {
      fail(response, 403, "You do not have access to another department.");
      return null;
    }
    const department = await Department.findOne({ _id: user.department, status: "active" })
      .select("name code");
    if (!department) {
      fail(response, 404, "Department not found.");
      return null;
    }
    return [department];
  }
  if (request.query.departmentId !== undefined && !mongoose.isValidObjectId(request.query.departmentId)) {
    fail(response, 400, "departmentId must be a valid ID.");
    return null;
  }
  const filter = { status: "active" };
  if (request.query.departmentId) filter._id = request.query.departmentId;
  const departments = await Department.find(filter).select("name code").sort({ name: 1 }).lean();
  if (request.query.departmentId && departments.length === 0) {
    fail(response, 404, "Department not found.");
    return null;
  }
  return departments;
}

function toCsvCell(value) {
  const text = value == null ? "" : String(value);
  return `"${text.replaceAll("\"", "\"\"")}"`;
}

function dashboardCsv(dashboard) {
  const rows = [
    ["Department", "Students", "Faculty", "Active Mentor Assignments", "Students Requiring Support", "Open Requests", "Unresolved Requests", "Overdue Follow-ups", "Mentoring Sessions", "Completed Sessions", "Completion Rate %", "Attendance Sessions", "Attendance %", "Feedback Responses", "Feedback Average"],
    ...dashboard.departmentSummaries.map((department) => [
      department.departmentName,
      department.totals.students,
      department.totals.faculty,
      department.totals.activeMentorAssignments,
      department.support.requiringAcademicSupport,
      department.requests.open,
      department.requests.unresolved,
      department.overdueFollowUps,
      department.mentoring.total,
      department.mentoring.completed,
      department.mentoring.completionRate,
      department.attendance.conductedSessions,
      department.attendance.percentage,
      department.feedback.responseCount,
      department.feedback.averageRating,
    ]),
  ];
  return rows.map((row) => row.map(toCsvCell).join(",")).join("\r\n");
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function validateHodMonitoringQuery(query) {
  const allowed = new Set([
    "from", "to", "departmentId", "search", "academicYear", "section", "mentorId",
    "supportStatus", "page", "pageSize", "sortBy", "sortOrder",
  ]);
  const unsupported = Object.keys(query).find((field) => !allowed.has(field));
  if (unsupported) return { error: `Unsupported department monitoring filter: ${unsupported}.` };
  if (query.search !== undefined &&
    (typeof query.search !== "string" || query.search.length > 100)) {
    return { error: "search must be 100 characters or fewer." };
  }
  if (query.academicYear !== undefined &&
    (!/^\d+$/.test(query.academicYear) ||
      Number(query.academicYear) < 1 ||
      Number(query.academicYear) > 10)) {
    return { error: "academicYear must be an integer from 1 to 10." };
  }
  if (query.section !== undefined &&
    (typeof query.section !== "string" || !query.section.trim() || query.section.length > 40)) {
    return { error: "section must contain 1 to 40 characters." };
  }
  if (query.mentorId !== undefined && !mongoose.isValidObjectId(query.mentorId)) {
    return { error: "mentorId must be a valid ID." };
  }
  const supportStatuses = new Set([
    "requiring_support", "low", "moderate", "high", "very_high", "insufficient", "not_assessed",
  ]);
  if (query.supportStatus !== undefined && !supportStatuses.has(query.supportStatus)) {
    return { error: "supportStatus is not supported." };
  }
  const page = query.page === undefined ? 1 : Number(query.page);
  const pageSize = query.pageSize === undefined ? 20 : Number(query.pageSize);
  if (!Number.isInteger(page) || page < 1 || page > 100000) {
    return { error: "page must be a positive integer." };
  }
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    return { error: "pageSize must be an integer between 1 and 100." };
  }
  const sortBy = query.sortBy ?? "fullName";
  if (!["fullName", "studentId", "academicYear", "section"].includes(sortBy)) {
    return { error: "sortBy must be fullName, studentId, academicYear, or section." };
  }
  const sortOrder = query.sortOrder ?? "asc";
  if (!["asc", "desc"].includes(sortOrder)) {
    return { error: "sortOrder must be asc or desc." };
  }
  return {
    page,
    pageSize,
    sortBy,
    sortOrder,
    ...(query.search !== undefined ? { search: query.search.trim() } : {}),
    ...(query.academicYear !== undefined ? { academicYear: Number(query.academicYear) } : {}),
    ...(query.section !== undefined ? { section: query.section.trim() } : {}),
    ...(query.mentorId !== undefined ? { mentorId: query.mentorId } : {}),
    ...(query.supportStatus !== undefined ? { supportStatus: query.supportStatus } : {}),
  };
}

function roundedAverage(values) {
  const usable = values.filter((value) => typeof value === "number" && Number.isFinite(value));
  return usable.length
    ? Math.round((usable.reduce((total, value) => total + value, 0) / usable.length) * 100) / 100
    : null;
}

function attendancePercentage(attended, conducted) {
  return conducted > 0 ? Math.round((attended / conducted) * 10000) / 100 : null;
}

export async function collectHodMonitoring(department, filters, query) {
  const departmentId = department._id;
  const activeProfileFilter = { department: departmentId, status: "active" };
  const profiles = await Student.find(activeProfileFilter)
    .select("_id user studentId fullName institutionalEmail academicYear semester section enrollmentStatus")
    .lean();
  const profileIds = profiles.map((student) => student._id);
  const userIds = profiles.map((student) => student.user);
  const profileById = new Map(profiles.map((student) => [idOf(student._id), student]));
  const settingsRequest = AcademicSettings.findOne()
    .sort({ updatedAt: -1 })
    .select("minimumAttendancePercentage")
    .lean();
  const [accounts, faculties, assignments, riskRows, academicSummaries, academicRecords, semesterResults,
    attendanceRows, subjectAttendanceRows, sessionRows, mentorSessionRows, studentSessionRows, requestRows, mentorRequestRows,
    yearStrengthRows] = await Promise.all([
    userIds.length
      ? User.find({ _id: { $in: userIds }, role: "Student" }).select("_id status").lean()
      : [],
    Faculty.find({ department: departmentId, status: "active" })
      .select("_id user facultyId designation assignedMenteeCount maxMenteeCapacity")
      .lean(),
    MentorAssignment.find({ department: departmentId, active: true })
      .select("mentor student studentProfile facultyProfile")
      .lean(),
    profileIds.length
      ? SupportRiskAssessment.find({ student: { $in: profileIds } })
        .select("student category status score calculatedAt")
        .sort({ calculatedAt: 1, updatedAt: 1 })
        .lean()
      : [],
    profileIds.length
      ? StudentAcademicSummary.find({ student: { $in: profileIds } })
        .select("student backlogCount")
        .lean()
      : [],
    profileIds.length
      ? AcademicRecord.find({ student: { $in: profileIds } })
        .select("student subject semester internalMarks maxMarks backlog assignmentsCompleted assignmentsTotal")
        .lean()
      : [],
    profileIds.length
      ? SemesterResult.find({ student: { $in: profileIds } })
        .select("student academicYear semester percentage sgpa cgpa result")
        .sort({ academicYear: -1, semester: -1, updatedAt: -1 })
        .lean()
      : [],
    profileIds.length
      ? AttendanceRecord.aggregate([
          { $match: { student: { $in: profileIds }, ...dateMatch("sessionDate", filters) } },
          {
            $group: {
              _id: "$student",
              conducted: { $sum: 1 },
              attended: { $sum: { $cond: ["$attended", 1, 0] } },
            },
          },
        ])
      : [],
    profileIds.length
      ? AttendanceRecord.aggregate([
          { $match: { student: { $in: profileIds }, ...dateMatch("sessionDate", filters) } },
          {
            $group: {
              _id: "$subject",
              conducted: { $sum: 1 },
              attended: { $sum: { $cond: ["$attended", 1, 0] } },
            },
          },
        ])
      : [],
    MentoringSession.aggregate([
      { $match: { department: departmentId, ...dateMatch("sessionDate", filters) } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    MentoringSession.aggregate([
      { $match: { department: departmentId, ...dateMatch("sessionDate", filters) } },
      {
        $group: {
          _id: { mentor: "$mentor", status: "$status" },
          count: { $sum: 1 },
          lastActivityAt: { $max: "$sessionDate" },
        },
      },
    ]),
    MentoringSession.aggregate([
      { $match: { department: departmentId, ...dateMatch("sessionDate", filters) } },
      {
        $group: {
          _id: { student: "$student", status: "$status" },
          count: { $sum: 1 },
          lastSessionAt: { $max: "$sessionDate" },
        },
      },
    ]),
    StudentRequest.aggregate([
      { $match: { department: departmentId, ...dateMatch("createdAt", filters) } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    StudentRequest.aggregate([
      {
        $match: {
          department: departmentId,
          status: { $in: ["Open", "In Progress", "Awaiting Student Response"] },
        },
      },
      { $group: { _id: { mentor: "$assignedMentor", status: "$status" }, count: { $sum: 1 } } },
    ]),
    Student.aggregate([
      { $match: activeProfileFilter },
      { $group: { _id: "$academicYear", students: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
  ]);
  const settings = await settingsRequest;
  const thresholdPercentage = settings?.minimumAttendancePercentage ?? null;
  const accountsById = new Map(accounts.map((account) => [idOf(account._id), account]));
  const assignmentsByStudent = new Map();
  const profileIdByUserId = new Map(profiles.map((student) => [
    idOf(student.user),
    idOf(student._id),
  ]));
  const assignmentCountsByMentor = new Map();
  for (const assignment of assignments) {
    assignmentsByStudent.set(idOf(assignment.student), assignment);
    const mentorId = idOf(assignment.mentor);
    assignmentCountsByMentor.set(mentorId, (assignmentCountsByMentor.get(mentorId) ?? 0) + 1);
  }
  const mentorIds = faculties.map((faculty) => faculty.user);
  const mentorUsers = mentorIds.length
    ? await User.find({ _id: { $in: mentorIds }, role: "Faculty/Mentor" })
      .select("_id name email status")
      .lean()
    : [];
  const mentorById = new Map(mentorUsers.map((mentor) => [idOf(mentor._id), mentor]));
  const facultyByUserId = new Map(faculties.map((faculty) => [idOf(faculty.user), faculty]));
  const attendanceByStudent = new Map(attendanceRows.map((row) => [
    idOf(row._id),
    { conducted: row.conducted, attended: row.attended },
  ]));
  const riskByStudent = new Map();
  for (const risk of riskRows) riskByStudent.set(idOf(risk.student), risk);
  const latestRiskRows = [...riskByStudent.values()];
  const backlogSummaryByStudent = new Map(academicSummaries.map((item) => [
    idOf(item.student),
    item.backlogCount,
  ]));
  const backlogRecordsByStudent = new Map();
  for (const record of academicRecords) {
    if (record.backlog !== true) continue;
    const key = idOf(record.student);
    backlogRecordsByStudent.set(key, (backlogRecordsByStudent.get(key) ?? 0) + 1);
  }
  const latestResultByStudent = new Map();
  for (const result of semesterResults) {
    const key = idOf(result.student);
    if (!latestResultByStudent.has(key)) latestResultByStudent.set(key, result);
  }
  const pendingRequestsByMentor = new Map();
  for (const row of mentorRequestRows) {
    const mentorId = idOf(row._id.mentor);
    const current = pendingRequestsByMentor.get(mentorId) ?? 0;
    pendingRequestsByMentor.set(mentorId, current + row.count);
  }
  const sessionsByMentor = new Map();
  for (const row of mentorSessionRows) {
    const mentorId = idOf(row._id.mentor);
    const current = sessionsByMentor.get(mentorId) ?? {
      completed: 0,
      pending: 0,
      total: 0,
      lastActivityAt: null,
    };
    current.total += row.count;
    if (row._id.status === "Completed") current.completed += row.count;
    if (["Scheduled", "In Progress"].includes(row._id.status)) current.pending += row.count;
    if (row.lastActivityAt && (!current.lastActivityAt || row.lastActivityAt > current.lastActivityAt)) {
      current.lastActivityAt = row.lastActivityAt;
    }
    sessionsByMentor.set(mentorId, current);
  }
  const sessionsByStudent = new Map();
  for (const row of studentSessionRows) {
    const studentUserId = idOf(row._id.student);
    const current = sessionsByStudent.get(studentUserId) ?? {
      completed: 0,
      pending: 0,
      total: 0,
      lastSessionAt: null,
    };
    current.total += row.count;
    if (row._id.status === "Completed") current.completed += row.count;
    if (["Scheduled", "In Progress"].includes(row._id.status)) current.pending += row.count;
    if (row.lastSessionAt && (!current.lastSessionAt || row.lastSessionAt > current.lastSessionAt)) {
      current.lastSessionAt = row.lastSessionAt;
    }
    sessionsByStudent.set(studentUserId, current);
  }
  const riskCategoryCounts = new Map();
  let studentsRequiringSupport = 0;
  for (const risk of latestRiskRows) {
    const category = risk.status === "available" ? risk.category : "Insufficient Data";
    riskCategoryCounts.set(category, (riskCategoryCounts.get(category) ?? 0) + 1);
    if (risk.status === "available" &&
      ["High Support Need", "Very High Support Need"].includes(risk.category)) {
      studentsRequiringSupport += 1;
    }
  }

  const attendanceTotals = attendanceRows.reduce((total, row) => ({
    conducted: total.conducted + row.conducted,
    attended: total.attended + row.attended,
  }), { conducted: 0, attended: 0 });
  const attendanceShortages = [...attendanceByStudent.values()].filter((row) =>
    row.conducted > 0 &&
    thresholdPercentage != null &&
    attendancePercentage(row.attended, row.conducted) < thresholdPercentage,
  ).length;
  const latestResultValues = [...latestResultByStudent.values()];
  const academicAverage = roundedAverage(latestResultValues.map((result) => result.percentage));
  const pendingByStatus = new Map(requestRows.map((row) => [row._id, row.count]));
  const sessionByStatus = new Map(sessionRows.map((row) => [row._id, row.count]));
  const subjectIds = subjectAttendanceRows.map((row) => row._id);
  const subjectRows = subjectIds.length
    ? await Subject.find({ _id: { $in: subjectIds } }).select("_id code name").lean()
    : [];
  const subjectById = new Map(subjectRows.map((subject) => [idOf(subject._id), subject]));
  const sectionStats = new Map();
  for (const row of attendanceRows) {
    const student = profileById.get(idOf(row._id));
    if (!student) continue;
    const key = `${student.academicYear}:${student.section}`;
    const current = sectionStats.get(key) ?? {
      academicYear: student.academicYear,
      section: student.section,
      conducted: 0,
      attended: 0,
    };
    current.conducted += row.conducted;
    current.attended += row.attended;
    sectionStats.set(key, current);
  }
  const academicTrendMap = new Map();
  for (const result of semesterResults) {
    const key = `${result.academicYear}:${result.semester}`;
    const current = academicTrendMap.get(key) ?? {
      academicYear: result.academicYear,
      semester: result.semester,
      percentages: [],
      sgpas: [],
    };
    if (typeof result.percentage === "number") current.percentages.push(result.percentage);
    if (typeof result.sgpa === "number") current.sgpas.push(result.sgpa);
    academicTrendMap.set(key, current);
  }
  const backlogByYear = new Map();
  for (const student of profiles) {
    const studentId = idOf(student._id);
    const count = backlogSummaryByStudent.has(studentId)
      ? backlogSummaryByStudent.get(studentId)
      : backlogRecordsByStudent.get(studentId) ?? 0;
    if (!count) continue;
    backlogByYear.set(student.academicYear, (backlogByYear.get(student.academicYear) ?? 0) + 1);
  }

  const mentorWorkload = faculties
    .filter((faculty) => mentorById.get(idOf(faculty.user))?.status !== "inactive")
    .map((faculty) => {
      const mentorId = idOf(faculty.user);
      const mentor = mentorById.get(mentorId);
      const activity = sessionsByMentor.get(mentorId) ?? {};
      return {
        mentorId,
        facultyProfileId: idOf(faculty._id),
        mentorName: mentor?.name ?? "Faculty mentor",
        email: mentor?.email ?? null,
        facultyId: faculty.facultyId,
        designation: faculty.designation,
        activeMentees: assignmentCountsByMentor.get(mentorId) ?? 0,
        maximumMentees: faculty.maxMenteeCapacity,
        completedSessions: activity.completed ?? 0,
        pendingSessions: activity.pending ?? 0,
        totalSessions: activity.total ?? 0,
        pendingRequests: pendingRequestsByMentor.get(mentorId) ?? 0,
        lastActivityAt: activity.lastActivityAt ?? null,
      };
    })
    .sort((left, right) => left.mentorName.localeCompare(right.mentorName));

  const studentFilter = { ...activeProfileFilter };
  if (query.academicYear !== undefined) studentFilter.academicYear = Number(query.academicYear);
  if (query.section !== undefined) studentFilter.section = query.section.trim();
  if (query.search?.trim()) {
    const search = new RegExp(escapeRegex(query.search.trim()), "i");
    studentFilter.$or = [
      { fullName: search },
      { studentId: search },
      { institutionalEmail: search },
    ];
  }
  if (query.mentorId !== undefined) {
    const assignedStudentIds = assignments
      .filter((assignment) => idOf(assignment.mentor) === query.mentorId)
      .map((assignment) =>
        idOf(assignment.studentProfile) ?? profileIdByUserId.get(idOf(assignment.student)))
      .filter(Boolean);
    studentFilter._id = { $in: assignedStudentIds };
  }
  if (query.supportStatus !== undefined) {
    const categoryByFilter = {
      low: "Low Support Need",
      moderate: "Moderate Support Need",
      high: "High Support Need",
      very_high: "Very High Support Need",
    };
    const matchingRisks = latestRiskRows.filter((risk) => {
      if (query.supportStatus === "requiring_support") {
        return risk.status === "available" &&
          ["High Support Need", "Very High Support Need"].includes(risk.category);
      }
      if (query.supportStatus === "insufficient") return risk.status === "insufficient";
      if (query.supportStatus === "not_assessed") return false;
      return risk.status === "available" && risk.category === categoryByFilter[query.supportStatus];
    }).map((risk) => idOf(risk.student));
    const matchingSet = new Set(matchingRisks);
    if (query.supportStatus === "not_assessed") {
      const notAssessedIds = profiles
        .filter((student) => !riskByStudent.has(idOf(student._id)))
        .map((student) => idOf(student._id));
      const allowedIds = studentFilter._id?.$in
        ? new Set(studentFilter._id.$in.map(idOf))
        : null;
      studentFilter._id = {
        $in: allowedIds ? notAssessedIds.filter((studentId) => allowedIds.has(studentId)) : notAssessedIds,
      };
    } else {
      const allowedIds = studentFilter._id?.$in
        ? new Set(studentFilter._id.$in.map(idOf))
        : null;
      studentFilter._id = {
        $in: allowedIds ? [...matchingSet].filter((studentId) => allowedIds.has(studentId)) : matchingRisks,
      };
    }
  }
  const sortField = query.sortBy;
  const sortDirection = query.sortOrder === "desc" ? -1 : 1;
  const pageFilter = { ...studentFilter };
  const [pageStudents, filteredTotal] = await Promise.all([
    Student.find(pageFilter)
      .select("_id user studentId fullName institutionalEmail academicYear semester section enrollmentStatus")
      .sort({ [sortField]: sortDirection, _id: 1 })
      .skip((query.page - 1) * query.pageSize)
      .limit(query.pageSize)
      .lean(),
    Student.countDocuments(pageFilter),
  ]);
  const studentRows = pageStudents.map((student) => {
    const key = idOf(student._id);
    const attendance = attendanceByStudent.get(key) ?? { conducted: 0, attended: 0 };
    const risk = riskByStudent.get(key);
    const result = latestResultByStudent.get(key);
    const assignment = assignmentsByStudent.get(idOf(student.user));
    const mentor = assignment ? mentorById.get(idOf(assignment.mentor)) : null;
    const mentoring = sessionsByStudent.get(idOf(student.user)) ?? {
      completed: 0,
      pending: 0,
      total: 0,
      lastSessionAt: null,
    };
    const backlogCount = backlogSummaryByStudent.has(key)
      ? backlogSummaryByStudent.get(key)
      : academicRecords.length && academicRecords.filter((row) => idOf(row.student) === key)
        .every((row) => typeof row.backlog === "boolean")
        ? backlogRecordsByStudent.get(key) ?? 0
        : null;
    const supportStatus = !risk
      ? "Not assessed"
      : risk.status !== "available"
        ? "Insufficient data"
        : risk.category;
    return {
      id: key,
      name: student.fullName,
      studentId: student.studentId,
      institutionalEmail: student.institutionalEmail,
      academicYear: student.academicYear,
      semester: student.semester,
      section: student.section,
      enrollmentStatus: student.enrollmentStatus,
      accountStatus: accountsById.get(idOf(student.user))?.status ?? "unknown",
      assignedMentor: mentor ? {
        name: mentor.name,
        email: mentor.email,
        facultyId: facultyByUserId.get(idOf(mentor._id))?.facultyId ?? null,
      } : null,
      attendance: {
        conducted: attendance.conducted,
        attended: attendance.attended,
        absent: attendance.conducted - attendance.attended,
        percentage: attendancePercentage(attendance.attended, attendance.conducted),
        thresholdPercentage,
        eligibilityStatus: attendance.conducted === 0
          ? "no_records"
          : thresholdPercentage == null
            ? "unconfigured"
            : attendancePercentage(attendance.attended, attendance.conducted) < thresholdPercentage
              ? "shortage"
              : "eligible",
      },
      academicPerformance: result ? {
        percentage: result.percentage ?? null,
        sgpa: result.sgpa ?? null,
        cgpa: result.cgpa ?? null,
        academicYear: result.academicYear,
        semester: result.semester,
      } : null,
      backlogCount,
      mentoring: {
        completedSessionsInPeriod: mentoring.completed,
        pendingSessionsInPeriod: mentoring.pending,
        totalSessionsInPeriod: mentoring.total,
        lastSessionAtInPeriod: mentoring.lastSessionAt,
        noCompletedSessionInPeriod: mentoring.completed === 0,
      },
      supportStatus,
      supportScore: risk?.score ?? null,
    };
  });

  const pendingRequestStatuses = ["Open", "In Progress", "Awaiting Student Response"];
  const openRequests = pendingRequestStatuses.reduce(
    (total, status) => total + (pendingByStatus.get(status) ?? 0),
    0,
  );
  const completedSessions = sessionByStatus.get("Completed") ?? 0;
  const departmentOverview = {
    departmentId: idOf(departmentId),
    departmentName: department.name,
    departmentCode: department.code,
    totalStudents: profiles.length,
    totalFaculty: faculties.length,
    activeStudentAccounts: profiles.filter((student) =>
      accountsById.get(idOf(student.user))?.status === "active").length,
    averageAttendancePercentage: attendancePercentage(attendanceTotals.attended, attendanceTotals.conducted),
    attendanceShortageStudents: attendanceShortages,
    attendanceThresholdPercentage: thresholdPercentage,
    averageAcademicPerformance: academicAverage,
    studentsWithBacklogs: [...backlogSummaryByStudent.values()].filter((count) => count > 0).length +
      profiles.filter((student) => !backlogSummaryByStudent.has(idOf(student._id)) &&
        (backlogRecordsByStudent.get(idOf(student._id)) ?? 0) > 0).length,
    studentsWithoutCompletedMentoringInPeriod: profiles.filter((student) =>
      (sessionsByStudent.get(idOf(student.user))?.completed ?? 0) === 0).length,
    studentsRequiringAcademicSupport: studentsRequiringSupport,
    pendingSupportRequests: openRequests,
    completedMentoringSessions: completedSessions,
    totalMentoringSessions: [...sessionByStatus.values()].reduce((total, count) => total + count, 0),
    pendingMentoringSessions: (sessionByStatus.get("Scheduled") ?? 0) +
      (sessionByStatus.get("In Progress") ?? 0),
    riskAssessmentStatuses: Object.fromEntries(riskCategoryCounts),
    requestStatuses: Object.fromEntries(pendingByStatus),
  };
  const yearWiseStrength = yearStrengthRows.map((row) => ({
    academicYear: row._id,
    students: row.students,
  }));
  const sectionAttendance = [...sectionStats.values()].map((row) => ({
    ...row,
    percentage: attendancePercentage(row.attended, row.conducted),
  })).sort((left, right) => left.academicYear - right.academicYear || left.section.localeCompare(right.section));
  const subjectAttendance = subjectAttendanceRows.map((row) => ({
    subjectId: idOf(row._id),
    code: subjectById.get(idOf(row._id))?.code ?? "Subject",
    name: subjectById.get(idOf(row._id))?.name ?? "Subject unavailable",
    conducted: row.conducted,
    attended: row.attended,
    absent: row.conducted - row.attended,
    percentage: attendancePercentage(row.attended, row.conducted),
  })).sort((left, right) => left.code.localeCompare(right.code));
  const academicPerformanceTrends = [...academicTrendMap.values()]
    .map((row) => ({
      academicYear: row.academicYear,
      semester: row.semester,
      averagePercentage: roundedAverage(row.percentages),
      averageSgpa: roundedAverage(row.sgpas),
      label: `Year ${row.academicYear} · Semester ${row.semester}`,
    }))
    .sort((left, right) => left.academicYear - right.academicYear || left.semester - right.semester);
  const backlogStatistics = yearWiseStrength.map((row) => ({
    academicYear: row.academicYear,
    studentsWithBacklogs: backlogByYear.get(row.academicYear) ?? 0,
  }));

  return {
    department: departmentOverview,
    mentors: mentorWorkload,
    students: studentRows,
    pagination: {
      page: query.page,
      pageSize: query.pageSize,
      total: filteredTotal,
      totalPages: Math.ceil(filteredTotal / query.pageSize),
    },
    filters: {
      academicYears: [...new Set(profiles.map((student) => student.academicYear))].sort((a, b) => a - b),
      sections: [...new Set(profiles.map((student) => student.section))].filter(Boolean).sort(),
      mentors: mentorWorkload.map(({ mentorId, mentorName, facultyId }) => ({ mentorId, mentorName, facultyId })),
      supportStatuses: [
        "requiring_support", "low", "moderate", "high", "very_high", "insufficient", "not_assessed",
      ],
    },
    reports: {
      yearWiseStrength,
      sectionAttendance,
      subjectAttendance,
      academicPerformanceTrends,
      backlogStatistics,
      mentorActivity: mentorWorkload,
      studentSupport: {
        riskCategories: [...riskCategoryCounts].map(([category, students]) => ({ category, students })),
        requestsByStatus: [...pendingByStatus].map(([status, count]) => ({ status, count })),
      },
    },
    dateRange: {
      from: filters.fromDate,
      to: new Date(filters.toExclusive.getTime() - DAY_MS).toISOString().slice(0, 10),
    },
  };
}

router.get(
  "/dashboard/hod",
  requireAuth,
  requireRole("HOD"),
  async (request, response) => {
    const filters = parseDashboardFilters(request.query);
    if (filters.error) return fail(response, 400, filters.error);
    const departments = await getAuthorizedDepartments(request, response);
    if (!departments) return;
    const dashboard = await collectLeadershipDashboard(departments, filters, { includeMentorDetails: true });
    response.json({ role: "HOD", ...dashboard });
  },
);

router.get(
  "/dashboard/hod/monitoring",
  requireAuth,
  requireRole("HOD"),
  async (request, response) => {
    const filters = parseDashboardFilters(request.query);
    if (filters.error) return fail(response, 400, filters.error);
    const monitoringQuery = validateHodMonitoringQuery(request.query);
    if (monitoringQuery.error) return fail(response, 400, monitoringQuery.error);
    const departments = await getAuthorizedDepartments(request, response);
    if (!departments) return;
    const monitoring = await collectHodMonitoring(departments[0], filters, monitoringQuery);
    response.json({ role: "HOD", ...monitoring });
  },
);

router.get(
  "/dashboard/hod/report",
  requireAuth,
  requireRole("HOD"),
  async (request, response) => {
    const filters = parseDashboardFilters(request.query);
    if (filters.error) return fail(response, 400, filters.error);
    const departments = await getAuthorizedDepartments(request, response);
    if (!departments) return;
    const dashboard = await collectLeadershipDashboard(departments, filters);
    await AuditLog.create({
      actor: request.authUser._id,
      actorRole: request.authUser.role,
      action: "dashboard.hod.report.export",
      entityType: "Department",
      entityId: idOf(departments[0]._id),
      summary: `Exported the department report for ${filters.fromDate} through ${new Date(filters.toExclusive.getTime() - DAY_MS).toISOString().slice(0, 10)}.`,
    });
    response.type("text/csv").attachment(`department-report-${filters.fromDate}-to-${new Date(filters.toExclusive.getTime() - DAY_MS).toISOString().slice(0, 10)}.csv`);
    response.send(dashboardCsv(dashboard));
  },
);

router.get(
  "/dashboard/principal",
  requireAuth,
  requireRole("Principal"),
  async (request, response) => {
    const filters = parseDashboardFilters(request.query);
    if (filters.error) return fail(response, 400, filters.error);
    const departments = await getAuthorizedDepartments(request, response);
    if (!departments) return;
    const dashboard = await collectLeadershipDashboard(departments, filters);
    const departmentOptions = request.query.departmentId
      ? await Department.find({ status: "active" }).select("name").sort({ name: 1 }).lean()
      : departments;
    response.json({
      role: "Principal",
      ...dashboard,
      departmentOptions: departmentOptions.map((department) => ({
        departmentId: idOf(department._id),
        departmentName: department.name,
      })),
    });
  },
);

export default router;
