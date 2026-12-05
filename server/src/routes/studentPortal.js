import { Router } from "express";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import Student from "../models/Student.js";
import Department from "../models/Department.js";
import AuditLog from "../models/AuditLog.js";
import AttendanceRecord from "../models/AttendanceRecord.js";
import AcademicSettings from "../models/AcademicSettings.js";
import Subject from "../models/Subject.js";
import AcademicRecord from "../models/AcademicRecord.js";
import SemesterResult from "../models/SemesterResult.js";
import StudentAcademicSummary from "../models/StudentAcademicSummary.js";
import MentorAssignment from "../models/MentorAssignment.js";
import MentoringSession from "../models/MentoringSession.js";
import StudentRequest from "../models/StudentRequest.js";
import Notification from "../models/Notification.js";
import User from "../models/User.js";
import Faculty from "../models/Faculty.js";
import {
  getSessionCookieOptions,
  requireAuth,
  signAccessToken,
} from "../middleware/auth.js";
import { requireCsrf } from "../middleware/csrf.js";
import { requirePermission } from "../middleware/rbac.js";
import { calculateAttendanceSummary } from "./academicRecords.js";
import {
  calculateAttendanceMetrics,
  parseAttendanceDate,
  parseAttendancePagination,
} from "../services/attendanceDashboard.js";
import {
  recalculateSupportRiskAssessment,
  safeSupportRiskAssessment,
} from "../services/supportRisk.js";

const router = Router();

function idOf(value) {
  return value?._id?.toString?.() ?? value?.toString?.() ?? null;
}

function containsUnsafeControlCharacter(value, allowLineBreaks = false) {
  return [...value].some((character) => {
    const code = character.charCodeAt(0);
    return (code < 32 && !(allowLineBreaks && [9, 10, 13].includes(code))) || code === 127;
  });
}

function safeStudentProfile(student, department, user) {
  const profileInfo = student.profileInfo && typeof student.profileInfo === "object"
    ? student.profileInfo
    : {};
  const photoUrl = typeof profileInfo.photoUrl === "string" &&
    /^https:\/\//i.test(profileInfo.photoUrl)
    ? profileInfo.photoUrl
    : null;
  return {
    id: idOf(student),
    studentId: student.studentId,
    fullName: student.fullName,
    institutionalEmail: student.institutionalEmail,
    dateOfBirth: profileInfo.dateOfBirth ?? null,
    gender: profileInfo.gender ?? null,
    phoneNumber: profileInfo.phoneNumber ?? profileInfo.phone ?? null,
    personalEmail: profileInfo.personalEmail ?? null,
    address: profileInfo.address ?? null,
    course: profileInfo.course ?? profileInfo.program ?? null,
    admissionYear: profileInfo.admissionYear ?? null,
    academicBatch: profileInfo.academicBatch ?? null,
    profilePhotoUrl: photoUrl,
    department: department ? { id: idOf(department), name: department.name, code: department.code } : null,
    academicYear: student.academicYear,
    semester: student.semester,
    section: student.section,
    enrollmentStatus: student.enrollmentStatus,
    status: student.status,
    accountStatus: user?.status ?? student.status,
    accountCreatedAt: user?.createdAt ?? student.createdAt ?? null,
    lastLoginAt: user?.lastLoginAt ?? null,
  };
}

async function getOwnProfile(user, response) {
  const student = await Student.findOne({ user: user._id, status: "active" }).lean();
  if (!student) {
    response.status(404).json({
      status: "error",
      message: "Your student profile is not available. Contact your department administrator.",
    });
    return null;
  }
  const department = await Department.findById(student.department).select("name code").lean();
  return { student, department };
}

function safeAcademicRecord(record) {
  return {
    id: idOf(record),
    subject: record.subject ? { id: idOf(record.subject), code: record.subject.code, name: record.subject.name } : null,
    semester: record.semester,
    internalMarks: record.internalMarks ?? null,
    maxMarks: record.maxMarks ?? null,
    assignmentMarks: record.assignmentMarks ?? null,
    assignmentMaxMarks: record.assignmentMaxMarks ?? null,
    assignmentsCompleted: record.assignmentsCompleted ?? null,
    assignmentsTotal: record.assignmentsTotal ?? null,
    practicalMarks: record.practicalMarks ?? null,
    practicalMaxMarks: record.practicalMaxMarks ?? null,
    backlog: record.backlog ?? null,
    academicRemarks: record.academicRemarks ?? null,
    improvementRecommendations: record.improvementRecommendations ?? null,
    updatedAt: record.updatedAt,
  };
}

function safeSemesterResult(result) {
  return {
    id: idOf(result),
    semester: result.semester,
    academicYear: result.academicYear,
    percentage: result.percentage ?? null,
    result: result.result ?? null,
    sgpa: result.sgpa ?? null,
    cgpa: result.cgpa ?? null,
    remarks: result.remarks ?? null,
  };
}

function safeSession(session) {
  return {
    id: idOf(session),
    mentor: session.mentor
      ? { id: idOf(session.mentor), name: session.mentor.name, email: session.mentor.email }
      : null,
    sessionDate: session.sessionDate,
    sessionEnd: session.sessionEnd ?? null,
    type: session.type,
    status: session.status,
    sessionMode: session.sessionMode ?? null,
    location: session.location ?? null,
    meetingLink: session.meetingLink ?? null,
    studentVisibleSummary: session.studentVisibleSummary,
    actionPlan: session.actionPlan,
    followUpDate: session.followUpDate,
    followUpCompleted: session.followUpCompleted,
    studentFeedback: session.studentFeedback
      ? {
          rating: session.studentFeedback.rating,
          comment: session.studentFeedback.comment ?? "",
          submittedAt: session.studentFeedback.submittedAt,
        }
      : null,
  };
}

function safeRequest(item) {
  return {
    id: idOf(item),
    requestId: item.requestId,
    category: item.category,
    subject: item.subject,
    description: item.description,
    priority: item.priority,
    status: item.status,
    responseHistory: (item.responseHistory ?? []).map((entry) => ({
      response: entry.response,
      respondedBy: entry.respondedBy
        ? { name: entry.respondedBy.name, role: entry.respondedBy.role }
        : null,
      createdAt: entry.createdAt,
    })),
    statusHistory: (item.statusHistory ?? []).map((entry) => ({
      status: entry.status,
      changedAt: entry.changedAt,
    })),
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

async function loadStudentDashboard(user, response) {
  const ownProfile = await getOwnProfile(user, response);
  if (!ownProfile) return null;
  const { student, department } = ownProfile;
  const [attendanceTotals, recentAttendance, academicRecords, semesterResults, academicSummary, assignment, requests, sessions, notifications, unreadCount, attendanceSettings] =
    await Promise.all([
      AttendanceRecord.find({ student: student._id })
        .select("attended")
        .lean(),
      AttendanceRecord.find({ student: student._id })
        .populate("subject", "code name")
        .sort({ sessionDate: -1 })
        .limit(10)
        .lean(),
      AcademicRecord.find({ student: student._id })
        .populate("subject", "code name")
        .sort({ updatedAt: -1 })
        .limit(10)
        .lean(),
      SemesterResult.find({ student: student._id })
        .sort({ academicYear: -1, semester: -1 })
        .limit(5)
        .lean(),
      StudentAcademicSummary.findOne({ student: student._id }).select("backlogCount").lean(),
      MentorAssignment.findOne({
        student: user._id,
        department: user.department,
        active: true,
        status: "active",
      }).select("mentor"),
      StudentRequest.find({ student: user._id })
        .select("requestId category subject description priority status responseHistory statusHistory createdAt updatedAt")
        .populate("responseHistory.respondedBy", "name role")
        .sort({ updatedAt: -1 })
        .limit(100)
        .lean(),
      MentoringSession.find({ student: user._id })
        .select("mentor sessionDate type status studentVisibleSummary actionPlan followUpDate followUpCompleted")
        .populate("mentor", "name email")
        .sort({ sessionDate: 1 })
        .limit(20)
        .lean(),
      Notification.find({ recipient: user._id })
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
      Notification.countDocuments({ recipient: user._id, readAt: null }),
      AcademicSettings.findOne().sort({ updatedAt: -1 }).select("minimumAttendancePercentage").lean(),
    ]);

  const activeMentor = assignment
    ? await User.findOne({
        _id: assignment.mentor,
        role: "Faculty/Mentor",
        status: "active",
        department: user.department,
      }).select("name email")
    : null;
  const facultyProfile = activeMentor
    ? await Faculty.findOne({ user: activeMentor._id, status: "active" })
      .select("facultyId designation")
      .lean()
    : null;
  const sessionRows = sessions.map(safeSession);
  const now = new Date();
  const upcomingSessions = sessionRows.filter((session) =>
    session.status === "Scheduled" && new Date(session.sessionDate) >= now);
  const requestRows = requests.map(safeRequest);

  return {
    profile: safeStudentProfile(student, department, user),
    attendanceSummary: calculateAttendanceSummary(
      attendanceTotals,
      attendanceSettings?.minimumAttendancePercentage ?? null,
    ),
    recentAttendance: recentAttendance.map((record) => ({
      id: idOf(record),
      subject: record.subject ? { code: record.subject.code, name: record.subject.name } : null,
      sessionDate: record.sessionDate,
      sessionCode: record.sessionCode ?? "DEFAULT",
      attended: record.attended,
    })),
    latestAcademic: semesterResults[0] ?? null,
    academicRecords: academicRecords.map(safeAcademicRecord),
    backlogCount: academicSummary?.backlogCount ?? null,
    mentor: activeMentor
      ? {
          name: activeMentor.name,
          email: activeMentor.email,
          facultyId: facultyProfile?.facultyId ?? null,
          designation: facultyProfile?.designation ?? null,
        }
      : null,
    pendingRequestCount: requestRows.filter((item) => ["Open", "In Progress"].includes(item.status)).length,
    recentRequests: requestRows.slice(0, 5),
    upcomingSessions: upcomingSessions.slice(0, 5),
    mentoringHistory: sessionRows,
    riskAssessment: safeSupportRiskAssessment(
      await recalculateSupportRiskAssessment(student),
    ),
    recentNotifications: notifications.map((notification) => ({
      id: idOf(notification),
      type: notification.type,
      title: notification.title,
      message: notification.message,
      createdAt: notification.createdAt,
      readAt: notification.readAt,
    })),
    unreadNotificationCount: unreadCount,
  };
}

router.use("/student", requireAuth, requirePermission("student:self:read"));

router.get("/student/dashboard", async (request, response) => {
  const dashboard = await loadStudentDashboard(request.authUser, response);
  if (!dashboard) return;
  response.json({ dashboard });
});

router.get("/student/mentor", async (request, response) => {
  const unsupported = Object.keys(request.query)[0];
  if (unsupported) {
    response.status(400).json({
      status: "error",
      message: `Unsupported mentor filter: ${unsupported}.`,
    });
    return;
  }
  const ownProfile = await getOwnProfile(request.authUser, response);
  if (!ownProfile) return;
  const { student, department } = ownProfile;
  const assignment = await MentorAssignment.findOne({
    student: request.authUser._id,
    department: student.department,
    active: true,
    status: "active",
  }).select("mentor assignmentDate status").lean();
  if (!assignment) {
    response.json({ mentor: null, assignment: null });
    return;
  }
  const mentor = await User.findOne({
    _id: assignment.mentor,
    role: "Faculty/Mentor",
    status: "active",
    department: student.department,
  }).select("name email").lean();
  if (!mentor) {
    response.json({
      mentor: null,
      assignment: { status: "inactive", assignmentDate: assignment.assignmentDate },
    });
    return;
  }
  const faculty = await Faculty.findOne({
    user: mentor._id,
    department: student.department,
    status: "active",
  }).select("facultyId designation").lean();
  response.json({
    mentor: {
      id: idOf(mentor),
      name: mentor.name,
      email: mentor.email,
      facultyId: faculty?.facultyId ?? null,
      designation: faculty?.designation ?? null,
      department: department ? { id: idOf(department), name: department.name } : null,
    },
    assignment: {
      status: "active",
      assignmentDate: assignment.assignmentDate,
    },
  });
});

router.get("/student/academic-records", async (request, response) => {
  const unsupported = Object.keys(request.query)[0];
  if (unsupported) {
    response.status(400).json({
      status: "error",
      message: `Unsupported academic records filter: ${unsupported}.`,
    });
    return;
  }
  const ownProfile = await getOwnProfile(request.authUser, response);
  if (!ownProfile) return;
  const { student } = ownProfile;
  const [records, semesterResults, academicSummary] = await Promise.all([
    AcademicRecord.find({ student: student._id })
      .populate("subject", "code name")
      .sort({ semester: 1 })
      .lean(),
    SemesterResult.find({ student: student._id })
      .sort({ academicYear: 1, semester: 1 })
      .lean(),
    StudentAcademicSummary.findOne({ student: student._id })
      .select("backlogCount")
      .lean(),
  ]);
  response.json({
    data: {
      records: records.map(safeAcademicRecord),
      semesterResults: semesterResults.map(safeSemesterResult),
      backlogCount: academicSummary?.backlogCount ?? null,
    },
  });
});

router.get("/student/attendance", async (request, response) => {
  const allowedQuery = new Set(["subjectId", "sessionCode", "from", "to", "status", "page", "pageSize"]);
  const unsupported = Object.keys(request.query).find((key) => !allowedQuery.has(key));
  if (unsupported) {
    response.status(400).json({ status: "error", message: `Unsupported attendance filter: ${unsupported}.` });
    return;
  }

  const ownProfile = await getOwnProfile(request.authUser, response);
  if (!ownProfile) return;
  const { student } = ownProfile;
  const pagination = parseAttendancePagination(request.query);
  if (pagination.error) {
    response.status(400).json({ status: "error", message: pagination.error });
    return;
  }

  const filter = { student: student._id };
  if (request.query.subjectId !== undefined) {
    if (typeof request.query.subjectId !== "string" || !mongoose.isValidObjectId(request.query.subjectId)) {
      response.status(400).json({ status: "error", message: "subjectId must be a valid subject ID." });
      return;
    }
    const subjectExists = await Subject.exists({
      _id: request.query.subjectId,
      department: student.department,
      status: "active",
    });
    if (!subjectExists) {
      response.status(400).json({ status: "error", message: "Subject is not active in the student's department." });
      return;
    }
    filter.subject = new mongoose.Types.ObjectId(request.query.subjectId);
  }

  const from = request.query.from === undefined ? null : parseAttendanceDate(request.query.from);
  const to = request.query.to === undefined ? null : parseAttendanceDate(request.query.to);
  if (request.query.from !== undefined && !from) {
    response.status(400).json({ status: "error", message: "from must be a valid YYYY-MM-DD date." });
    return;
  }
  if (request.query.to !== undefined && !to) {
    response.status(400).json({ status: "error", message: "to must be a valid YYYY-MM-DD date." });
    return;
  }
  if (from && to && from > to) {
    response.status(400).json({ status: "error", message: "from cannot be later than to." });
    return;
  }
  if (from || to) {
    filter.sessionDate = {
      ...(from ? { $gte: from } : {}),
      ...(to ? { $lt: new Date(to.getTime() + 24 * 60 * 60 * 1000) } : {}),
    };
  }
  if (request.query.status !== undefined) {
    if (!["present", "absent"].includes(request.query.status)) {
      response.status(400).json({ status: "error", message: "status must be present or absent." });
      return;
    }
    filter.attended = request.query.status === "present";
  }
  if (request.query.sessionCode !== undefined) {
    const sessionCode = typeof request.query.sessionCode === "string"
      ? request.query.sessionCode.trim().toUpperCase()
      : "";
    if (!/^[A-Z0-9][A-Z0-9 ._-]{0,39}$/.test(sessionCode)) {
      response.status(400).json({ status: "error", message: "sessionCode must contain 1 to 40 letters, numbers, spaces, dots, underscores, or hyphens." });
      return;
    }
    filter.sessionCode = sessionCode;
  }

  const [settings, subjectOptions, [facets]] = await Promise.all([
    AcademicSettings.findOne().sort({ updatedAt: -1 }).select("minimumAttendancePercentage").lean(),
    Subject.find({ department: student.department, status: "active" })
      .select("code name")
      .sort({ code: 1 })
      .lean(),
    AttendanceRecord.aggregate([
      { $match: filter },
      {
        $facet: {
          summary: [{
            $group: {
              _id: null,
              totalClasses: { $sum: 1 },
              attendedClasses: { $sum: { $cond: ["$attended", 1, 0] } },
            },
          }],
          subjects: [
            {
              $group: {
                _id: "$subject",
                totalClasses: { $sum: 1 },
                attendedClasses: { $sum: { $cond: ["$attended", 1, 0] } },
              },
            },
            {
              $lookup: {
                from: Subject.collection.name,
                localField: "_id",
                foreignField: "_id",
                as: "subject",
              },
            },
            { $unwind: { path: "$subject", preserveNullAndEmptyArrays: true } },
            {
              $project: {
                _id: 0,
                subjectId: { $toString: "$_id" },
                subjectCode: "$subject.code",
                subjectName: "$subject.name",
                totalClasses: 1,
                attendedClasses: 1,
              },
            },
            { $sort: { subjectCode: 1 } },
          ],
          monthlyTrend: [
            {
              $group: {
                _id: { $dateToString: { format: "%Y-%m", date: "$sessionDate", timezone: "UTC" } },
                totalClasses: { $sum: 1 },
                attendedClasses: { $sum: { $cond: ["$attended", 1, 0] } },
              },
            },
            { $sort: { _id: 1 } },
          ],
          calendar: [
            {
              $group: {
                _id: { $dateToString: { format: "%Y-%m-%d", date: "$sessionDate", timezone: "UTC" } },
                totalClasses: { $sum: 1 },
                attendedClasses: { $sum: { $cond: ["$attended", 1, 0] } },
              },
            },
            { $sort: { _id: 1 } },
          ],
          records: [
            { $sort: { sessionDate: -1, _id: -1 } },
            { $skip: (pagination.page - 1) * pagination.pageSize },
            { $limit: pagination.pageSize },
            {
              $lookup: {
                from: Subject.collection.name,
                localField: "subject",
                foreignField: "_id",
                as: "subject",
              },
            },
            { $unwind: { path: "$subject", preserveNullAndEmptyArrays: true } },
            {
              $lookup: {
                from: User.collection.name,
                localField: "recorder",
                foreignField: "_id",
                as: "recorder",
              },
            },
            { $unwind: { path: "$recorder", preserveNullAndEmptyArrays: true } },
            {
              $project: {
                _id: 0,
                id: { $toString: "$_id" },
                sessionDate: { $dateToString: { format: "%Y-%m-%d", date: "$sessionDate", timezone: "UTC" } },
                sessionCode: { $ifNull: ["$sessionCode", "DEFAULT"] },
                attended: 1,
                recordedAt: "$createdAt",
                updatedAt: 1,
                subject: { code: "$subject.code", name: "$subject.name" },
                recorder: { name: "$recorder.name" },
              },
            },
          ],
          count: [{ $count: "totalRecords" }],
        },
      },
    ]),
  ]);
  const thresholdPercentage = settings?.minimumAttendancePercentage ?? null;
  const summaryStats = facets.summary[0] ?? { totalClasses: 0, attendedClasses: 0 };
  const totalRecords = facets.count[0]?.totalRecords ?? 0;
  const withMetrics = (row) => ({
    totalClasses: row.totalClasses,
    attendedClasses: row.attendedClasses,
    ...calculateAttendanceMetrics({
      totalClasses: row.totalClasses,
      attendedClasses: row.attendedClasses,
      thresholdPercentage,
    }),
  });

  response.json({
    thresholdPercentage,
    summary: withMetrics(summaryStats),
    subjectSummary: facets.subjects.map(withMetrics),
    monthlyTrend: facets.monthlyTrend.map((row) => ({ month: row._id, ...withMetrics(row) })),
    calendar: facets.calendar.map((row) => ({ date: row._id, ...withMetrics(row) })),
    subjects: subjectOptions.map((subject) => ({
      id: idOf(subject),
      code: subject.code,
      name: subject.name,
    })),
    records: facets.records.map((record) => ({
      ...record,
      status: record.attended ? "Present" : "Absent",
    })),
    pagination: {
      page: pagination.page,
      pageSize: pagination.pageSize,
      totalRecords,
      totalPages: Math.ceil(totalRecords / pagination.pageSize),
    },
  });
});

router.get("/student/profile", async (request, response) => {
  const ownProfile = await getOwnProfile(request.authUser, response);
  if (!ownProfile) return;
  response.json({
    profile: safeStudentProfile(ownProfile.student, ownProfile.department, request.authUser),
  });
});

router.patch("/student/profile", requireCsrf, async (request, response) => {
  const body = request.body && typeof request.body === "object" && !Array.isArray(request.body)
    ? request.body
    : {};
  const allowedFields = ["fullName", "phoneNumber", "personalEmail", "address"];
  if (Object.keys(body).some((key) => !allowedFields.includes(key))) {
    response.status(400).json({
      status: "error",
      message: "Only full name and personal contact details can be changed here.",
    });
    return;
  }
  if (allowedFields.some((field) => typeof body[field] !== "string")) {
    response.status(400).json({
      status: "error",
      message: "Provide full name, phone number, personal email, and address as text.",
    });
    return;
  }

  const fullName = body.fullName.trim();
  const personalEmail = body.personalEmail.trim().toLowerCase();
  const phoneNumber = body.phoneNumber.trim();
  const address = body.address.trim();
  if (!fullName || fullName.length > 120 || containsUnsafeControlCharacter(fullName)) {
    response.status(400).json({ status: "error", message: "Full name is required and must be 120 characters or fewer." });
    return;
  }
  if (personalEmail && (
    personalEmail.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(personalEmail)
  )) {
    response.status(400).json({ status: "error", message: "Enter a valid personal email address." });
    return;
  }
  if (phoneNumber && (
    phoneNumber.length > 25 ||
    !/^\+?[0-9().\s-]+$/.test(phoneNumber) ||
    phoneNumber.replace(/\D/g, "").length < 7 ||
    phoneNumber.replace(/\D/g, "").length > 15
  )) {
    response.status(400).json({ status: "error", message: "Enter a valid phone number." });
    return;
  }
  if (address.length > 500 || containsUnsafeControlCharacter(address, true)) {
    response.status(400).json({ status: "error", message: "Address must be 500 characters or fewer." });
    return;
  }

  const student = await Student.findOne({ user: request.authUser._id, status: "active" });
  if (!student) {
    response.status(404).json({
      status: "error",
      message: "Your student profile is not available. Contact your department administrator.",
    });
    return;
  }
  student.fullName = fullName;
  const profileInfo = { ...(student.profileInfo ?? {}) };
  delete profileInfo.phone;
  if (phoneNumber) profileInfo.phoneNumber = phoneNumber;
  else delete profileInfo.phoneNumber;
  if (personalEmail) profileInfo.personalEmail = personalEmail;
  else delete profileInfo.personalEmail;
  if (address) profileInfo.address = address;
  else delete profileInfo.address;
  student.profileInfo = profileInfo;
  await student.save();

  await User.updateOne(
    { _id: request.authUser._id, role: "Student", status: "active" },
    { $set: { name: fullName } },
  );
  const department = await Department.findById(student.department).select("name code").lean();
  await AuditLog.create({
    actor: request.authUser._id,
    actorRole: request.authUser.role,
    action: "student.profile_updated",
    entityType: "Student",
    entityId: student._id.toString(),
    summary: "Student updated their own name and personal contact details.",
  });
  response.json({
    message: "Profile updated successfully.",
    profile: safeStudentProfile(student, department, request.authUser),
    user: {
      id: request.authUser._id.toString(),
      name: fullName,
      email: request.authUser.email,
      role: request.authUser.role,
      department: idOf(request.authUser.department),
      status: request.authUser.status,
    },
  });
});

router.post("/student/change-password", requireCsrf, async (request, response) => {
  const body = request.body && typeof request.body === "object" && !Array.isArray(request.body)
    ? request.body
    : {};
  if (
    Object.keys(body).some((key) => !["currentPassword", "newPassword"].includes(key)) ||
    typeof body.currentPassword !== "string" ||
    typeof body.newPassword !== "string" ||
    body.currentPassword.length === 0
  ) {
    response.status(400).json({ status: "error", message: "Enter your current and new passwords." });
    return;
  }
  if (body.newPassword.length < 12 || Buffer.byteLength(body.newPassword, "utf8") > 72) {
    response.status(400).json({
      status: "error",
      message: "Choose a new password of at least 12 characters and no more than 72 bytes.",
    });
    return;
  }

  const user = await User.findById(request.authUser._id).select("+passwordHash +tokenVersion");
  if (!user || !(await bcrypt.compare(body.currentPassword, user.passwordHash))) {
    response.status(400).json({ status: "error", message: "Current password is incorrect." });
    return;
  }
  if (await bcrypt.compare(body.newPassword, user.passwordHash)) {
    response.status(400).json({
      status: "error",
      message: "Your new password must be different from your current password.",
    });
    return;
  }

  user.passwordHash = body.newPassword;
  user.tokenVersion += 1;
  await user.save();
  response.cookie("mentor_session", signAccessToken(user), getSessionCookieOptions());
  await AuditLog.create({
    actor: user._id,
    actorRole: user.role,
    action: "user.password_changed",
    entityType: "User",
    entityId: user._id.toString(),
    summary: "Student changed their account password.",
  });
  response.json({ message: "Password changed successfully." });
});

router.get("/student/mentoring-history", async (request, response) => {
  const ownProfile = await getOwnProfile(request.authUser, response);
  if (!ownProfile) return;
  const allowedFilters = new Set(["from", "to", "status", "type", "upcoming", "page", "pageSize"]);
  const unsupported = Object.keys(request.query).find((key) => !allowedFilters.has(key));
  if (unsupported) {
    response.status(400).json({
      status: "error",
      message: `Unsupported mentoring-history filter: ${unsupported}.`,
    });
    return;
  }
  const statuses = ["Scheduled", "Completed", "Cancelled"];
  const types = ["Academic Guidance", "Attendance Discussion", "Career Guidance", "General Mentoring", "Other"];
  if (request.query.status !== undefined && !statuses.includes(request.query.status)) {
    response.status(400).json({ status: "error", message: "Invalid session status filter." });
    return;
  }
  if (
    request.query.upcoming === "true" &&
    request.query.status !== undefined &&
    request.query.status !== "Scheduled"
  ) {
    response.status(400).json({
      status: "error",
      message: "Upcoming sessions can only be filtered with Scheduled status.",
    });
    return;
  }
  if (request.query.type !== undefined && !types.includes(request.query.type)) {
    response.status(400).json({ status: "error", message: "Invalid session type filter." });
    return;
  }
  if (request.query.upcoming !== undefined && !["true", "false"].includes(request.query.upcoming)) {
    response.status(400).json({ status: "error", message: "upcoming must be true or false." });
    return;
  }
  const parseDate = (value) => {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value
      ? null
      : parsed;
  };
  const from = request.query.from === undefined ? null : parseDate(request.query.from);
  const to = request.query.to === undefined ? null : parseDate(request.query.to);
  if (request.query.from !== undefined && !from) {
    response.status(400).json({ status: "error", message: "from must be a valid YYYY-MM-DD date." });
    return;
  }
  if (request.query.to !== undefined && !to) {
    response.status(400).json({ status: "error", message: "to must be a valid YYYY-MM-DD date." });
    return;
  }
  if (from && to && from > to) {
    response.status(400).json({ status: "error", message: "from cannot be later than to." });
    return;
  }
  const parsePage = (value, fallback, maximum) => {
    if (value === undefined) return fallback;
    if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed >= 1 && parsed <= maximum ? parsed : null;
  };
  const page = parsePage(request.query.page, 1, 100000);
  const pageSize = parsePage(request.query.pageSize, 10, 50);
  if (page === null || pageSize === null) {
    response.status(400).json({ status: "error", message: "page and pageSize must be positive integers; pageSize cannot exceed 50." });
    return;
  }
  const filter = { student: request.authUser._id };
  if (request.query.status !== undefined) filter.status = request.query.status;
  if (request.query.type !== undefined) filter.type = request.query.type;
  const sessionDateFilter = {};
  if (from) sessionDateFilter.$gte = from;
  if (to) sessionDateFilter.$lt = new Date(to.getTime() + 24 * 60 * 60 * 1000);
  if (request.query.upcoming === "true") {
    sessionDateFilter.$gte = new Date();
    filter.status = "Scheduled";
  } else if (request.query.upcoming === "false") {
    sessionDateFilter.$lt = new Date();
  }
  if (Object.keys(sessionDateFilter).length) filter.sessionDate = sessionDateFilter;
  const [sessions, total] = await Promise.all([
    MentoringSession.find(filter)
      .select("mentor sessionDate sessionEnd type status sessionMode location meetingLink studentVisibleSummary actionPlan followUpDate followUpCompleted studentFeedback")
      .populate("mentor", "name email")
      .sort({ sessionDate: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    MentoringSession.countDocuments(filter),
  ]);
  response.json({
    sessions: sessions.map(safeSession),
    pagination: { page, pageSize, total, pages: Math.ceil(total / pageSize) },
  });
});

router.post("/student/mentoring-sessions/:sessionId/feedback", requireCsrf, async (request, response) => {
  const ownProfile = await getOwnProfile(request.authUser, response);
  if (!ownProfile) return;
  if (!mongoose.isValidObjectId(request.params.sessionId)) {
    response.status(404).json({ status: "error", message: "Mentoring session not found." });
    return;
  }
  const body = request.body && typeof request.body === "object" && !Array.isArray(request.body)
    ? request.body
    : {};
  const unsupported = Object.keys(body).find((field) => !["rating", "comment"].includes(field));
  if (unsupported) {
    response.status(400).json({ status: "error", message: `Unsupported field: ${unsupported}.` });
    return;
  }
  if (!Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5) {
    response.status(400).json({ status: "error", message: "Rating must be an integer from 1 to 5." });
    return;
  }
  if (body.comment !== undefined && (
    typeof body.comment !== "string" ||
    body.comment.trim().length > 2000
  )) {
    response.status(400).json({ status: "error", message: "Comment must be 2000 characters or fewer." });
    return;
  }
  const session = await MentoringSession.findOne({
    _id: request.params.sessionId,
    student: request.authUser._id,
  });
  if (!session) {
    response.status(404).json({ status: "error", message: "Mentoring session not found." });
    return;
  }
  if (session.status !== "Completed") {
    response.status(409).json({ status: "error", message: "Feedback is available after a session is completed." });
    return;
  }
  if (session.studentFeedback) {
    response.status(409).json({ status: "error", message: "Feedback has already been submitted for this session." });
    return;
  }
  session.studentFeedback = {
    rating: body.rating,
    comment: body.comment?.trim() ?? "",
    submittedAt: new Date(),
  };
  await session.save();
  await AuditLog.create({
    actor: request.authUser._id,
    actorRole: request.authUser.role,
    action: "mentoring-session.feedback_submitted",
    entityType: "MentoringSession",
    entityId: idOf(session),
    summary: "Student submitted feedback for a completed mentoring session.",
  });
  response.status(201).json({
    feedback: {
      rating: session.studentFeedback.rating,
      comment: session.studentFeedback.comment,
      submittedAt: session.studentFeedback.submittedAt,
    },
  });
});

router.get("/student/risk-explanation", async (request, response) => {
  const unsupported = Object.keys(request.query)[0];
  if (unsupported) {
    response.status(400).json({
      status: "error",
      message: `Unsupported assessment filter: ${unsupported}.`,
    });
    return;
  }
  const ownProfile = await getOwnProfile(request.authUser, response);
  if (!ownProfile) return;
  const assessment = await recalculateSupportRiskAssessment(ownProfile.student);
  response.json({ assessment: safeSupportRiskAssessment(assessment) });
});

export default router;
