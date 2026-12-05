import { createHash, randomBytes } from "node:crypto";
import { Router } from "express";
import mongoose from "mongoose";
import AcademicSettings from "../models/AcademicSettings.js";
import AuditLog from "../models/AuditLog.js";
import Department from "../models/Department.js";
import Faculty from "../models/Faculty.js";
import MentorAssignment from "../models/MentorAssignment.js";
import Student from "../models/Student.js";
import User, { USER_ROLES } from "../models/User.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { requireCsrf } from "../middleware/csrf.js";

const router = Router();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const manageableRoles = Object.freeze(
  USER_ROLES.filter((role) => role !== "Admin" && role !== "Student"),
);
const pageSizeMaximum = 100;

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function pagination(request) {
  const page = Math.max(1, Number.parseInt(request.query.page, 10) || 1);
  const limit = Math.min(
    pageSizeMaximum,
    Math.max(1, Number.parseInt(request.query.limit, 10) || 20),
  );
  return { page, limit, skip: (page - 1) * limit };
}

function pageResult(items, total, page, limit) {
  return {
    items,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  };
}

function validStatus(value) {
  return value === "active" || value === "inactive";
}

function validObjectId(value) {
  return mongoose.isValidObjectId(value);
}

function safeDepartment(department) {
  return {
    id: department._id.toString(),
    name: department.name,
    code: department.code,
    description: department.description,
    status: department.status,
    hod: department.hod
      ? {
          id: department.hod._id.toString(),
          name: department.hod.name,
          email: department.hod.email,
        }
      : null,
    createdAt: department.createdAt,
    updatedAt: department.updatedAt,
  };
}

function safeUser(user) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    department: user.department?._id?.toString?.() ?? user.department?.toString?.() ?? null,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

async function audit(request, action, entityType, entityId, summary) {
  await AuditLog.create({
    actor: request.authUser._id,
    actorRole: request.authUser.role,
    action,
    entityType,
    entityId: entityId.toString(),
    summary,
  });
}

export function shouldRevokeMentorAssignments({
  originalRole,
  originalStatus,
  originalDepartmentId,
  role,
  status,
  departmentId,
}) {
  return originalRole === "Faculty/Mentor" && (
    role !== "Faculty/Mentor" ||
    status !== "active" ||
    originalStatus !== status ||
    originalDepartmentId !== (departmentId?.toString?.() ?? null)
  );
}

export async function revokeActiveMentorAssignments(
  mentorId,
  models = { MentorAssignment, Faculty, Student },
) {
  const assignments = await models.MentorAssignment.find({
    mentor: mentorId,
    active: true,
  }).select("_id facultyProfile studentProfile student");
  let modifiedCount = 0;
  for (const assignment of assignments) {
    const result = await models.MentorAssignment.updateOne(
      { _id: assignment._id, mentor: mentorId, active: true },
      { $set: { active: false, status: "inactive" } },
    );
    if (result.modifiedCount !== 1 && result.nModified !== 1) continue;

    modifiedCount += 1;
    if (assignment.facultyProfile) {
      const facultyResult = await models.Faculty.updateOne(
        { _id: assignment.facultyProfile, assignedMenteeCount: { $gt: 0 } },
        { $inc: { assignedMenteeCount: -1 } },
      );
      if (facultyResult.modifiedCount !== 1 && facultyResult.nModified !== 1) {
        throw new Error("Unable to reconcile mentor capacity after assignment deactivation.");
      }
    }

    const studentFilter = assignment.studentProfile
      ? { studentProfile: assignment.studentProfile }
      : { student: assignment.student };
    if (!(await models.MentorAssignment.exists({ ...studentFilter, active: true }))) {
      await models.Student.updateOne(
        assignment.studentProfile
          ? { _id: assignment.studentProfile }
          : { user: assignment.student },
        { $set: { hasActiveMentor: false } },
      );
    }
  }
  return { modifiedCount };
}

export async function synchronizeMentorProfile(
  user,
  FacultyModel = Faculty,
) {
  const faculty = await FacultyModel.findOne({ user: user._id }).select("_id");
  if (!faculty) return;
  const update = user.role === "Faculty/Mentor" && user.status === "active"
    ? { department: user.department, status: "active" }
    : { status: "inactive" };
  const result = await FacultyModel.updateOne({ _id: faculty._id }, { $set: update });
  if (result.matchedCount === 0 && result.n === 0) {
    throw new Error("Unable to synchronize the linked faculty profile with its account.");
  }
}

function validateDepartmentInput(body, { partial = false } = {}) {
  const fields = ["name", "code", "description", "hod", "status"];
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "A JSON object is required.";
  }
  const unknown = Object.keys(body).filter((key) => !fields.includes(key));
  if (unknown.length) return `Unsupported field: ${unknown[0]}.`;
  if (!partial && (!body.name || !body.code)) {
    return "Department name and code are required.";
  }
  if (body.name !== undefined && (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 100)) {
    return "Department name must contain 1 to 100 characters.";
  }
  if (body.code !== undefined && (typeof body.code !== "string" || !/^[a-z0-9-]{2,20}$/i.test(body.code.trim()))) {
    return "Department code must be 2 to 20 letters, numbers, or hyphens.";
  }
  if (body.description !== undefined && (typeof body.description !== "string" || body.description.length > 500)) {
    return "Description must be 500 characters or fewer.";
  }
  if (body.hod !== undefined && body.hod !== null && !validObjectId(body.hod)) {
    return "HOD reference must be a valid user ID or null.";
  }
  if (body.status !== undefined && !validStatus(body.status)) {
    return "Status must be active or inactive.";
  }
  return null;
}

export function validateUserInput(body, { partial = false } = {}) {
  const fields = ["name", "email", "role", "department", "status"];
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "A JSON object is required.";
  }
  const unknown = Object.keys(body).filter((key) => !fields.includes(key));
  if (unknown.length) return `Unsupported field: ${unknown[0]}.`;
  if (!partial && (!body.name || !body.email || !body.role)) {
    return "Name, institutional email, and role are required.";
  }
  if (body.name !== undefined && (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 120)) {
    return "Name must contain 1 to 120 characters.";
  }
  if (body.email !== undefined && (typeof body.email !== "string" || body.email.length > 254 || !emailPattern.test(body.email.trim()))) {
    return "Enter a valid institutional email address.";
  }
  if (body.role !== undefined && !manageableRoles.includes(body.role)) {
    return "Role must be Principal, HOD, or Faculty/Mentor. Manage student accounts through Student Management.";
  }
  if (body.department !== undefined && body.department !== null && !validObjectId(body.department)) {
    return "Department must be a valid department ID or null.";
  }
  if (body.status !== undefined && !validStatus(body.status)) {
    return "Status must be active or inactive.";
  }
  return null;
}

async function validateDepartmentHod(hodId, departmentId = null) {
  if (hodId == null) return { valid: true, hod: null };
  const hod = await User.findById(hodId).select("name email role department status");
  if (!hod || hod.role !== "HOD" || hod.status !== "active") {
    return { valid: false, message: "HOD must reference an active HOD account." };
  }
  if (departmentId && hod.department?.toString() !== departmentId.toString()) {
    return { valid: false, message: "HOD must belong to this department." };
  }
  const existingAssignment = await Department.exists({
    hod: hod._id,
    ...(departmentId ? { _id: { $ne: departmentId } } : {}),
  });
  if (existingAssignment) {
    return { valid: false, message: "This HOD is already assigned to another department." };
  }
  return { valid: true, hod };
}

async function validateUserDepartment(role, departmentId) {
  if (["HOD", "Faculty/Mentor", "Student"].includes(role) && !departmentId) {
    return { valid: false, message: `${role} accounts must belong to a department.` };
  }
  if (departmentId) {
    const department = await Department.findById(departmentId).select("status");
    if (!department || department.status !== "active") {
      return { valid: false, message: "Select an existing active department." };
    }
  }
  if (["Principal"].includes(role) && departmentId) {
    return { valid: false, message: "Principal accounts cannot be assigned to a department." };
  }
  return { valid: true };
}

router.use((request, response, next) => {
  const isManagementPath =
    /^\/(?:admin\/dashboard|dashboard|departments(?:\/|$)|users(?:\/|$)|academic-settings(?:\/|$))/.test(
      request.path,
    );
  if (!isManagementPath) return next();
  const isPrincipalDepartmentRead =
    request.path === "/departments" && ["GET", "HEAD"].includes(request.method);
  return requireAuth(request, response, () => {
    if (isPrincipalDepartmentRead && request.authUser.role === "Principal") return next();
    return requireRole("Admin")(request, response, () => {
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
        return requireCsrf(request, response, next);
      }
      return next();
    });
  });
});

router.get("/dashboard", async (_request, response) => {
  const [
    students,
    faculty,
    departments,
    activeAccounts,
    activeMentorAssignments,
    recentActivity,
  ] = await Promise.all([
    User.countDocuments({ role: "Student" }),
    User.countDocuments({ role: "Faculty/Mentor" }),
    Department.countDocuments({}),
    User.countDocuments({ status: "active" }),
    MentorAssignment.countDocuments({ active: true }),
    AuditLog.find().sort({ createdAt: -1 }).limit(8).populate("actor", "name role").lean(),
  ]);

  response.json({
    counts: { students, faculty, departments, activeAccounts, activeMentorAssignments },
    recentActivity: recentActivity.map((event) => ({
      id: event._id.toString(),
      actor: event.actor ? { name: event.actor.name, role: event.actor.role } : null,
      action: event.action,
      entityType: event.entityType,
      entityId: event.entityId,
      summary: event.summary,
      createdAt: event.createdAt,
    })),
  });
});

router.get("/admin/dashboard", async (_request, response) => {
  const [
    students,
    faculty,
    departments,
    activeAccounts,
    activeMentorAssignments,
    studentsWithoutMentors,
    inactiveAccounts,
    recentActivity,
  ] = await Promise.all([
    Student.countDocuments({}),
    Faculty.countDocuments({}),
    Department.countDocuments({}),
    User.countDocuments({ status: "active" }),
    MentorAssignment.countDocuments({ active: true }),
    Student.countDocuments({ status: "active", hasActiveMentor: { $ne: true } }),
    User.countDocuments({ status: "inactive" }),
    AuditLog.find().sort({ createdAt: -1 }).limit(8).populate("actor", "name role").lean(),
  ]);
  response.json({
    counts: {
      students,
      faculty,
      departments,
      activeAccounts,
      activeMentorAssignments,
      studentsWithoutMentors,
      accountsRequiringAttention: inactiveAccounts,
    },
    recentActivity: recentActivity.map((event) => ({
      id: event._id.toString(),
      actor: event.actor ? { name: event.actor.name, role: event.actor.role } : null,
      action: event.action,
      entityType: event.entityType,
      entityId: event.entityId,
      summary: event.summary,
      createdAt: event.createdAt,
    })),
  });
});

router.get("/departments", async (request, response) => {
  const { page, limit, skip } = pagination(request);
  const filter = {};
  if (request.query.status && !validStatus(request.query.status)) {
    response.status(400).json({ status: "error", message: "Status filter must be active or inactive." });
    return;
  }
  if (request.query.status && validStatus(request.query.status)) filter.status = request.query.status;
  if (request.query.search) {
    const search = new RegExp(escapeRegex(String(request.query.search).slice(0, 100)), "i");
    filter.$or = [{ name: search }, { code: search }];
  }
  const [departments, total] = await Promise.all([
    Department.find(filter)
      .sort({ name: 1 })
      .skip(skip)
      .limit(limit)
      .populate("hod", "name email")
      .lean(),
    Department.countDocuments(filter),
  ]);
  response.json(pageResult(departments.map((item) => safeDepartment(item)), total, page, limit));
});

router.post("/departments", async (request, response) => {
  const validationError = validateDepartmentInput(request.body);
  if (validationError) {
    response.status(400).json({ status: "error", message: validationError });
    return;
  }
  const hod = await validateDepartmentHod(request.body.hod);
  if (!hod.valid) {
    response.status(400).json({ status: "error", message: hod.message });
    return;
  }

  const department = await Department.create({
    name: request.body.name.trim(),
    code: request.body.code.trim().toUpperCase(),
    description: request.body.description?.trim() ?? "",
    hod: hod.hod?._id ?? null,
    status: request.body.status ?? "active",
  });
  await audit(request, "department.created", "Department", department._id, `Created department ${department.code}.`);
  const result = await Department.findById(department._id).populate("hod", "name email").lean();
  response.status(201).json({ department: safeDepartment(result) });
});

router.get("/departments/:id", async (request, response) => {
  if (!validObjectId(request.params.id)) {
    response.status(404).json({ status: "error", message: "Department not found." });
    return;
  }
  const department = await Department.findById(request.params.id).populate("hod", "name email").lean();
  if (!department) {
    response.status(404).json({ status: "error", message: "Department not found." });
    return;
  }
  response.json({ department: safeDepartment(department) });
});

router.patch("/departments/:id", async (request, response) => {
  if (!validObjectId(request.params.id)) {
    response.status(404).json({ status: "error", message: "Department not found." });
    return;
  }
  const validationError = validateDepartmentInput(request.body, { partial: true });
  if (validationError) {
    response.status(400).json({ status: "error", message: validationError });
    return;
  }
  const department = await Department.findById(request.params.id);
  if (!department) {
    response.status(404).json({ status: "error", message: "Department not found." });
    return;
  }
  if (request.body.hod !== undefined) {
    const hod = await validateDepartmentHod(request.body.hod, department._id);
    if (!hod.valid) {
      response.status(400).json({ status: "error", message: hod.message });
      return;
    }
    department.hod = hod.hod?._id ?? null;
  }
  for (const field of ["name", "description", "status"]) {
    if (request.body[field] !== undefined) department[field] = request.body[field].trim?.() ?? request.body[field];
  }
  if (request.body.code !== undefined) department.code = request.body.code.trim().toUpperCase();
  await department.save();
  await audit(request, "department.updated", "Department", department._id, `Updated department ${department.code}.`);
  const updated = await Department.findById(department._id).populate("hod", "name email").lean();
  response.json({ department: safeDepartment(updated) });
});

router.post("/departments/:id/deactivate", async (request, response) => {
  if (!validObjectId(request.params.id)) {
    response.status(404).json({ status: "error", message: "Department not found." });
    return;
  }
  const department = await Department.findById(request.params.id);
  if (!department) {
    response.status(404).json({ status: "error", message: "Department not found." });
    return;
  }
  department.status = "inactive";
  await department.save();
  await audit(request, "department.deactivated", "Department", department._id, `Deactivated department ${department.code}.`);
  response.json({ department: safeDepartment(await Department.findById(department._id).populate("hod", "name email").lean()) });
});

router.get("/users", async (request, response) => {
  const { page, limit, skip } = pagination(request);
  const filter = { role: { $in: manageableRoles } };
  if (request.query.role && !manageableRoles.includes(request.query.role)) {
    response.status(400).json({ status: "error", message: "Role filter is invalid." });
    return;
  }
  if (request.query.status && !validStatus(request.query.status)) {
    response.status(400).json({ status: "error", message: "Status filter must be active or inactive." });
    return;
  }
  if (request.query.department && !validObjectId(request.query.department)) {
    response.status(400).json({ status: "error", message: "Department filter must be a valid department ID." });
    return;
  }
  if (request.query.role && manageableRoles.includes(request.query.role)) filter.role = request.query.role;
  if (request.query.status && validStatus(request.query.status)) filter.status = request.query.status;
  if (request.query.department && validObjectId(request.query.department)) filter.department = request.query.department;
  if (request.query.search) {
    const search = new RegExp(escapeRegex(String(request.query.search).slice(0, 100)), "i");
    filter.$and = [{ $or: [{ name: search }, { email: search }] }];
  }
  const [users, total] = await Promise.all([
    User.find(filter)
      .sort({ name: 1 })
      .skip(skip)
      .limit(limit)
      .populate("department", "name code")
      .lean(),
    User.countDocuments(filter),
  ]);
  response.json(
    pageResult(
      users.map((user) => ({
        ...safeUser(user),
        departmentInfo: user.department
          ? { id: user.department._id.toString(), name: user.department.name, code: user.department.code }
          : null,
      })),
      total,
      page,
      limit,
    ),
  );
});

router.post("/users", async (request, response) => {
  const validationError = validateUserInput(request.body);
  if (validationError) {
    response.status(400).json({ status: "error", message: validationError });
    return;
  }
  const email = request.body.email.trim().toLowerCase();
  if (await User.exists({ email })) {
    response.status(409).json({ status: "error", message: "An account with this email already exists." });
    return;
  }
  const departmentCheck = await validateUserDepartment(request.body.role, request.body.department);
  if (!departmentCheck.valid) {
    response.status(400).json({ status: "error", message: departmentCheck.message });
    return;
  }

  const resetToken = randomBytes(32).toString("base64url");
  const user = await User.create({
    name: request.body.name.trim(),
    email,
    role: request.body.role,
    department: request.body.department ?? null,
    status: request.body.status ?? "active",
    passwordHash: randomBytes(48).toString("base64url"),
    passwordResetTokenHash: createHash("sha256").update(resetToken).digest("hex"),
    passwordResetExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  });
  await audit(request, "user.created", "User", user._id, `Created ${user.role} account ${user.email}.`);
  response.status(201).json({
    user: safeUser(user),
    passwordSetupToken: resetToken,
    passwordSetupExpiresAt: user.passwordResetExpiresAt,
    message: "Account created. Deliver the one-time password setup token securely; it will not be shown again.",
  });
});

router.patch("/users/:id", async (request, response) => {
  if (!validObjectId(request.params.id)) {
    response.status(404).json({ status: "error", message: "Account not found." });
    return;
  }
  const validationError = validateUserInput(request.body, { partial: true });
  if (validationError) {
    response.status(400).json({ status: "error", message: validationError });
    return;
  }
  const user = await User.findOne({ _id: request.params.id, role: { $in: manageableRoles } }).select("+tokenVersion");
  if (!user) {
    response.status(404).json({ status: "error", message: "Account not found." });
    return;
  }
  const originalRole = user.role;
  const originalStatus = user.status;
  const originalDepartmentId = user.department?.toString?.() ?? null;
  const role = request.body.role ?? user.role;
  const departmentId = request.body.department !== undefined ? request.body.department : user.department;
  const departmentCheck = await validateUserDepartment(role, departmentId);
  if (!departmentCheck.valid) {
    response.status(400).json({ status: "error", message: departmentCheck.message });
    return;
  }
  if (request.body.email !== undefined) {
    const email = request.body.email.trim().toLowerCase();
    if (await User.exists({ email, _id: { $ne: user._id } })) {
      response.status(409).json({ status: "error", message: "An account with this email already exists." });
      return;
    }
    user.email = email;
  }
  for (const field of ["name", "role", "status"]) {
    if (request.body[field] !== undefined) user[field] = request.body[field].trim?.() ?? request.body[field];
  }
  if (request.body.department !== undefined) user.department = request.body.department;
  if (user.status === "inactive") user.tokenVersion += 1;
  const shouldRevokeAssignments = shouldRevokeMentorAssignments({
    originalRole,
    originalStatus,
    originalDepartmentId,
    role: user.role,
    status: user.status,
    departmentId: user.department,
  });
  await user.save();
  const revokedAssignments = shouldRevokeAssignments
    ? await revokeActiveMentorAssignments(user._id)
    : null;
  if (
    originalRole === "Faculty/Mentor" ||
    user.role === "Faculty/Mentor"
  ) {
    await synchronizeMentorProfile(user);
  }
  if (
    originalRole === "HOD" &&
    (user.role !== "HOD" ||
      user.status !== "active" ||
      originalDepartmentId !== (user.department?.toString?.() ?? null))
  ) {
    await Department.updateMany({ hod: user._id }, { $set: { hod: null } });
  }
  await audit(
    request,
    user.role !== originalRole ? "user.role_changed" : "user.updated",
    "User",
    user._id,
    user.role !== originalRole
      ? `Changed account role from ${originalRole} to ${user.role}.`
      : `Updated account ${user.email}.`,
  );
  if (revokedAssignments?.modifiedCount > 0) {
    await audit(
      request,
      "assignment.deactivate",
      "User",
      user._id,
      "Deactivated active mentor assignments after an account role, status, or department change.",
    );
  }
  response.json({ user: safeUser(user) });
});

router.post("/users/:id/deactivate", async (request, response) => {
  if (!validObjectId(request.params.id)) {
    response.status(404).json({ status: "error", message: "Account not found." });
    return;
  }
  const user = await User.findOne({ _id: request.params.id, role: { $in: manageableRoles } }).select("+tokenVersion");
  if (!user) {
    response.status(404).json({ status: "error", message: "Account not found." });
    return;
  }
  user.status = "inactive";
  user.tokenVersion += 1;
  user.passwordResetTokenHash = undefined;
  user.passwordResetExpiresAt = undefined;
  await user.save();
  let revokedAssignments = null;
  if (user.role === "Faculty/Mentor") {
    revokedAssignments = await revokeActiveMentorAssignments(user._id);
    await synchronizeMentorProfile(user);
  }
  if (user.role === "HOD") {
    await Department.updateMany({ hod: user._id }, { $set: { hod: null } });
  }
  await audit(request, "user.deactivated", "User", user._id, `Deactivated account ${user.email}.`);
  if (revokedAssignments?.modifiedCount > 0) {
    await audit(
      request,
      "assignment.deactivate",
      "User",
      user._id,
      "Deactivated active mentor assignments after account deactivation.",
    );
  }
  response.json({ user: safeUser(user) });
});

router.post("/users/:id/password-reset", async (request, response) => {
  if (!validObjectId(request.params.id)) {
    response.status(404).json({ status: "error", message: "Account not found." });
    return;
  }
  const user = await User.findOne({ _id: request.params.id, role: { $in: manageableRoles }, status: "active" });
  if (!user) {
    response.status(404).json({ status: "error", message: "Active account not found." });
    return;
  }
  const resetToken = randomBytes(32).toString("base64url");
  user.passwordResetTokenHash = createHash("sha256").update(resetToken).digest("hex");
  user.passwordResetExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await user.save();
  await audit(request, "user.password_reset_issued", "User", user._id, `Issued password setup token for ${user.email}.`);
  response.json({
    passwordSetupToken: resetToken,
    passwordSetupExpiresAt: user.passwordResetExpiresAt,
    message: "Deliver the one-time password setup token securely; it will not be shown again.",
  });
});

router.get("/academic-settings", async (_request, response) => {
  const settings = await AcademicSettings.findOne().sort({ updatedAt: -1 }).populate("updatedBy", "name").lean();
  response.json({ settings: settings ? {
    academicYear: settings.academicYear,
    semester: settings.semester,
    enrollmentStatus: settings.enrollmentStatus,
    minimumAttendancePercentage: settings.minimumAttendancePercentage ?? null,
    updatedAt: settings.updatedAt,
    updatedBy: settings.updatedBy?.name ?? null,
  } : null });
});

router.put("/academic-settings", async (request, response) => {
  const allowed = ["academicYear", "semester", "enrollmentStatus", "minimumAttendancePercentage"];
  const unknown = Object.keys(request.body ?? {}).filter((key) => !allowed.includes(key));
  if (unknown.length) {
    response.status(400).json({ status: "error", message: `Unsupported field: ${unknown[0]}.` });
    return;
  }
  const { academicYear, semester, enrollmentStatus, minimumAttendancePercentage } = request.body ?? {};
  if (!/^\d{4}-\d{4}$/.test(academicYear ?? "")) {
    response.status(400).json({ status: "error", message: "Academic year must use the YYYY-YYYY format." });
    return;
  }
  if (!semester || typeof semester !== "string" || semester.trim().length > 40) {
    response.status(400).json({ status: "error", message: "Enter a semester of up to 40 characters." });
    return;
  }
  if (!["open", "closed"].includes(enrollmentStatus)) {
    response.status(400).json({ status: "error", message: "Enrollment status must be open or closed." });
    return;
  }
  if (
    minimumAttendancePercentage !== undefined &&
    minimumAttendancePercentage !== null &&
    (typeof minimumAttendancePercentage !== "number" ||
      !Number.isFinite(minimumAttendancePercentage) ||
      minimumAttendancePercentage < 1 ||
      minimumAttendancePercentage > 100)
  ) {
    response.status(400).json({
      status: "error",
      message: "Minimum attendance must be between 1 and 100 percent, or left unconfigured.",
    });
    return;
  }
  let settings = await AcademicSettings.findOne().sort({ updatedAt: -1 });
  if (settings) {
    settings.academicYear = academicYear;
    settings.semester = semester.trim();
    settings.enrollmentStatus = enrollmentStatus;
    settings.minimumAttendancePercentage = minimumAttendancePercentage ?? null;
    settings.updatedBy = request.authUser._id;
    await settings.save();
  } else {
    settings = await AcademicSettings.create({
      academicYear,
      semester: semester.trim(),
      enrollmentStatus,
      minimumAttendancePercentage: minimumAttendancePercentage ?? null,
      updatedBy: request.authUser._id,
    });
  }
  await audit(request, "academic_settings.updated", "AcademicSettings", settings._id, `Updated academic settings for ${settings.academicYear}, ${settings.semester}.`);
  response.status(200).json({ settings: {
    academicYear: settings.academicYear,
    semester: settings.semester,
    enrollmentStatus: settings.enrollmentStatus,
    minimumAttendancePercentage: settings.minimumAttendancePercentage ?? null,
    updatedAt: settings.updatedAt,
  } });
});

export default router;
