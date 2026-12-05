import { Router } from "express";
import mongoose from "mongoose";
import AuditLog from "../models/AuditLog.js";
import Department from "../models/Department.js";
import DepartmentAnnouncement from "../models/DepartmentAnnouncement.js";
import DepartmentObservation from "../models/DepartmentObservation.js";
import Faculty from "../models/Faculty.js";
import InstitutionAnnouncement from "../models/InstitutionAnnouncement.js";
import Notification from "../models/Notification.js";
import Student from "../models/Student.js";
import User from "../models/User.js";
import { createNotification } from "../services/notifications.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { requireCsrf } from "../middleware/csrf.js";

const router = Router();

function fail(response, status, message) {
  response.status(status).json({ status: "error", message });
}

function idOf(value) {
  return value?._id?.toString?.() ?? value?.toString?.() ?? null;
}

function validateText(value, label, maximum) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum) {
    return `${label} must contain 1 to ${maximum} characters.`;
  }
  if ([...value].some((character) => {
    const code = character.charCodeAt(0);
    return (code < 32 && ![9, 10, 13].includes(code)) || code === 127;
  })) {
    return `${label} contains unsupported control characters.`;
  }
  return null;
}

async function departmentForUser(request, response) {
  const { authUser } = request;
  let departmentId = idOf(authUser.department);
  if (authUser.role === "Student") {
    const student = await Student.findOne({ user: authUser._id, status: "active" })
      .select("department")
      .lean();
    departmentId = idOf(student?.department);
  } else if (authUser.role === "Faculty/Mentor") {
    const faculty = await Faculty.findOne({ user: authUser._id, status: "active" })
      .select("department")
      .lean();
    departmentId = idOf(faculty?.department);
  }
  if (!departmentId || !mongoose.isValidObjectId(departmentId)) {
    fail(response, 403, "Your account must be linked to an active department.");
    return null;
  }
  const department = await Department.findOne({ _id: departmentId, status: "active" })
    .select("name code")
    .lean();
  if (!department) {
    fail(response, 403, "Your department is unavailable.");
    return null;
  }
  return department;
}

function safeAnnouncement(item) {
  return {
    id: idOf(item),
    title: item.title,
    body: item.body,
    audience: item.audience,
    publishedAt: item.publishedAt,
    expiresAt: item.expiresAt,
    createdAt: item.createdAt,
    createdBy: item.createdBy?.name ?? null,
  };
}

function safeObservation(item) {
  return {
    id: idOf(item),
    title: item.title,
    body: item.body,
    createdAt: item.createdAt,
    createdBy: item.createdBy?.name ?? null,
  };
}

function safeInstitutionAnnouncement(item) {
  return {
    id: idOf(item),
    title: item.title,
    body: item.body,
    audience: item.audience,
    publishedAt: item.publishedAt,
    expiresAt: item.expiresAt,
    createdAt: item.createdAt,
    createdBy: item.createdBy?.name ?? null,
  };
}

async function writeAudit(request, action, entityType, entityId, summary) {
  await AuditLog.create({
    actor: request.authUser._id,
    actorRole: request.authUser.role,
    action,
    entityType,
    entityId: idOf(entityId),
    summary,
  });
}

router.get(
  "/department/announcements",
  requireAuth,
  requireRole("HOD", "Faculty/Mentor", "Student"),
  async (request, response) => {
    const unsupported = Object.keys(request.query).find((key) => key !== "limit");
    if (unsupported) return fail(response, 400, `Unsupported announcement filter: ${unsupported}.`);
    const limit = request.query.limit === undefined ? 50 : Number(request.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return fail(response, 400, "limit must be an integer between 1 and 100.");
    }
    const department = await departmentForUser(request, response);
    if (!department) return;
    const now = new Date();
    const audience = request.authUser.role === "Student"
      ? { $in: ["students", "all"] }
      : request.authUser.role === "Faculty/Mentor"
        ? { $in: ["mentors", "all"] }
        : { $in: ["students", "mentors", "all"] };
    const announcements = await DepartmentAnnouncement.find({
      department: department._id,
      active: true,
      publishedAt: { $lte: now },
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
      audience,
    })
      .populate("createdBy", "name")
      .sort({ publishedAt: -1, _id: -1 })
      .limit(limit)
      .lean();
    response.json({
      department: { id: idOf(department), name: department.name, code: department.code },
      announcements: announcements.map(safeAnnouncement),
    });
  },
);

router.post(
  "/department/announcements",
  requireAuth,
  requireRole("HOD"),
  requireCsrf,
  async (request, response) => {
    const body = request.body ?? {};
    const unsupported = Object.keys(body).find(
      (field) => !["title", "body", "audience", "expiresAt"].includes(field),
    );
    if (unsupported) return fail(response, 400, `Unsupported announcement field: ${unsupported}.`);
    const titleError = validateText(body.title, "title", 120);
    if (titleError) return fail(response, 400, titleError);
    const bodyError = validateText(body.body, "body", 3000);
    if (bodyError) return fail(response, 400, bodyError);
    const audience = body.audience ?? "all";
    if (!["students", "mentors", "all"].includes(audience)) {
      return fail(response, 400, "audience must be students, mentors, or all.");
    }
    let expiresAt = null;
    if (body.expiresAt !== undefined && body.expiresAt !== null && body.expiresAt !== "") {
      if (typeof body.expiresAt !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.expiresAt)) {
        return fail(response, 400, "expiresAt must use YYYY-MM-DD format.");
      }
      expiresAt = new Date(`${body.expiresAt}T23:59:59.999Z`);
      if (Number.isNaN(expiresAt.getTime()) || expiresAt.toISOString().slice(0, 10) !== body.expiresAt) {
        return fail(response, 400, "expiresAt must be a valid calendar date.");
      }
      if (expiresAt <= new Date()) return fail(response, 400, "expiresAt must be in the future.");
    }
    const department = await departmentForUser(request, response);
    if (!department) return;
    const announcement = await DepartmentAnnouncement.create({
      department: department._id,
      createdBy: request.authUser._id,
      title: body.title.trim(),
      body: body.body.trim(),
      audience,
      expiresAt,
    });
    await writeAudit(
      request,
      "department.announcement.create",
      "DepartmentAnnouncement",
      announcement._id,
      `Published a department announcement: ${announcement.title}.`,
    );
    const roles = audience === "all"
      ? ["Student", "Faculty/Mentor", "HOD"]
      : audience === "students"
        ? ["Student"]
        : ["Faculty/Mentor"];
    const recipients = await User.find({
      department: department._id,
      status: "active",
      role: { $in: roles },
      _id: { $ne: request.authUser._id },
    }).select("_id").lean();
    await Promise.all(recipients.map(({ _id: recipient }) => createNotification({
      recipient,
      type: "department_announcement",
      title: announcement.title,
      message: announcement.body.slice(0, 300),
      resourceType: "DepartmentAnnouncement",
      resourceId: announcement._id,
      eventKey: `department-announcement:${idOf(announcement)}:${idOf(recipient)}`,
    })));
    response.status(201).json({ announcement: safeAnnouncement(announcement) });
  },
);

router.post(
  "/department/announcements/:announcementId/deactivate",
  requireAuth,
  requireRole("HOD"),
  requireCsrf,
  async (request, response) => {
    if (!mongoose.isValidObjectId(request.params.announcementId)) {
      return fail(response, 404, "Announcement not found.");
    }
    const department = await departmentForUser(request, response);
    if (!department) return;
    const announcement = await DepartmentAnnouncement.findOneAndUpdate(
      {
        _id: request.params.announcementId,
        department: department._id,
        active: true,
      },
      { $set: { active: false } },
      { new: true },
    );
    if (!announcement) return fail(response, 404, "Active announcement not found.");
    await writeAudit(
      request,
      "department.announcement.deactivate",
      "DepartmentAnnouncement",
      announcement._id,
      `Deactivated department announcement: ${announcement.title}.`,
    );
    await Notification.updateMany(
      { resourceType: "DepartmentAnnouncement", resourceId: announcement._id, readAt: null },
      { $set: { readAt: new Date() } },
    );
    response.json({ status: "ok", id: idOf(announcement) });
  },
);

router.get(
  "/institution/announcements",
  requireAuth,
  requireRole("Principal", "HOD", "Faculty/Mentor", "Student"),
  async (request, response) => {
    const unsupported = Object.keys(request.query).find((key) => key !== "limit");
    if (unsupported) return fail(response, 400, `Unsupported announcement filter: ${unsupported}.`);
    const limit = request.query.limit === undefined ? 50 : Number(request.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return fail(response, 400, "limit must be an integer between 1 and 100.");
    }
    const now = new Date();
    const audience = request.authUser.role === "Student"
      ? { $in: ["students", "all"] }
      : request.authUser.role === "Faculty/Mentor"
        ? { $in: ["mentors", "all"] }
        : request.authUser.role === "HOD"
          ? { $in: ["hods", "all"] }
          : { $in: ["students", "mentors", "hods", "all"] };
    const announcements = await InstitutionAnnouncement.find({
      active: true,
      publishedAt: { $lte: now },
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
      audience,
    })
      .populate("createdBy", "name")
      .sort({ publishedAt: -1, _id: -1 })
      .limit(limit)
      .lean();
    response.json({ announcements: announcements.map(safeInstitutionAnnouncement) });
  },
);

router.post(
  "/institution/announcements",
  requireAuth,
  requireRole("Principal"),
  requireCsrf,
  async (request, response) => {
    const body = request.body ?? {};
    const unsupported = Object.keys(body).find(
      (field) => !["title", "body", "audience", "expiresAt"].includes(field),
    );
    if (unsupported) return fail(response, 400, `Unsupported announcement field: ${unsupported}.`);
    const titleError = validateText(body.title, "title", 120);
    if (titleError) return fail(response, 400, titleError);
    const bodyError = validateText(body.body, "body", 3000);
    if (bodyError) return fail(response, 400, bodyError);
    const audience = body.audience ?? "all";
    if (!["all", "students", "mentors", "hods"].includes(audience)) {
      return fail(response, 400, "audience must be all, students, mentors, or hods.");
    }
    let expiresAt = null;
    if (body.expiresAt !== undefined && body.expiresAt !== null && body.expiresAt !== "") {
      if (typeof body.expiresAt !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.expiresAt)) {
        return fail(response, 400, "expiresAt must use YYYY-MM-DD format.");
      }
      expiresAt = new Date(`${body.expiresAt}T23:59:59.999Z`);
      if (Number.isNaN(expiresAt.getTime()) || expiresAt.toISOString().slice(0, 10) !== body.expiresAt) {
        return fail(response, 400, "expiresAt must be a valid calendar date.");
      }
      if (expiresAt <= new Date()) return fail(response, 400, "expiresAt must be in the future.");
    }
    const announcement = await InstitutionAnnouncement.create({
      createdBy: request.authUser._id,
      title: body.title.trim(),
      body: body.body.trim(),
      audience,
      expiresAt,
    });
    await writeAudit(
      request,
      "institution.announcement.create",
      "InstitutionAnnouncement",
      announcement._id,
      `Published an institutional announcement: ${announcement.title}.`,
    );
    const roles = audience === "all"
      ? ["Student", "Faculty/Mentor", "HOD"]
      : audience === "students"
        ? ["Student"]
        : audience === "mentors"
          ? ["Faculty/Mentor"]
          : ["HOD"];
    const recipients = await User.find({
      status: "active",
      role: { $in: roles },
    }).select("_id").lean();
    await Promise.all(recipients.map(({ _id: recipient }) => createNotification({
      recipient,
      type: "institution_announcement",
      title: announcement.title,
      message: announcement.body.slice(0, 300),
      resourceType: "InstitutionAnnouncement",
      resourceId: announcement._id,
      eventKey: `institution-announcement:${idOf(announcement)}:${idOf(recipient)}`,
    })));
    response.status(201).json({ announcement: safeInstitutionAnnouncement(announcement) });
  },
);

router.post(
  "/institution/announcements/:announcementId/deactivate",
  requireAuth,
  requireRole("Principal"),
  requireCsrf,
  async (request, response) => {
    if (!mongoose.isValidObjectId(request.params.announcementId)) {
      return fail(response, 404, "Announcement not found.");
    }
    const announcement = await InstitutionAnnouncement.findOneAndUpdate(
      { _id: request.params.announcementId, active: true },
      { $set: { active: false } },
      { new: true },
    );
    if (!announcement) return fail(response, 404, "Active announcement not found.");
    await writeAudit(
      request,
      "institution.announcement.deactivate",
      "InstitutionAnnouncement",
      announcement._id,
      `Deactivated institutional announcement: ${announcement.title}.`,
    );
    await Notification.updateMany(
      { resourceType: "InstitutionAnnouncement", resourceId: announcement._id, readAt: null },
      { $set: { readAt: new Date() } },
    );
    response.json({ status: "ok", id: idOf(announcement) });
  },
);

router.get(
  "/department/observations",
  requireAuth,
  requireRole("HOD"),
  async (request, response) => {
    const unsupported = Object.keys(request.query).find((key) => key !== "limit");
    if (unsupported) return fail(response, 400, `Unsupported observation filter: ${unsupported}.`);
    const limit = request.query.limit === undefined ? 50 : Number(request.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return fail(response, 400, "limit must be an integer between 1 and 100.");
    }
    const department = await departmentForUser(request, response);
    if (!department) return;
    const observations = await DepartmentObservation.find({ department: department._id })
      .populate("createdBy", "name")
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .lean();
    response.json({ observations: observations.map(safeObservation) });
  },
);

router.post(
  "/department/observations",
  requireAuth,
  requireRole("HOD"),
  requireCsrf,
  async (request, response) => {
    const body = request.body ?? {};
    const unsupported = Object.keys(body).find((field) => !["title", "body"].includes(field));
    if (unsupported) return fail(response, 400, `Unsupported observation field: ${unsupported}.`);
    const titleError = validateText(body.title, "title", 120);
    if (titleError) return fail(response, 400, titleError);
    const bodyError = validateText(body.body, "body", 3000);
    if (bodyError) return fail(response, 400, bodyError);
    const department = await departmentForUser(request, response);
    if (!department) return;
    const observation = await DepartmentObservation.create({
      department: department._id,
      createdBy: request.authUser._id,
      title: body.title.trim(),
      body: body.body.trim(),
    });
    await writeAudit(
      request,
      "department.observation.create",
      "DepartmentObservation",
      observation._id,
      `Recorded a department observation: ${observation.title}.`,
    );
    response.status(201).json({ observation: safeObservation(observation) });
  },
);

export default router;
