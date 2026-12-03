import { Router } from "express";
import mongoose from "mongoose";
import AttendanceRecord from "../models/AttendanceRecord.js";
import Department from "../models/Department.js";
import Faculty from "../models/Faculty.js";
import Feedback from "../models/Feedback.js";
import MentorAssignment from "../models/MentorAssignment.js";
import MentoringSession from "../models/MentoringSession.js";
import Student from "../models/Student.js";
import StudentRequest from "../models/StudentRequest.js";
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
  "/dashboard/hod/report",
  requireAuth,
  requireRole("HOD"),
  async (request, response) => {
    const filters = parseDashboardFilters(request.query);
    if (filters.error) return fail(response, 400, filters.error);
    const departments = await getAuthorizedDepartments(request, response);
    if (!departments) return;
    const dashboard = await collectLeadershipDashboard(departments, filters);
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
