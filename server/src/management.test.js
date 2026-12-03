import assert from "node:assert/strict";
import test from "node:test";
import {
  manageableRoles,
  revokeActiveMentorAssignments,
  shouldRevokeMentorAssignments,
  synchronizeMentorProfile,
  validateUserInput,
} from "./routes/management.js";

test("student accounts are managed through linked student profiles, not generic account routes", () => {
  assert.deepEqual(manageableRoles, ["Principal", "HOD", "Faculty/Mentor"]);
  assert.equal(validateUserInput({
    name: "Student Example",
    email: "student@example.edu",
    role: "Student",
    department: "department-a",
  }), "Role must be Principal, HOD, or Faculty/Mentor. Manage student accounts through Student Management.");
  assert.equal(validateUserInput({
    name: "Mentor Example",
    email: "mentor@example.edu",
    role: "Faculty/Mentor",
    department: "64b000000000000000000010",
  }), null);
});

test("revokes mentor assignments when role, status, or department changes", () => {
  const unchanged = {
    originalRole: "Faculty/Mentor",
    originalStatus: "active",
    originalDepartmentId: "department-a",
    role: "Faculty/Mentor",
    status: "active",
    departmentId: "department-a",
  };
  assert.equal(shouldRevokeMentorAssignments(unchanged), false);
  assert.equal(shouldRevokeMentorAssignments({ ...unchanged, departmentId: "department-b" }), true);
  assert.equal(shouldRevokeMentorAssignments({ ...unchanged, status: "inactive" }), true);
  assert.equal(shouldRevokeMentorAssignments({ ...unchanged, role: "HOD" }), true);
  assert.equal(shouldRevokeMentorAssignments({
    ...unchanged,
    originalRole: "Student",
    role: "Faculty/Mentor",
  }), false);
});

test("deactivates only active assignments owned by the changed mentor", async () => {
  const calls = [];
  const assignments = [
    { _id: "assignment-1", facultyProfile: "faculty-1", studentProfile: "student-1", student: "user-1" },
    { _id: "assignment-2", facultyProfile: "faculty-1", studentProfile: "student-2", student: "user-2" },
  ];
  const query = {
    select(fields) {
      assert.equal(fields, "_id facultyProfile studentProfile student");
      return Promise.resolve(assignments);
    },
  };
  const models = {
    MentorAssignment: {
      find(filter) {
        calls.push({ operation: "find", filter });
        return query;
      },
      async updateOne(filter, update) {
        calls.push({ operation: "deactivate", filter, update });
        return { modifiedCount: 1 };
      },
      async exists(filter) {
        calls.push({ operation: "exists", filter });
        return null;
      },
    },
    Faculty: {
      async updateOne(filter, update) {
        calls.push({ operation: "capacity", filter, update });
        return { modifiedCount: 1 };
      },
    },
    Student: {
      async updateOne(filter, update) {
        calls.push({ operation: "student", filter, update });
        return { modifiedCount: 1 };
      },
    },
  };
  const result = await revokeActiveMentorAssignments("mentor-1", models);
  assert.equal(result.modifiedCount, 2);
  assert.deepEqual(calls[0], {
    operation: "find",
    filter: { mentor: "mentor-1", active: true },
  });
  assert.deepEqual(calls.filter(({ operation }) => operation === "deactivate"), [
    {
      operation: "deactivate",
      filter: { _id: "assignment-1", mentor: "mentor-1", active: true },
      update: { $set: { active: false, status: "inactive" } },
    },
    {
      operation: "deactivate",
      filter: { _id: "assignment-2", mentor: "mentor-1", active: true },
      update: { $set: { active: false, status: "inactive" } },
    },
  ]);
  assert.equal(calls.filter(({ operation }) => operation === "capacity").length, 2);
  assert.equal(calls.filter(({ operation }) => operation === "student").length, 2);
});

test("synchronizes linked faculty state when a mentor account changes department or is deactivated", async () => {
  const calls = [];
  const facultyModel = {
    findOne(filter) {
      assert.deepEqual(filter, { user: "mentor-1" });
      return { select: async () => ({ _id: "faculty-1" }) };
    },
    async updateOne(...args) { calls.push(args); return { matchedCount: 1 }; },
  };
  await synchronizeMentorProfile({
    _id: "mentor-1",
    role: "Faculty/Mentor",
    status: "active",
    department: "department-b",
  }, facultyModel);
  await synchronizeMentorProfile({
    _id: "mentor-1",
    role: "Faculty/Mentor",
    status: "inactive",
    department: "department-b",
  }, facultyModel);
  assert.deepEqual(calls, [
    [{ _id: "faculty-1" }, { $set: { department: "department-b", status: "active" } }],
    [{ _id: "faculty-1" }, { $set: { status: "inactive" } }],
  ]);
});
