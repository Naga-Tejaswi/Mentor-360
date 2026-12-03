import { Router } from "express";
import mongoose from "mongoose";
import Department from "../models/Department.js";
import {
  authorizeDepartment,
  getStudentForAuthorizedRead,
} from "../middleware/authorization.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();

router.get("/admin/ping", requireAuth, requireRole("Admin"), (_request, response) => {
  response.json({ status: "ok" });
});

router.get(
  "/departments/:departmentId",
  requireAuth,
  authorizeDepartment,
  async (request, response) => {
    if (!mongoose.isValidObjectId(request.params.departmentId)) {
      response.status(404).json({ status: "error", message: "Department not found." });
      return;
    }
    const department = await Department.findById(request.params.departmentId)
      .populate("hod", "name email")
      .lean();
    if (!department) {
      response.status(404).json({ status: "error", message: "Department not found." });
      return;
    }
    response.json({
      department: {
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
      },
    });
  },
);

router.get(
  "/students/:studentId",
  requireAuth,
  getStudentForAuthorizedRead,
  (request, response) => {
    response.json({ student: request.targetStudent.toSafeJSON() });
  },
);

export default router;
