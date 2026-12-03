import assert from "node:assert/strict";
import { test } from "node:test";
import request from "supertest";
import app from "./app.js";
import AcademicSettings from "./models/AcademicSettings.js";
import AuditLog from "./models/AuditLog.js";
import User from "./models/User.js";
import { signAccessToken } from "./middleware/auth.js";

process.env.JWT_SECRET = "test-jwt-secret-that-is-long-enough-for-security";
process.env.CSRF_SECRET = "test-csrf-secret-that-is-long-enough-for-security";

const admin = {
  _id: "64b000000000000000000001",
  role: "Admin",
  status: "active",
  tokenVersion: 0,
};

test("admin can configure or clear the institution attendance requirement", async () => {
  const originals = {
    userFindById: User.findById,
    settingsFindOne: AcademicSettings.findOne,
    auditCreate: AuditLog.create,
  };
  const settings = {
    _id: "64b000000000000000000050",
    academicYear: "2026-2027",
    semester: "Semester 1",
    enrollmentStatus: "open",
    minimumAttendancePercentage: null,
    updatedBy: admin._id,
    updatedAt: new Date("2026-10-01T00:00:00.000Z"),
    async save() {},
  };
  try {
    User.findById = () => ({
      select() { return this; },
      then(resolve, reject) { return Promise.resolve(admin).then(resolve, reject); },
    });
    AcademicSettings.findOne = () => ({
      sort() { return this; },
      populate() { return this; },
      lean() { return Promise.resolve(settings); },
      then(resolve, reject) { return Promise.resolve(settings).then(resolve, reject); },
    });
    AuditLog.create = async () => ({});

    const csrfResponse = await request(app).get("/api/auth/csrf");
    const csrfToken = csrfResponse.body.csrfToken;
    const csrfCookie = csrfResponse.headers["set-cookie"][0].split(";")[0];
    const cookie = `mentor_session=${signAccessToken(admin)}; ${csrfCookie}`;

    const initial = await request(app)
      .get("/api/academic-settings")
      .set("Cookie", cookie);
    assert.equal(initial.status, 200);
    assert.equal(initial.body.settings.minimumAttendancePercentage, null);

    const configured = await request(app)
      .put("/api/academic-settings")
      .set("Cookie", cookie)
      .set("X-CSRF-Token", csrfToken)
      .send({
        academicYear: "2026-2027",
        semester: "Semester 1",
        enrollmentStatus: "open",
        minimumAttendancePercentage: 75,
      });
    assert.equal(configured.status, 200);
    assert.equal(configured.body.settings.minimumAttendancePercentage, 75);
    assert.equal(settings.minimumAttendancePercentage, 75);

    const invalid = await request(app)
      .put("/api/academic-settings")
      .set("Cookie", cookie)
      .set("X-CSRF-Token", csrfToken)
      .send({
        academicYear: "2026-2027",
        semester: "Semester 1",
        enrollmentStatus: "open",
        minimumAttendancePercentage: 101,
      });
    assert.equal(invalid.status, 400);

    const cleared = await request(app)
      .put("/api/academic-settings")
      .set("Cookie", cookie)
      .set("X-CSRF-Token", csrfToken)
      .send({
        academicYear: "2026-2027",
        semester: "Semester 1",
        enrollmentStatus: "open",
        minimumAttendancePercentage: null,
      });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body.settings.minimumAttendancePercentage, null);
    assert.equal(settings.minimumAttendancePercentage, null);
  } finally {
    User.findById = originals.userFindById;
    AcademicSettings.findOne = originals.settingsFindOne;
    AuditLog.create = originals.auditCreate;
  }
});
