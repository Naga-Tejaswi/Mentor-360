import mongoose from "mongoose";
import MentorAssignment from "../models/MentorAssignment.js";
import User from "../models/User.js";

function sameId(left, right) {
  return left != null && right != null && left.toString() === right.toString();
}

export function canAccessDepartment(user, departmentId) {
  if (["Admin", "Principal"].includes(user.role)) return true;
  return sameId(user.department, departmentId);
}

export async function canAccessStudent(user, student, assignmentModel = MentorAssignment) {
  if (["Admin", "Principal"].includes(user.role)) return true;
  if (user.role === "Student") return sameId(user._id, student._id);
  if (user.role === "HOD") return sameId(user.department, student.department);
  if (user.role === "Faculty/Mentor") {
    if (!sameId(user.department, student.department)) return false;
    return Boolean(
      await assignmentModel.exists({
        mentor: user._id,
        student: student._id,
        active: true,
      }),
    );
  }
  return false;
}

export async function authorizeDepartment(request, response, next) {
  const { departmentId } = request.params;
  if (!canAccessDepartment(request.authUser, departmentId)) {
    response.status(403).json({ status: "error", message: "You do not have access to this department." });
    return;
  }
  next();
}

export async function getStudentForAuthorizedRead(request, response, next) {
  const { studentId } = request.params;
  if (!mongoose.isValidObjectId(studentId)) {
    response.status(404).json({ status: "error", message: "Student not found." });
    return;
  }
  const student = await User.findOne({ _id: studentId, role: "Student" });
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
}
