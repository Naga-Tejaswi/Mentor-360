import { Router } from "express";
import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import AcademicSettings from "../models/AcademicSettings.js";
import AuditLog from "../models/AuditLog.js";
import AcademicRecord from "../models/AcademicRecord.js";
import Department from "../models/Department.js";
import Faculty from "../models/Faculty.js";
import MentorAssignment from "../models/MentorAssignment.js";
import SemesterResult from "../models/SemesterResult.js";
import Student from "../models/Student.js";
import StudentAcademicSummary from "../models/StudentAcademicSummary.js";
import User from "../models/User.js";
import {
  createNotification,
  notifyStudentProfileUpdated,
} from "../services/notifications.js";
import AttendanceRecord from "../models/AttendanceRecord.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { requireCsrf } from "../middleware/csrf.js";
import { canAccessDepartment } from "../middleware/authorization.js";
import { canAccessStudent, normalizeRole, requirePermission } from "../middleware/rbac.js";

const router = Router();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const pageMaximum = 100;
const studentFields = [
  "userId", "departmentId", "studentId", "fullName", "institutionalEmail",
  "academicYear", "semester", "section", "enrollmentStatus", "profileInfo", "status",
];
const studentCreationFields = [
  ...studentFields,
  "mentorId", "assignmentDate", "backlogCount", "previousSemesterResult",
];
const studentProfileInfoFields = [
  "dateOfBirth", "gender", "personalEmail", "phoneNumber", "phone", "address",
  "course", "program", "admissionYear", "academicBatch", "photoUrl",
];
const facultyFields = [
  "userId", "departmentId", "facultyId", "fullName", "institutionalEmail", "designation", "mentorAvailability",
  "maxMenteeCapacity", "status",
];

export function canManageDepartment(user, departmentId) {
  const role = normalizeRole(user?.role);
  if (role === "ADMIN") return true;
  return role === "HOD" &&
    user.department != null &&
    departmentId != null &&
    user.department.toString() === departmentId.toString();
}

function objectId(value) {
  return mongoose.isValidObjectId(value);
}

function idOf(value) {
  return value?._id?.toString?.() ?? value?.toString?.() ?? null;
}

function fail(response, status, message) {
  response.status(status).json({ status: "error", message });
}

function pageArgs(query) {
  const parsedPage = Number.parseInt(query.page, 10);
  const parsedLimit = Number.parseInt(query.limit, 10);
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const limit = Number.isFinite(parsedLimit) && parsedLimit > 0
    ? Math.min(parsedLimit, pageMaximum)
    : 20;
  return { page, limit, skip: (page - 1) * limit };
}

function pageResult(items, total, page, limit) {
  return {
    data: items,
    items,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}

function safeStudent(student) {
  const profileInfo = student.profileInfo ?? {};
  const linkedUser = student.user && typeof student.user === "object" ? student.user : null;
  const department = student.department && typeof student.department === "object"
    ? student.department
    : null;
  return {
    id: idOf(student),
    userId: idOf(student.user),
    departmentId: idOf(student.department),
    departmentInfo: department
      ? { id: idOf(department), name: department.name, code: department.code }
      : null,
    studentId: student.studentId,
    fullName: student.fullName,
    institutionalEmail: student.institutionalEmail,
    academicYear: student.academicYear,
    semester: student.semester,
    section: student.section,
    course: profileInfo.course ?? profileInfo.program ?? null,
    enrollmentStatus: student.enrollmentStatus,
    profileInfo: Object.fromEntries(
      studentProfileInfoFields
        .filter((field) => profileInfo[field] !== undefined)
        .map((field) => [field, profileInfo[field]]),
    ),
    status: linkedUser?.status ?? student.status,
    accountStatus: linkedUser?.status ?? student.status,
    createdAt: student.createdAt,
    updatedAt: student.updatedAt,
  };
}

export function studentListSort(sortBy = "name", sortOrder = "asc") {
  const sortFields = {
    name: "fullName",
    registration: "studentId",
    year: "academicYear",
    semester: "semester",
    section: "section",
    createdAt: "createdAt",
    updatedAt: "updatedAt",
  };
  if (!Object.hasOwn(sortFields, sortBy)) return { error: "sortBy must be name, registration, year, semester, section, createdAt, or updatedAt." };
  if (!["asc", "desc"].includes(sortOrder)) return { error: "sortOrder must be asc or desc." };
  return { sort: { [sortFields[sortBy]]: sortOrder === "asc" ? 1 : -1, _id: 1 } };
}

function safeFaculty(faculty) {
  return {
    id: idOf(faculty),
    userId: idOf(faculty.user),
    fullName: faculty.user?.name ?? null,
    institutionalEmail: faculty.user?.email ?? null,
    departmentId: idOf(faculty.department),
    facultyId: faculty.facultyId,
    designation: faculty.designation,
    mentorAvailability: faculty.mentorAvailability,
    maxMenteeCapacity: faculty.maxMenteeCapacity,
    assignedMenteeCount: faculty.assignedMenteeCount,
    status: faculty.status,
    createdAt: faculty.createdAt,
    updatedAt: faculty.updatedAt,
  };
}

function safeAssignment(assignment) {
  return {
    id: idOf(assignment),
    studentId: idOf(assignment.studentProfile),
    facultyId: idOf(assignment.facultyProfile),
    studentUserId: idOf(assignment.student),
    facultyUserId: idOf(assignment.mentor),
    mentorName: assignment.mentor?.name ?? null,
    mentorEmail: assignment.mentor?.email ?? null,
    facultyCode: assignment.facultyProfile?.facultyId ?? null,
    designation: assignment.facultyProfile?.designation ?? null,
    assignedBy: idOf(assignment.assignedBy),
    assignmentDate: assignment.assignmentDate,
    endedAt: assignment.endedAt ?? null,
    status: assignment.status,
    active: assignment.active,
    reassignedFrom: idOf(assignment.reassignedFrom),
    reassignmentHistory: (assignment.reassignmentHistory ?? []).map((item) => ({
      facultyUserId: idOf(item.mentor),
      mentorName: item.mentor?.name ?? null,
      mentorEmail: item.mentor?.email ?? null,
      facultyId: idOf(item.facultyProfile),
      facultyCode: item.facultyProfile?.facultyId ?? null,
      designation: item.facultyProfile?.designation ?? null,
      assignedBy: idOf(item.assignedBy),
      assignmentDate: item.assignmentDate,
      endedAt: item.endedAt,
    })),
    createdAt: assignment.createdAt,
    updatedAt: assignment.updatedAt,
  };
}

async function writeAudit(request, action, entityType, entityId, summary) {
  return AuditLog.create({
    actor: request.authUser._id,
    actorRole: request.authUser.role,
    action,
    entityType,
    entityId: idOf(entityId),
    summary,
  });
}

function departmentForRequest(request, response, requested) {
  const departmentId = requested ?? request.authUser.department;
  if (!objectId(departmentId)) {
    fail(response, 400, "A valid departmentId is required.");
    return null;
  }
  if (!canManageDepartment(request.authUser, departmentId)) {
    fail(response, 403, "You do not have access to this department.");
    return null;
  }
  return departmentId;
}

async function validateDepartment(departmentId) {
  const department = await Department.findById(departmentId).select("status");
  return Boolean(department && department.status === "active");
}

async function validateLinkedUser(userId, role, departmentId) {
  if (!objectId(userId)) return { message: "userId must be a valid user ID." };
  const user = await User.findById(userId).select("role department status name email");
  if (!user || user.role !== role || user.status !== "active") {
    return { message: `userId must reference an active ${role} account.` };
  }
  if (idOf(user.department) !== departmentId.toString()) {
    return { message: "The linked user must belong to the selected department." };
  }
  return { user };
}

export async function provisionLinkedUser({ name, email, role, departmentId, status = "active" }) {
  if (!["Student", "Faculty/Mentor"].includes(role)) {
    throw new Error("Profile routes can provision only student or faculty accounts.");
  }
  if (!["active", "inactive"].includes(status)) {
    throw new Error("Provisioned account status must be active or inactive.");
  }
  const setupToken = randomBytes(32).toString("base64url");
  const passwordResetExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const user = await User.create({
    name: name.trim(),
    email: email.trim().toLowerCase(),
    role,
    department: departmentId,
    status,
    passwordHash: randomBytes(48).toString("base64url"),
    passwordResetTokenHash: createHash("sha256").update(setupToken).digest("hex"),
    passwordResetExpiresAt,
  });
  return { user, setupToken, passwordResetExpiresAt };
}

export async function updateLinkedUser(UserModel, { userId, departmentId, role, changes }) {
  const set = {};
  if (changes.fullName !== undefined) set.name = changes.fullName.trim();
  if (changes.institutionalEmail !== undefined) {
    set.email = changes.institutionalEmail.trim().toLowerCase();
  }
  if (!Object.keys(set).length) return null;
  const user = await UserModel.findOneAndUpdate(
    { _id: userId, department: departmentId, role, status: "active" },
    { $set: set },
    { new: true, runValidators: true },
  );
  if (!user) {
    const error = new Error("The linked account is no longer active; profile changes were not applied.");
    error.status = 409;
    throw error;
  }
  return user;
}

export async function restoreLinkedUser(UserModel, { userId, departmentId, role, previous }) {
  return UserModel.updateOne(
    { _id: userId, department: departmentId, role, status: "active" },
    { $set: { name: previous.name, email: previous.email } },
  );
}

export async function deactivateLinkedUser(UserModel, { userId, departmentId, role }) {
  const user = await UserModel.findOneAndUpdate(
    { _id: userId, department: departmentId, role },
    {
      $set: { status: "inactive" },
      $unset: { passwordResetTokenHash: 1, passwordResetExpiresAt: 1 },
      $inc: { tokenVersion: 1 },
    },
    { new: true, runValidators: true },
  );
  if (!user) {
    const error = new Error("The linked account could not be deactivated.");
    error.status = 409;
    throw error;
  }
  return user;
}

function safeUser(user) {
  return {
    id: idOf(user),
    name: user.name,
    email: user.email,
    role: user.role,
    department: idOf(user.department),
    status: user.status,
  };
}

function validateBody(body, allowed, required, partial = false) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return "A JSON object is required.";
  const unknown = Object.keys(body).find((key) => !allowed.includes(key));
  if (unknown) return `Unsupported field: ${unknown}.`;
  if (!partial) {
    const missing = required.find((field) => body[field] === undefined || body[field] === "");
    if (missing) return `${missing} is required.`;
  }
  return null;
}

function isDateOnly(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parseAssignmentDate(value, now = new Date()) {
  if (value === undefined) return now;
  if (!isDateOnly(value) || value > now.toISOString().slice(0, 10)) return null;
  return new Date(`${value}T00:00:00.000Z`);
}

function validateStudentProfileInfo(profileInfo) {
  if (profileInfo === undefined) return null;
  if (!profileInfo || typeof profileInfo !== "object" || Array.isArray(profileInfo)) {
    return "profileInfo must be a JSON object.";
  }
  const unsupported = Object.keys(profileInfo).find((field) => !studentProfileInfoFields.includes(field));
  if (unsupported) return `Unsupported profileInfo field: ${unsupported}.`;
  for (const field of ["gender", "address", "course", "program", "academicBatch"]) {
    const value = profileInfo[field];
    const maxLength = field === "address" ? 500 : field === "course" || field === "program" ? 120 : 60;
    if (value !== undefined && (typeof value !== "string" || value.length > maxLength)) {
      return `profileInfo.${field} must be a string of at most ${maxLength} characters.`;
    }
    if (typeof value === "string" && field !== "address" && [...value].some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127;
    })) {
      return `profileInfo.${field} contains unsupported control characters.`;
    }
  }
  if (typeof profileInfo.address === "string" && [...profileInfo.address].some((character) => {
    const code = character.charCodeAt(0);
    return (code < 32 && ![9, 10, 13].includes(code)) || code === 127;
  })) {
    return "profileInfo.address contains unsupported control characters.";
  }
  if (profileInfo.dateOfBirth !== undefined && profileInfo.dateOfBirth !== "" &&
    (!isDateOnly(profileInfo.dateOfBirth) || profileInfo.dateOfBirth > new Date().toISOString().slice(0, 10))) {
    return "profileInfo.dateOfBirth must be a valid date no later than today.";
  }
  if (profileInfo.personalEmail !== undefined && profileInfo.personalEmail !== "" &&
    (typeof profileInfo.personalEmail !== "string" || !emailPattern.test(profileInfo.personalEmail.trim()) || profileInfo.personalEmail.length > 254)) {
    return "Enter a valid profileInfo.personalEmail.";
  }
  for (const field of ["phoneNumber", "phone"]) {
    const phone = profileInfo[field];
    if (phone !== undefined && phone !== "") {
      const digits = typeof phone === "string" ? phone.replace(/\D/g, "") : "";
      if (typeof phone !== "string" || phone.length > 25 || !/^\+?[0-9().\s-]+$/.test(phone) || digits.length < 7 || digits.length > 15) {
        return `profileInfo.${field} must contain 7 to 15 digits.`;
      }
    }
  }
  if (profileInfo.admissionYear !== undefined && profileInfo.admissionYear !== "") {
    const admissionYear = Number(profileInfo.admissionYear);
    if (!Number.isInteger(admissionYear) || admissionYear < 1900 || admissionYear > new Date().getFullYear() + 1) {
      return "profileInfo.admissionYear must be a valid academic year.";
    }
  }
  if (profileInfo.photoUrl !== undefined && profileInfo.photoUrl !== "") {
    let photoUrl;
    try {
      photoUrl = new URL(profileInfo.photoUrl);
    } catch {
      return "profileInfo.photoUrl must be a valid HTTPS URL.";
    }
    if (photoUrl.protocol !== "https:") return "profileInfo.photoUrl must be a valid HTTPS URL.";
  }
  return null;
}

export function validateStudentBody(body, partial = false, allowedFields = studentFields) {
  const error = validateBody(body, allowedFields, [
    "departmentId", "studentId", "fullName", "institutionalEmail",
    "academicYear", "semester", "section",
  ], partial);
  if (error) return error;
  if (body.userId !== undefined && !objectId(body.userId)) return "userId must be a valid user ID.";
  if (body.studentId !== undefined && (typeof body.studentId !== "string" || !body.studentId.trim() || body.studentId.length > 40)) {
    return "studentId must contain 1 to 40 characters.";
  }
  if (body.fullName !== undefined && (typeof body.fullName !== "string" || !body.fullName.trim() || body.fullName.length > 120)) {
    return "fullName must contain 1 to 120 characters.";
  }
  if (body.institutionalEmail !== undefined && (typeof body.institutionalEmail !== "string" || !emailPattern.test(body.institutionalEmail.trim()) || body.institutionalEmail.length > 254)) {
    return "Enter a valid institutionalEmail.";
  }
  if (body.academicYear !== undefined && (!Number.isInteger(Number(body.academicYear)) || Number(body.academicYear) < 1 || Number(body.academicYear) > 10)) {
    return "academicYear must be an integer from 1 to 10.";
  }
  if (body.semester !== undefined && (!Number.isInteger(Number(body.semester)) || Number(body.semester) < 1 || Number(body.semester) > 20)) {
    return "semester must be an integer from 1 to 20.";
  }
  if (body.section !== undefined && (typeof body.section !== "string" || !body.section.trim() || body.section.length > 40)) {
    return "section must contain 1 to 40 characters.";
  }
  if (body.enrollmentStatus !== undefined && !["enrolled", "graduated", "suspended", "withdrawn"].includes(body.enrollmentStatus)) {
    return "enrollmentStatus is invalid.";
  }
  if (body.status !== undefined && !["active", "inactive"].includes(body.status)) {
    return "status must be active or inactive.";
  }
  return validateStudentProfileInfo(body.profileInfo);
}

export function validateStudentCreationBody(body) {
  const error = validateStudentBody(body, false, studentCreationFields);
  if (error) return error;
  if (body.mentorId !== undefined && body.mentorId !== "" && !objectId(body.mentorId)) {
    return "mentorId must be a valid faculty profile ID.";
  }
  if (body.assignmentDate !== undefined && body.assignmentDate !== "" && !isDateOnly(body.assignmentDate)) {
    return "assignmentDate must be a valid date.";
  }
  if (body.assignmentDate && !body.mentorId) return "Select a mentor when providing an assignment date.";
  if (body.status === "inactive" && body.mentorId) return "An inactive student cannot be assigned a mentor.";
  if (body.backlogCount !== undefined && body.backlogCount !== "" &&
    (!Number.isInteger(Number(body.backlogCount)) || Number(body.backlogCount) < 0 || Number(body.backlogCount) > 10000)) {
    return "backlogCount must be a whole number from 0 to 10000.";
  }
  const previous = body.previousSemesterResult;
  if (previous !== undefined && previous !== null) {
    if (!previous || typeof previous !== "object" || Array.isArray(previous)) {
      return "previousSemesterResult must be a JSON object.";
    }
    const unsupported = Object.keys(previous).find((field) =>
      !["academicYear", "semester", "percentage", "result"].includes(field));
    if (unsupported) return `Unsupported previousSemesterResult field: ${unsupported}.`;
    const hasValue = Object.values(previous).some((value) => value !== undefined && value !== null && value !== "");
    if (hasValue) {
      if (!Number.isInteger(Number(previous.academicYear)) || Number(previous.academicYear) < 1 || Number(previous.academicYear) > 10) {
        return "previousSemesterResult.academicYear must be an integer from 1 to 10.";
      }
      if (!Number.isInteger(Number(previous.semester)) || Number(previous.semester) < 1 || Number(previous.semester) > 20) {
        return "previousSemesterResult.semester must be an integer from 1 to 20.";
      }
      if (previous.percentage !== undefined && previous.percentage !== "" &&
        (!Number.isFinite(Number(previous.percentage)) || Number(previous.percentage) < 0 || Number(previous.percentage) > 100)) {
        return "previousSemesterResult.percentage must be from 0 to 100.";
      }
      if (previous.result !== undefined && previous.result !== "" &&
        (typeof previous.result !== "string" || previous.result.trim().length > 40)) {
        return "previousSemesterResult.result must be 40 characters or fewer.";
      }
    }
  }
  return null;
}

function validateFacultyBody(body, partial = false) {
  const error = validateBody(body, facultyFields, [
    "departmentId", "facultyId", "designation",
  ], partial);
  if (error) return error;
  if (body.userId !== undefined && !objectId(body.userId)) return "userId must be a valid user ID.";
  if (!partial && !body.userId && (!body.fullName || !body.institutionalEmail)) {
    return "fullName and institutionalEmail are required when userId is omitted.";
  }
  if (body.fullName !== undefined && (typeof body.fullName !== "string" || !body.fullName.trim() || body.fullName.length > 120)) {
    return "fullName must contain 1 to 120 characters.";
  }
  if (body.institutionalEmail !== undefined && (typeof body.institutionalEmail !== "string" || !emailPattern.test(body.institutionalEmail.trim()) || body.institutionalEmail.length > 254)) {
    return "Enter a valid institutionalEmail.";
  }
  if (body.facultyId !== undefined && (typeof body.facultyId !== "string" || !body.facultyId.trim() || body.facultyId.length > 40)) {
    return "facultyId must contain 1 to 40 characters.";
  }
  if (body.designation !== undefined && (typeof body.designation !== "string" || !body.designation.trim() || body.designation.length > 120)) {
    return "designation must contain 1 to 120 characters.";
  }
  if (body.mentorAvailability !== undefined && typeof body.mentorAvailability !== "boolean") {
    return "mentorAvailability must be a boolean.";
  }
  if (body.maxMenteeCapacity !== undefined && (!Number.isInteger(body.maxMenteeCapacity) || body.maxMenteeCapacity < 0)) {
    return "maxMenteeCapacity must be a non-negative integer.";
  }
  if (body.status !== undefined && !["active", "inactive"].includes(body.status)) {
    return "status must be active or inactive.";
  }
  return null;
}

function toStudentAttributes(body, departmentId, userId = body.userId) {
  const profileInfo = body.profileInfo ? { ...body.profileInfo } : undefined;
  if (profileInfo) {
    for (const field of ["gender", "personalEmail", "phoneNumber", "phone", "address", "course", "program", "academicBatch", "photoUrl"]) {
      if (typeof profileInfo[field] === "string") profileInfo[field] = profileInfo[field].trim();
    }
    if (profileInfo.personalEmail) profileInfo.personalEmail = profileInfo.personalEmail.toLowerCase();
    if (profileInfo.admissionYear !== undefined && profileInfo.admissionYear !== "") {
      profileInfo.admissionYear = Number(profileInfo.admissionYear);
    }
  }
  return {
    user: userId,
    department: departmentId,
    studentId: body.studentId.trim().toUpperCase(),
    fullName: body.fullName.trim(),
    institutionalEmail: body.institutionalEmail.trim().toLowerCase(),
    academicYear: Number(body.academicYear),
    semester: Number(body.semester),
    section: body.section.trim(),
    ...(body.enrollmentStatus ? { enrollmentStatus: body.enrollmentStatus } : {}),
    ...(profileInfo ? { profileInfo } : {}),
    ...(body.status ? { status: body.status } : {}),
  };
}

function toFacultyAttributes(body, departmentId, userId = body.userId) {
  return {
    user: userId,
    department: departmentId,
    facultyId: body.facultyId.trim().toUpperCase(),
    designation: body.designation.trim(),
    ...(body.mentorAvailability !== undefined ? { mentorAvailability: body.mentorAvailability } : {}),
    ...(body.maxMenteeCapacity !== undefined ? { maxMenteeCapacity: body.maxMenteeCapacity } : {}),
    ...(body.status ? { status: body.status } : {}),
  };
}

async function getScopedProfile(Profile, id, request, response, entityName) {
  if (!objectId(id)) {
    fail(response, 404, `${entityName} not found.`);
    return null;
  }
  const profile = await Profile.findById(id).populate("user", "name email status");
  if (!profile) {
    fail(response, 404, `${entityName} not found.`);
    return null;
  }
  if (!canManageDepartment(request.authUser, profile.department)) {
    fail(response, 403, "You do not have access to this department.");
    return null;
  }
  return profile;
}

async function getDepartmentProfileForRead(Profile, id, request, response, entityName) {
  if (!objectId(id)) {
    fail(response, 404, `${entityName} not found.`);
    return null;
  }
  const profile = await Profile.findById(id).populate("user", "name email status");
  if (!profile) {
    fail(response, 404, `${entityName} not found.`);
    return null;
  }
  if (!canAccessDepartment(request.authUser, profile.department)) {
    fail(response, 403, "You do not have access to this department.");
    return null;
  }
  return profile;
}

function queryFilter(request, response) {
  const departmentFilter = queryDepartmentFilter(request, response);
  if (!departmentFilter) return null;
  const filter = { ...departmentFilter };
  if (request.query.status) {
    if (!["active", "inactive"].includes(request.query.status)) {
      fail(response, 400, "status must be active or inactive.");
      return null;
    }
    filter.status = request.query.status;
  }
  return filter;
}

function queryDepartmentFilter(request, response) {
  const role = normalizeRole(request.authUser.role);
  const ownDepartment = idOf(request.authUser.department);
  const requestedDepartment = request.query.departmentId;
  if (!["ADMIN", "PRINCIPAL", "HOD", "MENTOR"].includes(role)) {
    fail(response, 403, "You do not have permission to access department records.");
    return null;
  }
  if (["HOD", "MENTOR"].includes(role)) {
    if (!objectId(ownDepartment)) {
      fail(response, 403, "Your account must be assigned to a valid department.");
      return null;
    }
    if (requestedDepartment !== undefined && requestedDepartment !== ownDepartment) {
      fail(response, 403, "You can only access your own department.");
      return null;
    }
    return { department: ownDepartment };
  }
  if (requestedDepartment === undefined) return {};
  if (!objectId(requestedDepartment)) {
    fail(response, 400, "departmentId must be a valid department ID.");
    return null;
  }
  return { department: requestedDepartment };
}

export function parseCsv(text) {
  if (typeof text !== "string" || !text.trim()) throw new Error("CSV content is required.");
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
        closedQuote = true;
      } else {
        field += character;
      }
    } else if (closedQuote && character !== "," && character !== "\r" && character !== "\n") {
      throw new Error("CSV contains characters after a closing quote.");
    } else if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
      closedQuote = false;
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      field = "";
      closedQuote = false;
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
    } else if (character === '"') {
      throw new Error("CSV contains an unexpected quote.");
    } else {
      field += character;
    }
  }
  if (quoted) throw new Error("CSV contains an unclosed quoted field.");
  row.push(field);
  if (row.some((cell) => cell.trim() !== "")) rows.push(row);
  if (rows.length < 2) throw new Error("CSV must include a header and at least one student row.");
  const headers = rows[0].map((header) => header.trim());
  if (headers.length) headers[0] = headers[0].replace(/^\uFEFF/, "");
  if (new Set(headers).size !== headers.length) throw new Error("CSV contains duplicate headers.");
  return rows.slice(1).map((cells, rowIndex) => {
    if (cells.length !== headers.length) {
      throw new Error(`CSV row ${rowIndex + 2} has an unexpected number of columns.`);
    }
    return Object.fromEntries(headers.map((header, index) => [header, cells[index].trim()]));
  });
}

export async function reserveFacultyCapacity(FacultyModel, facultyId, departmentId) {
  const result = await FacultyModel.updateOne(
    {
      _id: facultyId,
      department: departmentId,
      status: "active",
      mentorAvailability: true,
      $expr: { $lt: ["$assignedMenteeCount", "$maxMenteeCapacity"] },
    },
    { $inc: { assignedMenteeCount: 1 } },
  );
  return result.modifiedCount === 1 || result.nModified === 1;
}

router.use((request, response, next) => {
  const isProfilePath = /^\/(?:students(?:\/|$)|faculty(?:\/|$)|assignments(?:\/|$)|mentor-assignments(?:\/|$))/.test(request.path);
  if (!isProfilePath) return next();
  return requireAuth(request, response, () => {
    const continueRequest = () => {
      if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return next();
      return requireCsrf(request, response, next);
    };
    if (["GET", "HEAD", "OPTIONS"].includes(request.method)) {
      return requireRole("Admin", "Principal", "HOD", "Faculty/Mentor", "Student")(request, response, continueRequest);
    }
    if (request.method === "PATCH" && /^\/students\/[^/]+$/.test(request.path)) {
      return requireRole("Admin", "HOD", "Faculty/Mentor")(request, response, () => {
        if (normalizeRole(request.authUser.role) === "MENTOR") {
          return requirePermission("student:assigned:profile:update")(request, response, continueRequest);
        }
        return continueRequest();
      });
    }
    if (request.method === "POST" && request.path === "/students") {
      return requireRole("Admin", "HOD", "Faculty/Mentor")(request, response, () => {
        if (normalizeRole(request.authUser.role) === "MENTOR") {
          return requirePermission("student:assigned:provision")(request, response, continueRequest);
        }
        return continueRequest();
      });
    }
    return requireRole("Admin", "HOD")(request, response, continueRequest);
  });
});

router.get("/students", async (request, response) => {
  const allowedQuery = new Set([
    "page", "limit", "departmentId", "status", "academicYear", "semester", "section",
    "search", "mentorId", "sortBy", "sortOrder",
  ]);
  const unsupported = Object.keys(request.query).find((key) => !allowedQuery.has(key));
  if (unsupported) return fail(response, 400, `Unsupported student filter: ${unsupported}.`);
  const role = normalizeRole(request.authUser.role);
  const filter = {};
  const scopeFilter = {};
  if (["ADMIN", "PRINCIPAL"].includes(role)) {
    if (request.query.departmentId !== undefined) {
      if (!objectId(request.query.departmentId)) return fail(response, 400, "departmentId must be a valid department ID.");
      filter.department = request.query.departmentId;
      scopeFilter.department = request.query.departmentId;
    }
  } else if (role === "HOD" || role === "MENTOR") {
    const departmentId = idOf(request.authUser.department);
    if (!objectId(departmentId)) return fail(response, 403, "Your account must be assigned to a valid department.");
    if (request.query.departmentId !== undefined && request.query.departmentId !== departmentId) {
      return fail(response, 403, "You can only view students in your own department.");
    }
    filter.department = departmentId;
    scopeFilter.department = departmentId;
  } else {
    return fail(response, 403, "You do not have permission to list student profiles.");
  }
  if (role === "MENTOR") {
    const assignments = await MentorAssignment.find({
      mentor: request.authUser._id,
      department: request.authUser.department,
      active: true,
    }).select("student studentProfile").lean();
    const assignedStudentIds = assignments.map(({ studentProfile }) => studentProfile).filter(Boolean);
    const assignedUserIds = assignments.map(({ student }) => student).filter(Boolean);
    const assignedStudents = {
      $or: [
        { _id: { $in: assignedStudentIds } },
        { user: { $in: assignedUserIds } },
      ],
    };
    filter.$and = [...(filter.$and ?? []), assignedStudents];
    scopeFilter.$and = [assignedStudents];
  }
  if (request.query.status !== undefined) {
    if (!["active", "inactive"].includes(request.query.status)) {
      return fail(response, 400, "status must be active or inactive.");
    }
    const accountFilter = {
      role: "Student",
      status: request.query.status,
      ...(filter.department ? { department: filter.department } : {}),
    };
    const matchingUsers = await User.find(accountFilter).select("_id").lean();
    filter.user = { $in: matchingUsers.map(({ _id }) => _id) };
  }
  if (request.query.academicYear !== undefined) {
    if (!/^\d+$/.test(request.query.academicYear) || Number(request.query.academicYear) < 1 || Number(request.query.academicYear) > 10) {
      return fail(response, 400, "academicYear must be an integer from 1 to 10.");
    }
    filter.academicYear = Number(request.query.academicYear);
  }
  if (request.query.semester !== undefined) {
    if (!/^\d+$/.test(request.query.semester) || Number(request.query.semester) < 1 || Number(request.query.semester) > 20) {
      return fail(response, 400, "semester must be an integer from 1 to 20.");
    }
    filter.semester = Number(request.query.semester);
  }
  if (request.query.section !== undefined) {
    if (typeof request.query.section !== "string" || request.query.section.length > 40) {
      return fail(response, 400, "section must contain at most 40 characters.");
    }
    filter.section = request.query.section;
  }
  if (request.query.search !== undefined) {
    if (typeof request.query.search !== "string" || request.query.search.length > 100) {
      return fail(response, 400, "search must contain at most 100 characters.");
    }
    const escaped = request.query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(escaped, "i");
    filter.$or = [
      { studentId: regex },
      { fullName: regex },
      { institutionalEmail: regex },
    ];
  }
  if (request.query.mentorId !== undefined) {
    if (!objectId(request.query.mentorId)) return fail(response, 400, "mentorId must be a valid faculty profile ID.");
    const assignedStudents = await MentorAssignment.find({
      facultyProfile: request.query.mentorId,
      active: true,
    }).select("student studentProfile").lean();
    filter.$and = [
      ...(filter.$and ?? []),
      {
        $or: [
          { _id: { $in: assignedStudents.map(({ studentProfile }) => studentProfile).filter(Boolean) } },
          { user: { $in: assignedStudents.map(({ student }) => student).filter(Boolean) } },
        ],
      },
    ];
  }
  const listSort = studentListSort(request.query.sortBy, request.query.sortOrder);
  if (listSort.error) return fail(response, 400, listSort.error);
  const { page, limit, skip } = pageArgs(request.query);
  const [students, total, scopeTotal, sections, semesters, accountStatusCounts] = await Promise.all([
    Student.find(filter)
      .populate("user", "name email status")
      .populate("department", "name code")
      .sort(listSort.sort)
      .skip(skip)
      .limit(limit)
      .lean(),
    Student.countDocuments(filter),
    Student.countDocuments(scopeFilter),
    Student.distinct("section", scopeFilter),
    Student.distinct("semester", scopeFilter),
    Student.aggregate([
      { $match: scopeFilter },
      {
        $lookup: {
          from: User.collection.name,
          localField: "user",
          foreignField: "_id",
          as: "linkedAccount",
        },
      },
      { $unwind: "$linkedAccount" },
      { $group: { _id: "$linkedAccount.status", count: { $sum: 1 } } },
    ]),
  ]);
  const accountCounts = Object.fromEntries(accountStatusCounts.map(({ _id, count }) => [_id, count]));
  const studentProfileIds = students.map(({ _id }) => _id);
  const studentUserIds = students.map(({ user }) => idOf(user));
  const [attendanceRows, semesterResults, academicRows] = studentProfileIds.length
    ? await Promise.all([
        AttendanceRecord.aggregate([
          { $match: { student: { $in: studentProfileIds } } },
          {
            $group: {
              _id: "$student",
              totalClasses: { $sum: 1 },
              attendedClasses: { $sum: { $cond: ["$attended", 1, 0] } },
            },
          },
        ]),
        SemesterResult.find({ student: { $in: studentProfileIds } })
          .sort({ student: 1, academicYear: -1, semester: -1 })
          .lean(),
        AcademicRecord.aggregate([
          { $match: { student: { $in: studentProfileIds } } },
          {
            $group: {
              _id: "$student",
              internalMarks: { $sum: { $ifNull: ["$internalMarks", 0] } },
              maximumMarks: { $sum: { $ifNull: ["$maxMarks", 0] } },
              recordedSubjects: {
                $sum: {
                  $cond: [
                    { $and: [{ $isNumber: "$internalMarks" }, { $isNumber: "$maxMarks" }] },
                    1,
                    0,
                  ],
                },
              },
            },
          },
        ]),
      ])
    : [[], [], []];
  const attendanceByStudent = new Map(attendanceRows.map((row) => [
    idOf(row._id),
    row.totalClasses > 0
      ? Math.round((row.attendedClasses / row.totalClasses) * 10000) / 100
      : null,
  ]));
  const resultByStudent = new Map();
  for (const row of academicRows) {
    if (row.recordedSubjects > 0 && row.maximumMarks > 0) {
      resultByStudent.set(idOf(row._id), {
        percentage: Math.round((row.internalMarks / row.maximumMarks) * 10000) / 100,
        sgpa: null,
        cgpa: null,
        source: "recorded_internal_marks",
      });
    }
  }
  for (const result of semesterResults) {
    const key = idOf(result.student);
    if (!resultByStudent.has(key)) {
      resultByStudent.set(key, {
        academicYear: result.academicYear,
        semester: result.semester,
        percentage: result.percentage ?? null,
        sgpa: result.sgpa ?? null,
        cgpa: result.cgpa ?? null,
        result: result.result ?? null,
        source: "semester_result",
      });
    }
  }
  const assignments = studentProfileIds.length
    ? await MentorAssignment.find({
        active: true,
        $or: [
          { studentProfile: { $in: studentProfileIds } },
          { student: { $in: studentUserIds } },
        ],
      })
      .populate("mentor", "name email")
      .populate("facultyProfile", "facultyId designation")
      .lean()
    : [];
  const assignmentByStudent = new Map();
  for (const assignment of assignments) {
    const studentKey = idOf(assignment.studentProfile) ?? idOf(assignment.student);
    assignmentByStudent.set(studentKey, {
      id: idOf(assignment.facultyProfile),
      assignmentId: idOf(assignment._id),
      facultyId: assignment.facultyProfile?.facultyId ?? null,
      name: assignment.mentor?.name ?? null,
      email: assignment.mentor?.email ?? null,
      designation: assignment.facultyProfile?.designation ?? null,
      assignmentDate: assignment.assignmentDate,
    });
  }
  const items = students.map((student) => ({
    ...safeStudent(student),
    attendancePercentage: attendanceByStudent.get(idOf(student._id)) ?? null,
    academicPerformance: resultByStudent.get(idOf(student._id)) ?? null,
    assignedMentor: assignmentByStudent.get(idOf(student._id)) ??
      assignmentByStudent.get(idOf(student.user)) ?? null,
  }));
  response.json({
    ...pageResult(items, total, page, limit),
    counts: {
      total: scopeTotal,
      active: accountCounts.active ?? 0,
      inactive: accountCounts.inactive ?? 0,
    },
    filterOptions: {
      sections: sections.sort((left, right) => left.localeCompare(right)),
      semesters: semesters.sort((left, right) => left - right),
    },
  });
});

router.post("/students/import", async (request, response) => {
  const departmentId = departmentForRequest(request, response, request.body?.departmentId);
  if (!departmentId) return;
  let rows;
  try {
    rows = parseCsv(request.body?.csv);
  } catch (error) {
    fail(response, 400, error.message);
    return;
  }
  if (rows.length > 500) return fail(response, 400, "CSV imports are limited to 500 students.");
  const allowed = studentFields.filter((field) => !["departmentId", "profileInfo", "status"].includes(field));
  const rowErrors = [];
  const prepared = [];
  if (!(await validateDepartment(departmentId))) {
    return fail(response, 400, "Select an existing active department.");
  }
  for (let index = 0; index < rows.length; index += 1) {
    const row = { ...rows[index], departmentId };
    const error = validateStudentBody(row);
    if (error) {
      rowErrors.push({ row: index + 2, message: error });
      continue;
    }
    const unknown = Object.keys(rows[index]).find((key) => !allowed.includes(key));
    if (unknown) {
      rowErrors.push({ row: index + 2, message: `Unsupported field: ${unknown}.` });
      continue;
    }
    if (row.userId) {
      const linked = await validateLinkedUser(row.userId, "Student", departmentId);
      if (linked.message) {
        rowErrors.push({ row: index + 2, message: linked.message });
        continue;
      }
      if (linked.user.name !== row.fullName || linked.user.email.toLowerCase() !== row.institutionalEmail.toLowerCase()) {
        rowErrors.push({ row: index + 2, message: "Student name and institutionalEmail must match the linked user." });
        continue;
      }
    }
    prepared.push(row);
  }
  const studentIds = rows.map((row) => row.studentId?.trim().toUpperCase()).filter(Boolean);
  const userIds = rows.map((row) => row.userId).filter(Boolean);
  if (new Set(studentIds).size !== studentIds.length) rowErrors.push({ row: 0, message: "CSV contains duplicate studentId values." });
  if (new Set(userIds).size !== userIds.length) rowErrors.push({ row: 0, message: "CSV contains duplicate userId values." });
  const emails = rows.map((row) => row.institutionalEmail?.trim().toLowerCase()).filter(Boolean);
  if (new Set(emails).size !== emails.length) rowErrors.push({ row: 0, message: "CSV contains duplicate institutionalEmail values." });
  if (rowErrors.length) {
    response.status(400).json({ status: "error", message: "CSV validation failed.", errors: rowErrors });
    return;
  }
  const provisionEmails = prepared.filter((row) => !row.userId).map((row) => row.institutionalEmail.trim().toLowerCase());
  if (provisionEmails.length && await User.exists({ email: { $in: provisionEmails } })) {
    fail(response, 409, "One or more CSV emails already belong to an account; provide its matching userId.");
    return;
  }
  const existing = await Student.findOne({
    $or: [
      { studentId: { $in: studentIds } },
      ...(userIds.length ? [{ user: { $in: userIds } }] : []),
    ],
  }).select("_id");
  if (existing) {
    fail(response, 409, "One or more CSV students already have a profile.");
    return;
  }
  const createdUsers = [];
  let createdProfiles = [];
  let profileDocuments = [];
  const auditIds = [];
  try {
    const attributes = [];
    for (const row of prepared) {
      let linkedUserId = row.userId;
      if (!linkedUserId) {
        const provisioned = await provisionLinkedUser({
          name: row.fullName,
          email: row.institutionalEmail,
          role: "Student",
          departmentId,
        });
        createdUsers.push(provisioned);
        linkedUserId = provisioned.user._id;
      }
      attributes.push(toStudentAttributes(row, departmentId, linkedUserId));
    }
    profileDocuments = attributes.map((attributesForStudent) => new Student(attributesForStudent));
    createdProfiles = await Student.insertMany(profileDocuments, { ordered: true });
    for (const { user } of createdUsers) {
      const event = await writeAudit(request, "user.create", "User", user._id, `Provisioned Student account ${user.email}.`);
      auditIds.push(event._id);
    }
    const importEvent = await writeAudit(request, "student.csv_import", "Student", departmentId, `Imported ${createdProfiles.length} student profiles.`);
    auditIds.push(importEvent._id);
  } catch (error) {
    if (profileDocuments.length) await Student.deleteMany({ _id: { $in: profileDocuments.map((profile) => profile._id) } });
    if (createdUsers.length) await User.deleteMany({ _id: { $in: createdUsers.map(({ user }) => user._id) } });
    if (auditIds.length) await AuditLog.deleteMany({ _id: { $in: auditIds } });
    throw error;
  }
  response.status(201).json({
    data: createdProfiles.map(safeStudent),
    items: createdProfiles.map(safeStudent),
    imported: createdProfiles.length,
    provisionedAccounts: createdUsers.map(({ user, setupToken, passwordResetExpiresAt }) => ({
      user: safeUser(user),
      passwordSetupToken: setupToken,
      passwordSetupExpiresAt: passwordResetExpiresAt,
    })),
  });
});

router.post("/students", async (request, response) => {
  const mentorOnly = normalizeRole(request.authUser.role) === "MENTOR";
  const mentorDepartmentId = idOf(request.authUser.department);
  if (mentorOnly && !objectId(mentorDepartmentId)) {
    return fail(response, 403, "Your account must be assigned to a valid department.");
  }
  const validationBody = mentorOnly && request.body?.departmentId === undefined
    ? { ...request.body, departmentId: mentorDepartmentId }
    : request.body;
  const error = validateStudentCreationBody(validationBody);
  if (error) return fail(response, 400, error);
  let departmentId;
  let faculty;
  if (mentorOnly) {
    departmentId = idOf(request.authUser.department);
    if (!objectId(departmentId)) return fail(response, 403, "Your account must be assigned to a valid department.");
    if (request.body.departmentId !== undefined && request.body.departmentId !== departmentId) {
      return fail(response, 403, "You can only create students in your own department.");
    }
    if (request.body.userId) return fail(response, 403, "Mentors cannot link an existing login account to a student profile.");
    if (request.body.status === "inactive") return fail(response, 400, "New mentor-assigned students must have an active account.");
    faculty = await Faculty.findOne({
      user: request.authUser._id,
      department: departmentId,
      status: "active",
      mentorAvailability: true,
    });
    if (!faculty) return fail(response, 403, "An active, available faculty profile is required to add an assigned student.");
    if (request.body.mentorId && request.body.mentorId !== idOf(faculty._id)) {
      return fail(response, 403, "You can only assign a newly created student to yourself.");
    }
    const academicSettings = await AcademicSettings.findOne()
      .sort({ updatedAt: -1 })
      .select("enrollmentStatus")
      .lean();
    if (academicSettings?.enrollmentStatus === "closed") {
      return fail(response, 403, "Student enrollment is currently closed.");
    }
  } else {
    departmentId = departmentForRequest(request, response, request.body.departmentId);
  }
  if (!departmentId) return;
  if (!(await validateDepartment(departmentId))) return fail(response, 400, "Select an existing active department.");
  const studentId = request.body.studentId.trim().toUpperCase();
  const institutionalEmail = request.body.institutionalEmail.trim().toLowerCase();
  if (await Student.exists({ $or: [{ studentId }, { institutionalEmail }] })) {
    return fail(response, 409, "A student with this registration number or institutional email already exists.");
  }
  const status = request.body.status ?? "active";
  if (!mentorOnly && request.body.mentorId) {
    faculty = await scopedFaculty(request.body.mentorId, departmentId, request, response);
    if (!faculty) return;
  }
  let linkedUser;
  let setupToken = null;
  let passwordSetupExpiresAt = null;
  if (request.body.userId) {
    const linked = await validateLinkedUser(request.body.userId, "Student", departmentId);
    if (linked.message) return fail(response, 400, linked.message);
    if (linked.user.name !== request.body.fullName.trim() || linked.user.email !== request.body.institutionalEmail.trim().toLowerCase()) {
      return fail(response, 400, "fullName and institutionalEmail must match the linked user.");
    }
    if (linked.user.status !== status) {
      return fail(response, 400, "The selected account status must match the linked user account.");
    }
    linkedUser = linked.user;
  } else {
    if (await User.exists({ email: institutionalEmail })) {
      return fail(response, 409, "An account with this email already exists; provide its userId.");
    }
    const provisioned = await provisionLinkedUser({
      name: request.body.fullName,
      email: institutionalEmail,
      role: "Student",
      departmentId,
      status,
    });
    linkedUser = provisioned.user;
    setupToken = provisioned.setupToken;
    passwordSetupExpiresAt = provisioned.passwordResetExpiresAt;
  }
  let student;
  let academicSummary;
  let semesterResult;
  let assignment;
  const auditIds = [];
  try {
    student = await Student.create(toStudentAttributes(request.body, departmentId, linkedUser._id));
    if (request.body.backlogCount !== undefined && request.body.backlogCount !== "") {
      academicSummary = await StudentAcademicSummary.create({
        student: student._id,
        backlogCount: Number(request.body.backlogCount),
      });
    }
    const previousResult = request.body.previousSemesterResult;
    if (previousResult && Object.values(previousResult).some((value) => value !== undefined && value !== null && value !== "")) {
      semesterResult = await SemesterResult.create({
        student: student._id,
        academicYear: Number(previousResult.academicYear),
        semester: Number(previousResult.semester),
        ...(previousResult.percentage !== undefined && previousResult.percentage !== "" ? { percentage: Number(previousResult.percentage) } : {}),
        ...(previousResult.result?.trim() ? { result: previousResult.result.trim() } : {}),
      });
    }
    if (setupToken) {
      const userEvent = await writeAudit(request, "user.create", "User", linkedUser._id, `Provisioned Student account ${linkedUser.email}.`);
      auditIds.push(userEvent._id);
    }
    const profileEvent = await writeAudit(request, "student.create", "Student", student._id, `Created student ${student.studentId}.`);
    auditIds.push(profileEvent._id);
    if (faculty) {
      assignment = await createAssignment(
        request,
        student,
        faculty,
        request.body.assignmentDate ? new Date(`${request.body.assignmentDate}T00:00:00.000Z`) : new Date(),
      );
    }
  } catch (error) {
    if (assignment) {
      await MentorAssignment.deleteOne({ _id: assignment._id });
      await Faculty.updateOne({ _id: assignment.facultyProfile }, { $inc: { assignedMenteeCount: -1 } });
      await Student.updateOne({ _id: assignment.studentProfile }, { $set: { hasActiveMentor: false } });
    }
    if (semesterResult) await SemesterResult.deleteOne({ _id: semesterResult._id });
    if (academicSummary) await StudentAcademicSummary.deleteOne({ _id: academicSummary._id });
    if (setupToken) await User.deleteOne({ _id: linkedUser._id });
    if (student) await Student.deleteOne({ _id: student._id });
    if (auditIds.length) await AuditLog.deleteMany({ _id: { $in: auditIds } });
    if (error.code === 11000) return fail(response, 409, "A student with this registration number or institutional email already exists.");
    throw error;
  }
  response.status(201).json({
    data: safeStudent(student),
    ...(assignment ? { assignment: safeAssignment(assignment) } : {}),
    ...(setupToken ? {
      provisionedAccount: {
        user: safeUser(linkedUser),
        passwordSetupToken: setupToken,
        passwordSetupExpiresAt,
      },
    } : {}),
  });
});

router.get("/students/:studentId", async (request, response, next) => {
  if (!objectId(request.params.studentId)) return next();
  if (mongoose.connection.readyState !== 1) return next();
  const student = await Student.findById(request.params.studentId)
    .populate("user", "name email status")
    .populate("department", "name code");
  if (!student) return next();
  if (
    !canManageDepartment(request.authUser, student.department) &&
    !(await canAccessStudent(request.authUser, student))
  ) {
    fail(response, 403, "You do not have access to this department.");
    return;
  }
  const [assignment, academicSummary, previousSemesterResults] = await Promise.all([
    MentorAssignment.findOne({
    $or: [{ studentProfile: student._id }, { student: student.user }],
    active: true,
  })
    .populate("mentor", "name email")
    .populate("facultyProfile", "facultyId designation")
    .lean(),
    StudentAcademicSummary.findOne({ student: student._id }).select("backlogCount").lean(),
    SemesterResult.find({ student: student._id })
      .sort({ academicYear: -1, semester: -1 })
      .limit(10)
      .lean(),
  ]);
  response.json({
    data: {
      ...safeStudent(student),
      assignedMentor: assignment
        ? {
            id: idOf(assignment.facultyProfile),
            assignmentId: idOf(assignment._id),
            facultyId: assignment.facultyProfile?.facultyId ?? null,
            designation: assignment.facultyProfile?.designation ?? null,
            name: assignment.mentor?.name ?? null,
            email: assignment.mentor?.email ?? null,
            assignmentDate: assignment.assignmentDate,
          }
        : null,
      backlogCount: academicSummary?.backlogCount ?? null,
      previousSemesterResults,
    },
  });
});

router.patch("/students/:studentId", async (request, response) => {
  const mentorOnly = normalizeRole(request.authUser.role) === "MENTOR";
  const allowed = mentorOnly
    ? ["fullName", "profileInfo", "academicYear", "semester", "section"]
    : studentFields.filter((field) => field !== "userId");
  const error = validateStudentBody(request.body, true, allowed);
  if (error) return fail(response, 400, error);
  const unknown = Object.keys(request.body ?? {}).find((key) => !allowed.includes(key));
  if (unknown) return fail(response, 400, `Unsupported field: ${unknown}.`);
  if (mentorOnly && request.body.profileInfo) {
    const permittedProfileFields = new Set(["personalEmail", "phoneNumber", "phone", "address"]);
    const unsupportedProfileField = Object.keys(request.body.profileInfo)
      .find((field) => !permittedProfileFields.has(field));
    if (unsupportedProfileField) {
      return fail(response, 400, `Mentors cannot update profileInfo.${unsupportedProfileField}.`);
    }
  }
  const student = mentorOnly
    ? await Student.findById(request.params.studentId)
      .populate("user", "name email status")
    : await getScopedProfile(Student, request.params.studentId, request, response, "Student");
  if (!student) return;
  if (mentorOnly && !(await canAccessStudent(request.authUser, student))) {
    return fail(response, 403, "You can only update students currently assigned to you.");
  }
  const update = {};
  for (const field of allowed) {
    if (request.body[field] !== undefined) update[field] = request.body[field];
  }
  const departmentId = update.departmentId
    ? departmentForRequest(request, response, update.departmentId)
    : idOf(student.department);
  if (!departmentId) return;
  delete update.departmentId;
  if (departmentId !== idOf(student.department)) {
    if (!(await validateDepartment(departmentId))) {
      return fail(response, 400, "Select an existing active department.");
    }
    const assigned = await MentorAssignment.exists({
      $or: [{ studentProfile: student._id }, { student: student.user }],
      active: true,
    });
    if (assigned) {
      return fail(response, 409, "Reassign or unassign this student's mentor before changing department.");
    }
  }
  if (update.status === "active" && student.status === "inactive" && Object.keys(update).length === 1) {
    const activated = await Student.findOneAndUpdate(
      { _id: student._id, status: "inactive" },
      { $set: { status: "active" } },
      { new: true, runValidators: true },
    );
    if (!activated) return fail(response, 409, "Student profile changed concurrently; reload and retry.");
    const linkedUser = await User.findOneAndUpdate(
      {
        _id: idOf(student.user),
        department: student.department,
        role: "Student",
        status: "inactive",
      },
      { $set: { status: "active" }, $inc: { tokenVersion: 1 } },
      { new: true, runValidators: true },
    );
    if (!linkedUser) {
      await Student.updateOne({ _id: student._id, status: "active" }, { $set: { status: "inactive" } });
      return fail(response, 409, "The linked student account could not be activated.");
    }
    await writeAudit(request, "user.activate", "User", student.user, `Activated Student account ${linkedUser.email}.`);
    await writeAudit(request, "student.activate", "Student", activated._id, `Activated student ${activated.studentId}.`);
    return response.json({ data: safeStudent(activated) });
  }
  if (update.profileInfo) {
    update.profileInfo = { ...(student.profileInfo ?? {}), ...update.profileInfo };
  }
  if (update.studentId) update.studentId = update.studentId.trim().toUpperCase();
  if (update.fullName) update.fullName = update.fullName.trim();
  if (update.institutionalEmail) update.institutionalEmail = update.institutionalEmail.trim().toLowerCase();
  if (update.section) update.section = update.section.trim();
  const accountStatus = student.user?.status;
  if (!accountStatus || accountStatus !== student.status) {
    return fail(response, 409, "The student profile and linked account statuses are out of sync.");
  }
  if (update.status === "inactive") {
    const assigned = await MentorAssignment.exists({
      $or: [{ studentProfile: student._id }, { student: idOf(student.user) }],
      active: true,
    });
    if (assigned) return fail(response, 409, "Unassign this student before deactivation.");
  }
  if (update.status === "active" && student.status === "inactive") {
    return fail(response, 409, "Activate this account using the status-only action, then retry profile changes.");
  }
  const linkedChanges = {
    ...(update.fullName !== undefined ? { fullName: update.fullName } : {}),
    ...(update.institutionalEmail !== undefined ? { institutionalEmail: update.institutionalEmail } : {}),
    ...(departmentId !== idOf(student.department) ? { departmentId } : {}),
    ...(update.status !== undefined ? { status: update.status } : {}),
  };
  const userChanges = {
    ...(linkedChanges.fullName !== undefined ? { name: linkedChanges.fullName } : {}),
    ...(linkedChanges.institutionalEmail !== undefined ? { email: linkedChanges.institutionalEmail } : {}),
    ...(linkedChanges.departmentId !== undefined ? { department: linkedChanges.departmentId } : {}),
    ...(linkedChanges.status !== undefined ? { status: linkedChanges.status } : {}),
  };
  let linkedUser;
  try {
    if (Object.keys(userChanges).length) {
      const userUpdate = {
        $set: userChanges,
        ...(linkedChanges.status !== undefined && linkedChanges.status !== accountStatus
          ? { $inc: { tokenVersion: 1 } }
          : {}),
        ...(linkedChanges.status === "inactive"
          ? { $unset: { passwordResetTokenHash: 1, passwordResetExpiresAt: 1 } }
          : {}),
      };
      linkedUser = await User.findOneAndUpdate(
        {
          _id: idOf(student.user),
          department: student.department,
          role: "Student",
          status: accountStatus,
        },
        userUpdate,
        { new: true, runValidators: true },
      );
      if (!linkedUser) return fail(response, 409, "The linked student account changed concurrently; reload and retry.");
    }
  } catch (error) {
    if (error.code === 11000) return fail(response, 409, "That registration number or institutional email is already in use.");
    throw error;
  }
  let updated;
  try {
    updated = await Student.findOneAndUpdate(
      { _id: student._id, department: student.department, status: student.status },
      { $set: { ...update, department: departmentId } },
      { new: true, runValidators: true },
    );
    if (!updated) {
      if (linkedUser) {
        await User.updateOne(
          { _id: idOf(student.user), role: "Student" },
          {
            $set: {
              name: student.fullName,
              email: student.institutionalEmail,
              department: student.department,
              status: accountStatus,
            },
            $inc: { tokenVersion: 1 },
          },
        );
      }
      return fail(response, 409, "Student profile changed concurrently; reload and retry.");
    }
  } catch (error) {
    if (linkedUser) {
      await User.updateOne(
        { _id: idOf(student.user), role: "Student" },
        {
          $set: {
            name: student.fullName,
            email: student.institutionalEmail,
            department: student.department,
            status: accountStatus,
          },
          $inc: { tokenVersion: 1 },
        },
      );
    }
    if (error.code === 11000) return fail(response, 409, "That registration number or institutional email is already in use.");
    if (error.status === 409) return fail(response, 409, error.message);
    throw error;
  }
  if (!updated) return fail(response, 409, "Student profile changed concurrently; reload and retry.");
  if (linkedUser) {
    const action = linkedChanges.status === "inactive" ? "user.deactivate" : "user.update";
    await writeAudit(request, action, "User", idOf(student.user), `Updated Student account ${linkedUser.email}.`);
  }
  await writeAudit(request, "student.update", "Student", updated._id, `Updated student ${updated.studentId}.`);
  await notifyStudentProfileUpdated(updated, request.authUser);
  response.json({ data: safeStudent(updated) });
});

router.delete("/students/:studentId", async (request, response) => {
  const student = await getScopedProfile(Student, request.params.studentId, request, response, "Student");
  if (!student) return;
  const assigned = await MentorAssignment.exists({
    $or: [{ studentProfile: student._id }, { student: student.user }],
    active: true,
  });
  if (assigned) return fail(response, 409, "Unassign this student before deactivation.");
  const deactivated = await Student.findOneAndUpdate(
    { _id: student._id, status: "active", hasActiveMentor: { $ne: true } },
    { $set: { status: "inactive" } },
    { new: true, runValidators: true },
  );
  if (!deactivated) return fail(response, 409, "Student profile changed concurrently; reload and retry.");
  try {
    await deactivateLinkedUser(User, {
      userId: student.user,
      departmentId: student.department,
      role: "Student",
    });
  } catch (error) {
    await Student.updateOne({ _id: student._id, status: "inactive" }, { $set: { status: "active" } });
    if (error.status === 409) return fail(response, 409, error.message);
    throw error;
  }
  await writeAudit(request, "student.deactivate", "Student", deactivated._id, `Deactivated student ${deactivated.studentId}.`);
  response.json({ data: safeStudent(deactivated) });
});

router.get("/faculty", async (request, response) => {
  const filter = queryFilter(request, response);
  if (!filter) return;
  if (request.query.mentorAvailability !== undefined) {
    if (!["true", "false"].includes(request.query.mentorAvailability)) {
      return fail(response, 400, "mentorAvailability must be true or false.");
    }
    filter.mentorAvailability = request.query.mentorAvailability === "true";
  }
  if (request.query.designation) {
    const escaped = request.query.designation.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.designation = new RegExp(escaped, "i");
  }
  if (request.query.search) {
    const escaped = request.query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(escaped, "i");
    const userFilter = {
      role: "Faculty/Mentor",
      $or: [{ name: regex }, { email: regex }],
    };
    if (filter.department) userFilter.department = filter.department;
    const matchingUsers = await User.find(userFilter).select("_id").lean();
    filter.$or = [
      { facultyId: regex },
      { designation: regex },
      { user: { $in: matchingUsers.map(({ _id }) => _id) } },
    ];
  }
  const { page, limit, skip } = pageArgs(request.query);
  const [faculty, total] = await Promise.all([
    Faculty.find(filter).populate("user", "name email").sort({ facultyId: 1 }).skip(skip).limit(limit).lean(),
    Faculty.countDocuments(filter),
  ]);
  response.json(pageResult(faculty.map(safeFaculty), total, page, limit));
});

router.post("/faculty", async (request, response) => {
  const error = validateFacultyBody(request.body);
  if (error) return fail(response, 400, error);
  const departmentId = departmentForRequest(request, response, request.body.departmentId);
  if (!departmentId) return;
  if (!(await validateDepartment(departmentId))) return fail(response, 400, "Select an existing active department.");
  let linkedUser;
  let setupToken = null;
  let passwordSetupExpiresAt = null;
  if (request.body.userId) {
    const linked = await validateLinkedUser(request.body.userId, "Faculty/Mentor", departmentId);
    if (linked.message) return fail(response, 400, linked.message);
    if (
      (request.body.fullName && linked.user.name !== request.body.fullName.trim()) ||
      (request.body.institutionalEmail && linked.user.email !== request.body.institutionalEmail.trim().toLowerCase())
    ) return fail(response, 400, "fullName and institutionalEmail must match the linked user.");
    linkedUser = linked.user;
  } else {
    if (await User.exists({ email: request.body.institutionalEmail.trim().toLowerCase() })) {
      return fail(response, 409, "An account with this email already exists; provide its userId.");
    }
    const provisioned = await provisionLinkedUser({
      name: request.body.fullName,
      email: request.body.institutionalEmail,
      role: "Faculty/Mentor",
      departmentId,
    });
    linkedUser = provisioned.user;
    setupToken = provisioned.setupToken;
    passwordSetupExpiresAt = provisioned.passwordResetExpiresAt;
  }
  let faculty;
  const auditIds = [];
  try {
    faculty = await Faculty.create(toFacultyAttributes(request.body, departmentId, linkedUser._id));
    faculty.user = linkedUser;
    if (setupToken) {
      const userEvent = await writeAudit(request, "user.create", "User", linkedUser._id, `Provisioned Faculty/Mentor account ${linkedUser.email}.`);
      auditIds.push(userEvent._id);
    }
    const profileEvent = await writeAudit(request, "faculty.create", "Faculty", faculty._id, `Created faculty ${faculty.facultyId}.`);
    auditIds.push(profileEvent._id);
  } catch (error) {
    if (setupToken) await User.deleteOne({ _id: linkedUser._id });
    if (faculty) await Faculty.deleteOne({ _id: faculty._id });
    if (auditIds.length) await AuditLog.deleteMany({ _id: { $in: auditIds } });
    throw error;
  }
  response.status(201).json({
    data: safeFaculty(faculty),
    ...(setupToken ? {
      provisionedAccount: {
        user: safeUser(linkedUser),
        passwordSetupToken: setupToken,
        passwordSetupExpiresAt,
      },
    } : {}),
  });
});

router.get("/faculty/:facultyId/workload", async (request, response) => {
  const faculty = await getDepartmentProfileForRead(Faculty, request.params.facultyId, request, response, "Faculty");
  if (!faculty) return;
  if (
    normalizeRole(request.authUser.role) === "MENTOR" &&
    idOf(faculty.user) !== idOf(request.authUser._id)
  ) {
    return fail(response, 403, "Mentors can only view their own workload.");
  }
  const assignments = await MentorAssignment.find({ facultyProfile: faculty._id, active: true })
    .populate("studentProfile", "studentId fullName academicYear semester section")
    .lean();
  response.json({
    data: {
      faculty: safeFaculty(faculty),
      assignedMenteeCount: faculty.assignedMenteeCount,
      maxMenteeCapacity: faculty.maxMenteeCapacity,
      availableCapacity: Math.max(0, faculty.maxMenteeCapacity - faculty.assignedMenteeCount),
      students: assignments.map((assignment) => assignment.studentProfile).filter(Boolean),
    },
  });
});

router.get("/faculty/:facultyId", async (request, response, next) => {
  if (!objectId(request.params.facultyId)) return next();
  const faculty = await Faculty.findById(request.params.facultyId).populate("user", "name email");
  if (!faculty) return next();
  if (!canAccessDepartment(request.authUser, faculty.department)) {
    fail(response, 403, "You do not have access to this department.");
    return;
  }
  response.json({ data: safeFaculty(faculty) });
});

router.patch("/faculty/:facultyId", async (request, response) => {
  const allowed = facultyFields.filter((field) => !["userId", "departmentId"].includes(field));
  const profileFields = allowed.filter((field) => !["fullName", "institutionalEmail"].includes(field));
  const error = validateFacultyBody(request.body, true);
  if (error) return fail(response, 400, error);
  const unknown = Object.keys(request.body ?? {}).find((key) => !allowed.includes(key));
  if (unknown) return fail(response, 400, `Unsupported field: ${unknown}.`);
  const faculty = await getScopedProfile(Faculty, request.params.facultyId, request, response, "Faculty");
  if (!faculty) return;
  if (
    request.body.maxMenteeCapacity !== undefined &&
    request.body.maxMenteeCapacity < faculty.assignedMenteeCount
  ) {
    return fail(response, 400, "maxMenteeCapacity cannot be below the current assignedMenteeCount.");
  }
  const update = {};
  for (const field of profileFields) {
    if (request.body[field] !== undefined) update[field] = request.body[field];
  }
  const linkedChanges = {
    ...(request.body.fullName !== undefined ? { fullName: request.body.fullName } : {}),
    ...(request.body.institutionalEmail !== undefined
      ? { institutionalEmail: request.body.institutionalEmail }
      : {}),
  };
  let linkedUser;
  try {
    linkedUser = await updateLinkedUser(User, {
      userId: faculty.user,
      departmentId: faculty.department,
      role: "Faculty/Mentor",
      changes: linkedChanges,
    });
  } catch (error) {
    if (error.status === 409) return fail(response, 409, error.message);
    throw error;
  }
  if (update.facultyId) update.facultyId = update.facultyId.trim().toUpperCase();
  if (update.designation) update.designation = update.designation.trim();
  const filter = { _id: faculty._id };
  if (update.maxMenteeCapacity !== undefined) {
    filter.$expr = { $lte: ["$assignedMenteeCount", update.maxMenteeCapacity] };
  }
  if (update.status === "inactive") {
    const assigned = await MentorAssignment.exists({
      $or: [{ facultyProfile: faculty._id }, { mentor: faculty.user }],
      active: true,
    });
    if (assigned || faculty.assignedMenteeCount > 0) {
      return fail(response, 409, "Reassign this faculty member's students before deactivation.");
    }
    filter.assignedMenteeCount = 0;
  }
  let updated;
  try {
    updated = await Faculty.findOneAndUpdate(
      filter,
      { $set: update },
      { new: true, runValidators: true },
    ).populate("user", "name email");
    if (!updated) {
      if (linkedUser) {
        await restoreLinkedUser(User, {
          userId: faculty.user,
          departmentId: faculty.department,
          role: "Faculty/Mentor",
          previous: { name: faculty.user?.name, email: faculty.user?.email },
        });
      }
      return fail(response, 409, "Faculty profile changed concurrently or capacity is now below assigned workload.");
    }
    if (update.status === "inactive") {
      await deactivateLinkedUser(User, {
        userId: faculty.user,
        departmentId: faculty.department,
        role: "Faculty/Mentor",
      });
    }
  } catch (error) {
    if (linkedUser) {
      await restoreLinkedUser(User, {
        userId: faculty.user,
        departmentId: faculty.department,
        role: "Faculty/Mentor",
        previous: { name: faculty.user?.name, email: faculty.user?.email },
      });
    }
    if (update.status === "inactive") {
      await Faculty.updateOne({ _id: faculty._id, status: "inactive" }, { $set: { status: "active" } });
    }
    if (error.status === 409) return fail(response, 409, error.message);
    throw error;
  }
  if (!updated) {
    return fail(response, 409, "Faculty profile changed concurrently or capacity is now below assigned workload.");
  }
  if (linkedUser) {
    await writeAudit(request, "user.update", "User", faculty.user, `Updated Faculty/Mentor account ${linkedUser.email}.`);
  }
  if (update.status === "inactive") {
    await writeAudit(request, "user.deactivate", "User", faculty.user, `Deactivated Faculty/Mentor account for ${faculty.facultyId}.`);
  }
  await writeAudit(request, "faculty.update", "Faculty", updated._id, `Updated faculty ${updated.facultyId}.`);
  response.json({ data: safeFaculty(updated) });
});

router.delete("/faculty/:facultyId", async (request, response) => {
  const faculty = await getScopedProfile(Faculty, request.params.facultyId, request, response, "Faculty");
  if (!faculty) return;
  const assigned = await MentorAssignment.exists({
    $or: [{ facultyProfile: faculty._id }, { mentor: faculty.user }],
    active: true,
  });
  if (faculty.assignedMenteeCount > 0 || assigned) {
    return fail(response, 409, "Reassign this faculty member's students before deactivation.");
  }
  const deactivated = await Faculty.findOneAndUpdate(
    { _id: faculty._id, status: "active", assignedMenteeCount: 0 },
    { $set: { status: "inactive" } },
    { new: true, runValidators: true },
  ).populate("user", "name email");
  if (!deactivated) return fail(response, 409, "Faculty profile changed concurrently; reload and retry.");
  try {
    await deactivateLinkedUser(User, {
      userId: faculty.user,
      departmentId: faculty.department,
      role: "Faculty/Mentor",
    });
  } catch (error) {
    await Faculty.updateOne({ _id: faculty._id, status: "inactive" }, { $set: { status: "active" } });
    if (error.status === 409) return fail(response, 409, error.message);
    throw error;
  }
  await writeAudit(request, "user.deactivate", "User", faculty.user, `Deactivated Faculty/Mentor account for ${faculty.facultyId}.`);
  await writeAudit(request, "faculty.deactivate", "Faculty", deactivated._id, `Deactivated faculty ${deactivated.facultyId}.`);
  response.json({ data: safeFaculty(deactivated) });
});

async function scopedStudent(studentId, request, response) {
  const student = objectId(studentId) ? await Student.findById(studentId) : null;
  if (!student) {
    fail(response, 404, "Student not found.");
    return null;
  }
  if (!canManageDepartment(request.authUser, student.department)) {
    fail(response, 403, "You do not have access to this department.");
    return null;
  }
  const linked = await validateLinkedUser(idOf(student.user), "Student", idOf(student.department));
  if (linked.message) {
    fail(response, 409, linked.message);
    return null;
  }
  return student;
}

async function scopedFaculty(facultyId, departmentId, request, response) {
  const faculty = objectId(facultyId) ? await Faculty.findById(facultyId) : null;
  if (!faculty) {
    fail(response, 404, "Faculty not found.");
    return null;
  }
  if (
    idOf(faculty.department) !== idOf(departmentId) ||
    !canManageDepartment(request.authUser, faculty.department)
  ) {
    fail(response, 403, "Faculty must belong to the student's department.");
    return null;
  }
  const linked = await validateLinkedUser(idOf(faculty.user), "Faculty/Mentor", idOf(faculty.department));
  if (linked.message) {
    fail(response, 409, linked.message);
    return null;
  }
  return faculty;
}

async function createAssignment(request, student, faculty, assignmentDate = new Date(), shouldAudit = true) {
  const studentReserved = await Student.updateOne(
    { _id: student._id, status: "active", hasActiveMentor: { $ne: true } },
    { $set: { hasActiveMentor: true } },
  );
  if (studentReserved.modifiedCount !== 1 && studentReserved.nModified !== 1) {
    const error = new Error("Student is already assigned or inactive.");
    error.status = 409;
    throw error;
  }
  let reserved;
  try {
    reserved = await reserveFacultyCapacity(Faculty, faculty._id, faculty.department);
  } catch (error) {
    await Student.updateOne({ _id: student._id }, { $set: { hasActiveMentor: false } });
    throw error;
  }
  if (!reserved) {
    await Student.updateOne({ _id: student._id }, { $set: { hasActiveMentor: false } });
    const error = new Error("Faculty member is inactive, unavailable, or at capacity.");
    error.status = 409;
    throw error;
  }
  let assignment;
  try {
    assignment = await MentorAssignment.create({
      mentor: faculty.user,
      student: student.user,
      department: student.department,
      facultyProfile: faculty._id,
      studentProfile: student._id,
      assignedBy: request.authUser._id,
      assignmentDate,
      status: "active",
      active: true,
    });
    if (shouldAudit) {
      await writeAudit(request, "assignment.create", "MentorAssignment", assignment._id, `Assigned ${student.studentId} to ${faculty.facultyId}.`);
    }
    await Promise.all([
      createNotification({
        recipient: student.user,
        type: "assignment_created",
        title: "Mentor assigned",
        message: "A mentor has been assigned to support you.",
        resourceType: "MentorAssignment",
        resourceId: assignment._id,
        eventKey: `assignment:${assignment._id}:student`,
      }),
      createNotification({
        recipient: faculty.user,
        type: "assignment_created",
        title: "Student assigned",
        message: "A student has been assigned to your mentoring workload.",
        resourceType: "MentorAssignment",
        resourceId: assignment._id,
        eventKey: `assignment:${assignment._id}:mentor`,
      }),
    ]);
    return assignment;
  } catch (error) {
    if (assignment) {
      await MentorAssignment.deleteOne({ _id: assignment._id });
    }
    await Faculty.updateOne({ _id: faculty._id }, { $inc: { assignedMenteeCount: -1 } });
    await Student.updateOne({ _id: student._id }, { $set: { hasActiveMentor: false } });
    throw error;
  }
}

router.get("/assignments/unassigned", async (request, response) => {
  if (!["Admin", "HOD"].includes(request.authUser.role)) {
    return fail(response, 403, "Only administrators and HODs can review unassigned students.");
  }
  const departmentFilter = queryDepartmentFilter(request, response);
  if (!departmentFilter) return;
  const [profiles, legacyAssignments] = await Promise.all([
    MentorAssignment.distinct("studentProfile", { ...departmentFilter, active: true }),
    MentorAssignment.distinct("student", { ...departmentFilter, active: true }),
  ]);
  const assigned = [...profiles, ...await Student.distinct("_id", { user: { $in: legacyAssignments } })];
  const filter = { ...departmentFilter, status: "active", _id: { $nin: assigned } };
  const { page, limit, skip } = pageArgs(request.query);
  const [students, total] = await Promise.all([
    Student.find(filter).sort({ fullName: 1 }).skip(skip).limit(limit).lean(),
    Student.countDocuments(filter),
  ]);
  response.json(pageResult(students.map(safeStudent), total, page, limit));
});

async function listAssignments(request, response, requestedFacultyId = request.query.facultyId) {
  const departmentFilter = queryDepartmentFilter(request, response);
  if (!departmentFilter) return;
  const filter = { ...departmentFilter };
  if (normalizeRole(request.authUser.role) === "MENTOR") {
    const ownFaculty = await Faculty.findOne({ user: request.authUser._id }).select("_id");
    if (!ownFaculty) return fail(response, 403, "A faculty profile is required to view mentor assignments.");
    if (requestedFacultyId && requestedFacultyId !== idOf(ownFaculty._id)) {
      return fail(response, 403, "Mentors can only view their own assignments.");
    }
    filter.mentor = request.authUser._id;
  }
  if (request.query.active !== undefined) {
    if (!["true", "false"].includes(request.query.active)) return fail(response, 400, "active must be true or false.");
    filter.active = request.query.active === "true";
  }
  if (request.query.studentId) {
    if (!objectId(request.query.studentId)) return fail(response, 400, "studentId must be a valid profile ID.");
    filter.studentProfile = request.query.studentId;
  }
  if (requestedFacultyId) {
    if (!objectId(requestedFacultyId)) return fail(response, 400, "facultyId must be a valid profile ID.");
    filter.facultyProfile = requestedFacultyId;
  }
  const { page, limit, skip } = pageArgs(request.query);
  const [assignments, total] = await Promise.all([
    MentorAssignment.find(filter).sort({ assignmentDate: -1 }).skip(skip).limit(limit).lean(),
    MentorAssignment.countDocuments(filter),
  ]);
  response.json(pageResult(assignments.map(safeAssignment), total, page, limit));
}

router.get("/assignments", (request, response) => listAssignments(request, response));
router.get("/mentor-assignments", async (request, response) => {
  const mentorId = request.query.mentorId;
  if (mentorId === undefined) return listAssignments(request, response);
  if (!objectId(mentorId)) return fail(response, 400, "mentorId must be a valid ID.");
  const faculty = await Faculty.findOne({ $or: [{ _id: mentorId }, { user: mentorId }] });
  if (!faculty) return fail(response, 404, "Faculty profile not found.");
  return listAssignments(request, response, idOf(faculty._id));
});

router.post("/assignments", async (request, response) => {
  const unsupported = Object.keys(request.body ?? {}).find(
    (field) => !["studentId", "facultyId", "assignmentDate"].includes(field),
  );
  if (unsupported) return fail(response, 400, `Unsupported field: ${unsupported}.`);
  const { studentId, facultyId } = request.body ?? {};
  if (!objectId(studentId) || !objectId(facultyId)) return fail(response, 400, "studentId and facultyId must be valid profile IDs.");
  const assignmentDate = parseAssignmentDate(request.body?.assignmentDate);
  if (!assignmentDate) return fail(response, 400, "assignmentDate must be a valid date no later than today.");
  const student = await scopedStudent(studentId, request, response);
  if (!student) return;
  if (student.status !== "active") return fail(response, 409, "Inactive students cannot be assigned.");
  const faculty = await scopedFaculty(facultyId, student.department, request, response);
  if (!faculty) return;
  const existing = await MentorAssignment.exists({
    $or: [{ studentProfile: student._id }, { student: student.user }],
    active: true,
  });
  if (existing) return fail(response, 409, "Student already has an active mentor; use confirmed reassignment.");
  const assignment = await createAssignment(request, student, faculty, assignmentDate);
  response.status(201).json({ data: safeAssignment(assignment) });
});

async function bulkAssignmentHandler(request, response, assignments = request.body?.assignments) {
  if (!Array.isArray(assignments) || assignments.length === 0 || assignments.length > 500) {
    return fail(response, 400, "assignments must contain 1 to 500 records.");
  }
  const seenStudents = new Set();
  const validated = [];
  for (let index = 0; index < assignments.length; index += 1) {
    const item = assignments[index];
    const unsupported = Object.keys(item ?? {}).find(
      (field) => !["studentId", "facultyId", "assignmentDate"].includes(field),
    );
    if (unsupported) return fail(response, 400, `Assignment ${index + 1} contains unsupported field: ${unsupported}.`);
    if (!objectId(item?.studentId) || !objectId(item?.facultyId)) {
      return fail(response, 400, `Assignment ${index + 1} must include valid studentId and facultyId values.`);
    }
    const assignmentDate = parseAssignmentDate(item.assignmentDate);
    if (!assignmentDate) {
      return fail(response, 400, `Assignment ${index + 1} must have a valid assignmentDate no later than today.`);
    }
    if (seenStudents.has(item.studentId)) return fail(response, 400, "Bulk assignments cannot include a student more than once.");
    seenStudents.add(item.studentId);
    const student = await scopedStudent(item.studentId, request, response);
    if (!student) return;
    if (student.status !== "active") return fail(response, 409, `Student ${student.studentId} is inactive.`);
    const faculty = await scopedFaculty(item.facultyId, student.department, request, response);
    if (!faculty) return;
    if (await MentorAssignment.exists({
      $or: [{ studentProfile: student._id }, { student: student.user }],
      active: true,
    })) {
      return fail(response, 409, `Student ${student.studentId} already has an active mentor.`);
    }
    validated.push({ student, faculty, assignmentDate });
  }
  const created = [];
  try {
    for (const item of validated) {
      created.push(await createAssignment(request, item.student, item.faculty, item.assignmentDate, false));
    }
  } catch (error) {
    for (const assignment of created) {
      await MentorAssignment.deleteOne({ _id: assignment._id });
      await Faculty.updateOne({ _id: assignment.facultyProfile }, { $inc: { assignedMenteeCount: -1 } });
      await Student.updateOne({ _id: assignment.studentProfile }, { $set: { hasActiveMentor: false } });
    }
    throw error;
  }
  try {
    for (const assignment of created) {
      const student = validated.find((item) => idOf(item.student._id) === idOf(assignment.studentProfile)).student;
      const faculty = validated.find((item) => idOf(item.faculty._id) === idOf(assignment.facultyProfile)).faculty;
      await writeAudit(request, "assignment.create", "MentorAssignment", assignment._id, `Assigned ${student.studentId} to ${faculty.facultyId}.`);
    }
  } catch (error) {
    for (const assignment of created) {
      await MentorAssignment.deleteOne({ _id: assignment._id });
      await Faculty.updateOne({ _id: assignment.facultyProfile }, { $inc: { assignedMenteeCount: -1 } });
      await Student.updateOne({ _id: assignment.studentProfile }, { $set: { hasActiveMentor: false } });
    }
    await AuditLog.deleteMany({
      actor: request.authUser._id,
      action: "assignment.create",
      entityId: { $in: created.map((assignment) => idOf(assignment._id)) },
    });
    throw error;
  }
  const data = created.map(safeAssignment);
  response.status(201).json({ data, items: data });
}

router.post("/assignments/bulk", bulkAssignmentHandler);

router.post("/mentor-assignments", async (request, response) => {
  const { studentIds, mentorId } = request.body ?? {};
  if (!Array.isArray(studentIds) || studentIds.length === 0 || studentIds.length > 500) {
    return fail(response, 400, "studentIds must contain 1 to 500 IDs.");
  }
  if (!objectId(mentorId) || studentIds.some((id) => !objectId(id))) {
    return fail(response, 400, "mentorId and every studentId must be valid IDs.");
  }
  const faculty = await Faculty.findOne({
    $or: [{ _id: mentorId }, { user: mentorId }],
  });
  if (!faculty) return fail(response, 404, "Faculty profile not found.");
  const assignments = [];
  const seen = new Set();
  for (const id of studentIds) {
    const student = await Student.findOne({
      $or: [{ _id: id }, { user: id }],
    });
    if (!student) return fail(response, 404, "One or more student profiles were not found.");
    const profileId = idOf(student._id);
    if (seen.has(profileId)) return fail(response, 400, "studentIds cannot contain duplicate students.");
    seen.add(profileId);
    assignments.push({ studentId: profileId, facultyId: idOf(faculty._id) });
  }
  return bulkAssignmentHandler(request, response, assignments);
});

router.post("/assignments/:assignmentId/reassign", async (request, response) => {
  const unsupported = Object.keys(request.body ?? {}).find(
    (field) => !["confirmed", "facultyId", "departmentId", "assignmentDate"].includes(field),
  );
  if (unsupported) return fail(response, 400, `Unsupported field: ${unsupported}.`);
  if (request.body?.confirmed !== true) return fail(response, 400, "Explicit confirmed: true is required for reassignment.");
  if (!objectId(request.body?.facultyId)) return fail(response, 400, "facultyId must be a valid profile ID.");
  const assignmentDate = parseAssignmentDate(request.body.assignmentDate);
  if (!assignmentDate) return fail(response, 400, "assignmentDate must be a valid date no later than today.");
  if (!objectId(request.params.assignmentId)) return fail(response, 404, "Assignment not found.");
  const assignment = await MentorAssignment.findById(request.params.assignmentId);
  if (!assignment || !assignment.active) return fail(response, 404, "Active assignment not found.");
  const student = await scopedStudent(assignment.studentProfile, request, response);
  if (!student) return;
  const departmentId = request.body.departmentId === undefined
    ? idOf(student.department)
    : departmentForRequest(request, response, request.body.departmentId);
  if (!departmentId) return;
  if (departmentId !== idOf(student.department) && !(await validateDepartment(departmentId))) {
    return fail(response, 400, "Select an existing active department.");
  }
  const faculty = await scopedFaculty(request.body.facultyId, departmentId, request, response);
  if (!faculty) return;
  if (
    idOf(faculty._id) === idOf(assignment.facultyProfile) &&
    departmentId === idOf(student.department)
  ) return fail(response, 400, "Student is already assigned to this faculty member.");
  const reserved = await reserveFacultyCapacity(Faculty, faculty._id, faculty.department);
  if (!reserved) return fail(response, 409, "Faculty member is inactive, unavailable, or at capacity.");
  const endedAt = new Date();
  const previous = {
    mentor: assignment.mentor,
    facultyProfile: assignment.facultyProfile,
    assignedBy: assignment.assignedBy,
    assignmentDate: assignment.assignmentDate,
    endedAt,
  };
  const previousMentor = assignment.mentor;
  const movingDepartment = departmentId !== idOf(student.department);
  let studentMoved = false;
  let accountMoved = false;
  let assignmentUpdated = false;
  try {
    if (movingDepartment) {
      const studentMove = await Student.updateOne(
        { _id: student._id, department: student.department },
        { $set: { department: departmentId } },
      );
      if (studentMove.modifiedCount !== 1 && studentMove.nModified !== 1) {
        await Faculty.updateOne({ _id: faculty._id }, { $inc: { assignedMenteeCount: -1 } });
        return fail(response, 409, "Student department changed concurrently; reload and retry.");
      }
      studentMoved = true;
      const accountMove = await User.updateOne(
        { _id: student.user, department: student.department, role: "Student", status: "active" },
        { $set: { department: departmentId }, $inc: { tokenVersion: 1 } },
      );
      if (accountMove.modifiedCount !== 1 && accountMove.nModified !== 1) {
        await Student.updateOne({ _id: student._id, department: departmentId }, { $set: { department: student.department } });
        await Faculty.updateOne({ _id: faculty._id }, { $inc: { assignedMenteeCount: -1 } });
        return fail(response, 409, "The linked student account changed concurrently; reload and retry.");
      }
      accountMoved = true;
    }
    const result = await MentorAssignment.updateOne(
      {
        _id: assignment._id,
        active: true,
        facultyProfile: assignment.facultyProfile,
      },
      {
        $set: {
          mentor: faculty.user,
          facultyProfile: faculty._id,
          department: departmentId,
          assignedBy: request.authUser._id,
          assignmentDate,
          endedAt: null,
          status: "active",
        },
        $push: { reassignmentHistory: previous },
      },
    );
    if (result.modifiedCount !== 1 && result.nModified !== 1) {
      if (accountMoved) {
        await User.updateOne(
          { _id: student.user, department: departmentId, role: "Student" },
          { $set: { department: student.department }, $inc: { tokenVersion: 1 } },
        );
      }
      if (studentMoved) {
        await Student.updateOne({ _id: student._id, department: departmentId }, { $set: { department: student.department } });
      }
      await Faculty.updateOne({ _id: faculty._id }, { $inc: { assignedMenteeCount: -1 } });
      return fail(response, 409, "Assignment changed concurrently; reload and retry.");
    }
    assignmentUpdated = true;
    await Faculty.updateOne({ _id: assignment.facultyProfile }, { $inc: { assignedMenteeCount: -1 } });
    assignment.mentor = faculty.user;
    assignment.facultyProfile = faculty._id;
    assignment.department = departmentId;
    assignment.assignedBy = request.authUser._id;
    assignment.assignmentDate = assignmentDate;
    assignment.endedAt = null;
    assignment.status = "active";
    assignment.reassignmentHistory = [...(assignment.reassignmentHistory ?? []), previous];
    await writeAudit(request, "assignment.reassign", "MentorAssignment", assignment._id, `Reassigned ${student.studentId} to ${faculty.facultyId}.`);
    await Promise.all([
      createNotification({
        recipient: student.user,
        type: "assignment_reassigned",
        title: "Mentor assignment updated",
        message: "Your mentor assignment has changed.",
        resourceType: "MentorAssignment",
        resourceId: assignment._id,
        eventKey: `reassignment:${assignment._id}:${endedAt.getTime()}:student`,
      }),
      createNotification({
        recipient: previousMentor,
        type: "assignment_reassigned",
        title: "Mentor assignment changed",
        message: "A student has been reassigned from your mentoring workload.",
        resourceType: "MentorAssignment",
        resourceId: assignment._id,
        eventKey: `reassignment:${assignment._id}:${endedAt.getTime()}:previous`,
      }),
      createNotification({
        recipient: faculty.user,
        type: "assignment_reassigned",
        title: "Student assigned",
        message: "A student has been added to your mentoring workload.",
        resourceType: "MentorAssignment",
        resourceId: assignment._id,
        eventKey: `reassignment:${assignment._id}:${endedAt.getTime()}:mentor`,
      }),
    ]);
    response.json({ data: safeAssignment(assignment) });
  } catch (error) {
    if (assignmentUpdated) throw error;
    if (studentMoved || accountMoved) {
      await User.updateOne(
        { _id: student.user, department: departmentId, role: "Student" },
        { $set: { department: student.department }, $inc: { tokenVersion: 1 } },
      );
      await Student.updateOne(
        { _id: student._id, department: departmentId },
        { $set: { department: student.department } },
      );
    }
    await Faculty.updateOne({ _id: faculty._id }, { $inc: { assignedMenteeCount: -1 } });
    throw error;
  }
});

router.patch("/assignments/:assignmentId", async (request, response) => {
  const unsupported = Object.keys(request.body ?? {}).find((field) => field !== "assignmentDate");
  if (unsupported) return fail(response, 400, `Unsupported field: ${unsupported}.`);
  if (!isDateOnly(request.body?.assignmentDate) || request.body.assignmentDate > new Date().toISOString().slice(0, 10)) {
    return fail(response, 400, "assignmentDate must be a valid date no later than today.");
  }
  if (!objectId(request.params.assignmentId)) return fail(response, 404, "Assignment not found.");
  const assignment = await MentorAssignment.findById(request.params.assignmentId);
  if (!assignment || !assignment.active) return fail(response, 404, "Active assignment not found.");
  const student = await scopedStudent(assignment.studentProfile, request, response);
  if (!student) return;
  const updated = await MentorAssignment.findOneAndUpdate(
    { _id: assignment._id, active: true },
    { $set: { assignmentDate: new Date(`${request.body.assignmentDate}T00:00:00.000Z`) } },
    { new: true, runValidators: true },
  );
  if (!updated) return fail(response, 409, "Assignment changed concurrently; reload and retry.");
  await writeAudit(request, "assignment.update", "MentorAssignment", updated._id, `Updated mentor assignment date for ${student.studentId}.`);
  response.json({ data: safeAssignment(updated) });
});

router.delete("/assignments/:assignmentId", async (request, response) => {
  if (!objectId(request.params.assignmentId)) return fail(response, 404, "Assignment not found.");
  const assignment = await MentorAssignment.findById(request.params.assignmentId);
  if (!assignment || !assignment.active) return fail(response, 404, "Active assignment not found.");
  const student = await scopedStudent(assignment.studentProfile, request, response);
  if (!student) return;
  const endedAt = new Date();
  const deactivated = await MentorAssignment.updateOne(
    { _id: assignment._id, active: true },
    { $set: { active: false, status: "inactive", endedAt } },
  );
  if (deactivated.modifiedCount !== 1 && deactivated.nModified !== 1) {
    return fail(response, 409, "Assignment changed concurrently; reload and retry.");
  }
  await Promise.all([
    Faculty.updateOne(
      { _id: assignment.facultyProfile, assignedMenteeCount: { $gt: 0 } },
      { $inc: { assignedMenteeCount: -1 } },
    ),
    Student.updateOne({ _id: student._id }, { $set: { hasActiveMentor: false } }),
  ]);
  await writeAudit(request, "assignment.unassign", "MentorAssignment", assignment._id, `Unassigned ${student.studentId} from their mentor.`);
  await Promise.all([
    createNotification({
      recipient: student.user,
      type: "assignment_ended",
      title: "Mentor assignment ended",
      message: "Your mentor assignment has ended. Contact your department if you need support.",
      resourceType: "MentorAssignment",
      resourceId: assignment._id,
      eventKey: `unassignment:${assignment._id}:${endedAt.getTime()}:student`,
    }),
    createNotification({
      recipient: assignment.mentor,
      type: "assignment_ended",
      title: "Mentor assignment ended",
      message: "A student has been removed from your mentoring workload.",
      resourceType: "MentorAssignment",
      resourceId: assignment._id,
      eventKey: `unassignment:${assignment._id}:${endedAt.getTime()}:mentor`,
    }),
  ]);
  response.json({ data: safeAssignment({ ...assignment.toObject(), active: false, status: "inactive", endedAt }) });
});

router.get("/assignments/:assignmentId/history", async (request, response) => {
  const assignment = objectId(request.params.assignmentId)
    ? await MentorAssignment.findById(request.params.assignmentId)
      .populate("mentor", "name email")
      .populate("facultyProfile", "facultyId designation")
      .populate("reassignmentHistory.mentor", "name email")
      .populate("reassignmentHistory.facultyProfile", "facultyId designation")
      .lean()
    : null;
  if (!assignment) return fail(response, 404, "Assignment not found.");
  const student = await scopedStudent(assignment.studentProfile, request, response);
  if (!student) return;
  response.json({ data: safeAssignment(assignment) });
});

export default router;
