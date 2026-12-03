import mongoose from "mongoose";
import User from "../models/User.js";
import {
  buildDepartmentScope,
  canAccessStudent,
  requireStudentAccess,
} from "./rbac.js";

export function canAccessDepartment(user, departmentId) {
  const scope = buildDepartmentScope(user);
  if (scope && Object.keys(scope).length === 0) return true;
  return Boolean(scope && scope.department?.toString?.() === departmentId?.toString?.());
}

export { canAccessStudent };

export async function authorizeDepartment(request, response, next) {
  const { departmentId } = request.params;
  if (!canAccessDepartment(request.authUser, departmentId)) {
    response.status(403).json({ status: "error", message: "You do not have access to this department." });
    return;
  }
  next();
}

export const getStudentForAuthorizedRead = requireStudentAccess({
  resolveStudent: async (request) => {
    const { studentId } = request.params;
    if (!mongoose.isValidObjectId(studentId)) return null;
    return User.findOne({ _id: studentId, role: "Student" }).select("_id department");
  },
});
