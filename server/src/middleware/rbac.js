import MentorAssignment from "../models/MentorAssignment.js";

export const RBAC_ROLES = Object.freeze({
  STUDENT: "STUDENT",
  MENTOR: "MENTOR",
  HOD: "HOD",
  PRINCIPAL: "PRINCIPAL",
  ADMIN: "ADMIN",
});

const roleAliases = new Map([
  ["STUDENT", RBAC_ROLES.STUDENT],
  ["MENTOR", RBAC_ROLES.MENTOR],
  ["FACULTY/MENTOR", RBAC_ROLES.MENTOR],
  ["HOD", RBAC_ROLES.HOD],
  ["PRINCIPAL", RBAC_ROLES.PRINCIPAL],
  ["ADMIN", RBAC_ROLES.ADMIN],
]);

const rolePermissions = Object.freeze({
  [RBAC_ROLES.STUDENT]: new Set([
    "student:self:read",
    "student:self:request",
    "student:self:feedback",
    "student:self:notification",
  ]),
  [RBAC_ROLES.MENTOR]: new Set([
    "student:assigned:read",
    "student:assigned:profile:update",
    "student:assigned:provision",
    "attendance:assigned:manage",
    "academic:assigned:manage",
    "mentoring:assigned:manage",
    "request:assigned:manage",
    "notification:self:manage",
  ]),
  [RBAC_ROLES.HOD]: new Set([
    "department:self:read",
    "student:department:read",
    "student:department:manage",
    "faculty:department:manage",
    "attendance:department:manage",
    "academic:department:manage",
    "mentoring:department:read",
    "request:department:manage",
    "report:department:read",
    "notification:self:manage",
  ]),
  [RBAC_ROLES.PRINCIPAL]: new Set([
    "institution:read",
    "department:institution:read",
    "student:institution:read",
    "faculty:institution:read",
    "attendance:institution:read",
    "academic:institution:read",
    "mentoring:institution:read",
    "report:institution:read",
    "audit:institution:read",
  ]),
  [RBAC_ROLES.ADMIN]: new Set(["*"]),
});

export function normalizeRole(role) {
  if (typeof role !== "string") return null;
  return roleAliases.get(role.trim().toUpperCase()) ?? null;
}

export function hasPermission(user, permission) {
  const role = normalizeRole(user?.role);
  const permissions = role ? rolePermissions[role] : null;
  if (
    role === RBAC_ROLES.ADMIN &&
    permission.startsWith("student:self:")
  ) return false;
  return Boolean(permissions?.has("*") || permissions?.has(permission));
}

export function requirePermission(permission) {
  return (request, response, next) => {
    if (!request.authUser) {
      response.status(401).json({ status: "error", message: "Please sign in to continue." });
      return;
    }
    if (!hasPermission(request.authUser, permission)) {
      response.status(403).json({ status: "error", message: "You do not have permission to access this resource." });
      return;
    }
    next();
  };
}

function sameId(left, right) {
  const leftId = left?._id?.toString?.() ?? left?.toString?.() ?? null;
  const rightId = right?._id?.toString?.() ?? right?.toString?.() ?? null;
  return leftId !== null && rightId !== null && leftId === rightId;
}

function studentUserId(student) {
  return student?.user?._id?.toString?.() ??
    student?.user?.toString?.() ??
    student?._id?.toString?.() ??
    null;
}

export function buildDepartmentScope(user) {
  const role = normalizeRole(user?.role);
  if ([RBAC_ROLES.ADMIN, RBAC_ROLES.PRINCIPAL].includes(role)) return {};
  if ([RBAC_ROLES.HOD, RBAC_ROLES.MENTOR].includes(role) && user?.department) {
    return { department: user.department };
  }
  return null;
}

export async function canAccessStudent(user, student, assignmentModel = MentorAssignment) {
  const role = normalizeRole(user?.role);
  const targetUserId = studentUserId(student);
  const targetDepartment = student?.department?._id ?? student?.department;
  if (!role || !targetUserId) return false;

  if (role === RBAC_ROLES.ADMIN || role === RBAC_ROLES.PRINCIPAL) return true;
  if (role === RBAC_ROLES.STUDENT) return sameId(user._id, targetUserId);
  if (role === RBAC_ROLES.HOD) {
    return sameId(user.department, targetDepartment);
  }
  if (role === RBAC_ROLES.MENTOR) {
    if (!sameId(user.department, targetDepartment)) return false;
    return Boolean(await assignmentModel.exists({
      mentor: user._id,
      student: targetUserId,
      department: user.department,
      active: true,
    }));
  }
  return false;
}

export function requireStudentAccess({ resolveStudent, permission }) {
  return async (request, response, next) => {
    if (!request.authUser) {
      response.status(401).json({ status: "error", message: "Please sign in to continue." });
      return;
    }
    if (permission && !hasPermission(request.authUser, permission)) {
      response.status(403).json({ status: "error", message: "You do not have permission to access this resource." });
      return;
    }
    const student = await resolveStudent(request);
    if (!student) {
      response.status(404).json({ status: "error", message: "Student not found." });
      return;
    }
    if (!(await canAccessStudent(request.authUser, student))) {
      response.status(403).json({ status: "error", message: "You do not have access to this student." });
      return;
    }
    request.targetStudent = student;
    next();
  };
}
