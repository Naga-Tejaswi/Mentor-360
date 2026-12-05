import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import AcademicSettings from "./models/AcademicSettings.js";
import AttendanceRecord from "./models/AttendanceRecord.js";
import Department from "./models/Department.js";
import MentorAssignment from "./models/MentorAssignment.js";
import Notification from "./models/Notification.js";
import User from "./models/User.js";
import {
  notifyAttendanceShortage,
  notifyStudentProfileUpdated,
} from "./services/notifications.js";

function mockQuery(value) {
  const query = {
    select() { return query; },
    sort() { return query; },
    lean() { return Promise.resolve(value); },
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
  };
  return query;
}

describe("role-scoped notifications", () => {
  const originals = {
    academicSettingsFindOne: AcademicSettings.findOne,
    attendanceAggregate: AttendanceRecord.aggregate,
    departmentFindById: Department.findById,
    assignmentFindOne: MentorAssignment.findOne,
    notificationUpdateOne: Notification.updateOne,
    userFind: User.find,
  };

  after(() => {
    AcademicSettings.findOne = originals.academicSettingsFindOne;
    AttendanceRecord.aggregate = originals.attendanceAggregate;
    Department.findById = originals.departmentFindById;
    MentorAssignment.findOne = originals.assignmentFindOne;
    Notification.updateOne = originals.notificationUpdateOne;
    User.find = originals.userFind;
  });

  it("notifies an affected student after staff updates the shared profile, but not on self-edits", async () => {
    const events = [];
    Notification.updateOne = async (filter, update) => {
      events.push({ filter, update });
      return { upsertedCount: 0 };
    };
    const student = {
      _id: "64b000000000000000000015",
      user: "64b000000000000000000005",
      updatedAt: new Date("2026-12-03T10:00:00.000Z"),
    };
    await notifyStudentProfileUpdated(student, { _id: "64b000000000000000000003" });
    assert.equal(events.length, 1);
    assert.equal(events[0].update.$setOnInsert.recipient, student.user);
    assert.equal(events[0].update.$setOnInsert.type, "student_profile_updated");
    await notifyStudentProfileUpdated(student, { _id: student.user });
    assert.equal(events.length, 1);
  });

  it("notifies only the student, active mentor, and department HOD when attendance falls below threshold", async () => {
    const studentId = "64b000000000000000000015";
    const studentUserId = "64b000000000000000000005";
    const mentorId = "64b000000000000000000003";
    const hodId = "64b000000000000000000004";
    const events = [];
    AcademicSettings.findOne = () => mockQuery({ minimumAttendancePercentage: 75 });
    AttendanceRecord.aggregate = async () => [{ conducted: 4, attended: 2 }];
    MentorAssignment.findOne = () => mockQuery({ mentor: mentorId });
    Department.findById = () => mockQuery({ hod: hodId });
    User.find = (filter) => {
      assert.deepEqual(filter._id.$in, [studentUserId, mentorId, hodId]);
      assert.equal(filter.status, "active");
      return mockQuery([
        { _id: studentUserId },
        { _id: mentorId },
        { _id: hodId },
      ]);
    };
    Notification.updateOne = async (filter, update) => {
      events.push({ filter, update });
      return { upsertedCount: 0 };
    };

    const sent = await notifyAttendanceShortage({
      _id: studentId,
      user: studentUserId,
      department: "64b000000000000000000010",
      semester: 3,
    });

    assert.equal(sent, true);
    assert.deepEqual(events.map((event) => event.update.$setOnInsert.recipient), [
      studentUserId,
      mentorId,
      hodId,
    ]);
    assert.ok(events.every((event) => event.update.$setOnInsert.type === "attendance_shortage"));
    AttendanceRecord.aggregate = async () => [{ conducted: 4, attended: 3 }];
    assert.equal(await notifyAttendanceShortage({
      _id: studentId,
      user: studentUserId,
      department: "64b000000000000000000010",
      semester: 3,
    }), false);
    assert.equal(events.length, 3);
  });
});
