import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildDepartmentScope,
  canAccessStudent,
  hasPermission,
  normalizeRole,
  requirePermission,
} from "./rbac.js";

const departmentId = "64b000000000000000000010";
const studentUserId = "64b000000000000000000005";
const otherStudentUserId = "64b000000000000000000006";

describe("central RBAC policy", () => {
  it("maps existing persisted role names to the canonical role set", () => {
    assert.equal(normalizeRole("Student"), "STUDENT");
    assert.equal(normalizeRole("MENTOR"), "MENTOR");
    assert.equal(normalizeRole("Faculty/Mentor"), "MENTOR");
    assert.equal(normalizeRole("HOD"), "HOD");
    assert.equal(normalizeRole("Principal"), "PRINCIPAL");
    assert.equal(normalizeRole("unexpected"), null);
  });

  it("builds department scopes without accepting caller-provided department IDs", () => {
    assert.deepEqual(buildDepartmentScope({
      role: "HOD",
      department: departmentId,
    }), { department: departmentId });
    assert.deepEqual(buildDepartmentScope({
      role: "Faculty/Mentor",
      department: departmentId,
    }), { department: departmentId });
    assert.deepEqual(buildDepartmentScope({ role: "Principal" }), {});
    assert.equal(buildDepartmentScope({ role: "Student", department: departmentId }), null);
  });

  it("enforces self, department, and active mentor-assignment boundaries", async () => {
    const self = {
      _id: studentUserId,
      role: "STUDENT",
      department: departmentId,
    };
    const studentProfile = { user: studentUserId, department: departmentId };
    assert.equal(await canAccessStudent(self, studentProfile), true);
    assert.equal(await canAccessStudent(self, {
      user: otherStudentUserId,
      department: departmentId,
    }), false);

    const hod = { role: "HOD", department: departmentId };
    assert.equal(await canAccessStudent(hod, studentProfile), true);
    assert.equal(await canAccessStudent(hod, {
      user: studentUserId,
      department: "64b000000000000000000011",
    }), false);

    const mentor = {
      _id: "64b000000000000000000004",
      role: "MENTOR",
      department: departmentId,
    };
    const assigned = { exists: async () => ({ _id: "assignment" }) };
    const unassigned = { exists: async () => null };
    assert.equal(await canAccessStudent(mentor, studentProfile, assigned), true);
    assert.equal(await canAccessStudent(mentor, studentProfile, unassigned), false);
    assert.equal(await canAccessStudent({ role: "Principal" }, studentProfile), true);
  });

  it("keeps permissions role-specific and reports 401/403 at the middleware boundary", () => {
    assert.equal(hasPermission({ role: "Student" }, "student:self:request"), true);
    assert.equal(hasPermission({ role: "Student" }, "student:department:read"), false);
    assert.equal(hasPermission({ role: "Admin" }, "student:self:read"), false);
    assert.equal(hasPermission({ role: "MENTOR" }, "academic:assigned:manage"), true);
    assert.equal(hasPermission({ role: "MENTOR" }, "student:assigned:provision"), true);
    assert.equal(hasPermission({ role: "Student" }, "student:assigned:provision"), false);
    assert.equal(hasPermission({ role: "HOD" }, "academic:institution:read"), false);
    assert.equal(hasPermission({ role: "Principal" }, "report:institution:read"), true);

    const middleware = requirePermission("student:self:request");
    const invoke = (authUser) => {
      let nextCalled = false;
      const response = {
        statusCode: 200,
        body: null,
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(body) {
          this.body = body;
          return this;
        },
      };
      middleware({ authUser }, response, () => {
        nextCalled = true;
      });
      return { response, nextCalled };
    };
    assert.equal(invoke(null).response.statusCode, 401);
    assert.equal(invoke({ role: "HOD" }).response.statusCode, 403);
    assert.equal(invoke({ role: "Student" }).nextCalled, true);
  });
});
