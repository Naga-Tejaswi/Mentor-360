import { Router } from "express";
import MentorAssignment from "../models/MentorAssignment.js";
import Department from "../models/Department.js";
import Student from "../models/Student.js";
import { createNotification } from "../services/notifications.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { canAccessAcademicStudent, resolveStudentProfile } from "./academicRecords.js";
import {
  recalculateSupportRiskAssessment,
  safeSupportRiskAssessment,
} from "../services/supportRisk.js";

const router = Router();

function fail(response, status, message) {
  response.status(status).json({ status: "error", message });
}

function idOf(value) {
  return value?._id?.toString?.() ?? value?.toString?.() ?? null;
}

export function buildMentorRiskScope(user) {
  return {
    assignments: {
      mentor: user._id,
      department: user.department,
      active: true,
    },
    students: {
      status: "active",
      department: user.department,
    },
  };
}

router.get("/students/:studentId/risk", requireAuth, async (request, response) => {
  if (!["Admin", "Principal", "HOD", "Faculty/Mentor", "Student"].includes(request.authUser.role)) {
    return fail(response, 403, "You do not have permission to view support-risk assessments.");
  }
  const student = await resolveStudentProfile(request.params.studentId);
  if (!student) return fail(response, 404, "Student not found.");
  if (!(await canAccessAcademicStudent(request.authUser, student))) {
    return fail(response, 403, "You do not have access to this student's assessment.");
  }
  const assessment = await recalculateSupportRiskAssessment(student);
  if (["High Support Need", "Very High Support Need"].includes(assessment.category)) {
    const [assignment, department] = await Promise.all([
      MentorAssignment.findOne({ student: student.user, active: true }).select("mentor"),
      Department.findById(student.department).select("hod"),
    ]);
    const recipients = new Set([idOf(assignment?.mentor), idOf(department?.hod)].filter(Boolean));
    await Promise.all([...recipients].map((recipient) => createNotification({
      recipient,
      type: "academic_support_alert",
      title: "Student support review recommended",
      message: "A support indicator suggests reviewing this student's academic support plan.",
      resourceType: "Student",
      resourceId: student._id,
      eventKey: `support-risk:${idOf(student)}:${assessment.category}:${assessment.ruleVersion}:${recipient}`,
    })));
  }
  response.json({ data: safeSupportRiskAssessment(assessment) });
});

router.get(
  "/support/risk-assessments",
  requireAuth,
  requireRole("Admin", "HOD", "Faculty/Mentor"),
  async (request, response) => {
    let studentFilter = { status: "active" };
    if (request.authUser.role === "HOD") {
      if (!request.authUser.department) {
        return fail(response, 403, "A department must be assigned before viewing department support-risk assessments.");
      }
      studentFilter.department = request.authUser.department;
    } else if (request.authUser.role === "Faculty/Mentor") {
      if (!request.authUser.department) {
        return fail(response, 403, "A department must be assigned before viewing mentor support-risk assessments.");
      }
      const scope = buildMentorRiskScope(request.authUser);
      const assignments = await MentorAssignment.find({
        ...scope.assignments,
      }).select("student");
      studentFilter = {
        ...studentFilter,
        ...scope.students,
        user: { $in: assignments.map((assignment) => assignment.student) },
      };
    }

    const [total, students] = await Promise.all([
      Student.countDocuments(studentFilter),
      Student.find(studentFilter)
        .select("user department studentId fullName")
        .sort({ fullName: 1 })
        .limit(100),
    ]);
    const data = await Promise.all(students.map(async (student) => ({
      student: {
        id: idOf(student),
        userId: idOf(student.user),
        departmentId: idOf(student.department),
        studentId: student.studentId,
        fullName: student.fullName,
      },
      assessment: safeSupportRiskAssessment(
        await recalculateSupportRiskAssessment(student),
      ),
    })));
    data.sort((left, right) =>
      (right.assessment.score ?? -1) - (left.assessment.score ?? -1));
    response.json({
      data,
      pagination: { total, returned: data.length, limit: 100 },
    });
  },
);

export default router;
