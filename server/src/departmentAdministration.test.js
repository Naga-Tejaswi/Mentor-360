import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import mongoose from "mongoose";
import request from "supertest";
import app from "./app.js";
import AuditLog from "./models/AuditLog.js";
import Department from "./models/Department.js";
import DepartmentAnnouncement from "./models/DepartmentAnnouncement.js";
import DepartmentObservation from "./models/DepartmentObservation.js";
import Faculty from "./models/Faculty.js";
import InstitutionAnnouncement from "./models/InstitutionAnnouncement.js";
import Notification from "./models/Notification.js";
import Student from "./models/Student.js";
import User from "./models/User.js";
import { signAccessToken } from "./middleware/auth.js";

process.env.JWT_SECRET = "test-jwt-secret-that-is-long-enough-for-security";
process.env.CSRF_SECRET = "test-csrf-secret-that-is-long-enough-for-security";
process.env.NODE_ENV = "test";

const departmentId = new mongoose.Types.ObjectId("64b000000000000000000010");
const otherDepartmentId = new mongoose.Types.ObjectId("64b000000000000000000011");
const hodId = new mongoose.Types.ObjectId("64b000000000000000000041");
const announcementId = new mongoose.Types.ObjectId("64b000000000000000000051");

function mockQuery(value) {
  const query = {
    select() { return query; },
    populate() { return query; },
    sort() { return query; },
    limit() { return query; },
    lean() { return query; },
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
  };
  return query;
}

function authenticatedCookie(user) {
  return `mentor_session=${signAccessToken(user)}`;
}

describe("department announcements and observations", () => {
  const originals = {
    auditCreate: AuditLog.create,
    announcementCreate: DepartmentAnnouncement.create,
    announcementFind: DepartmentAnnouncement.find,
    announcementFindOneAndUpdate: DepartmentAnnouncement.findOneAndUpdate,
    observationCreate: DepartmentObservation.create,
    observationFind: DepartmentObservation.find,
    institutionAnnouncementCreate: InstitutionAnnouncement.create,
    departmentFindOne: Department.findOne,
    facultyFindOne: Faculty.findOne,
    studentFindOne: Student.findOne,
    userFindById: User.findById,
    userFind: User.find,
    notificationUpdateOne: Notification.updateOne,
    notificationUpdateMany: Notification.updateMany,
  };

  after(() => {
    AuditLog.create = originals.auditCreate;
    DepartmentAnnouncement.create = originals.announcementCreate;
    DepartmentAnnouncement.find = originals.announcementFind;
    DepartmentAnnouncement.findOneAndUpdate = originals.announcementFindOneAndUpdate;
    DepartmentObservation.create = originals.observationCreate;
    DepartmentObservation.find = originals.observationFind;
    InstitutionAnnouncement.create = originals.institutionAnnouncementCreate;
    Department.findOne = originals.departmentFindOne;
    Faculty.findOne = originals.facultyFindOne;
    Student.findOne = originals.studentFindOne;
    User.findById = originals.userFindById;
    User.find = originals.userFind;
    Notification.updateOne = originals.notificationUpdateOne;
    Notification.updateMany = originals.notificationUpdateMany;
  });

  it("publishes an audited announcement scoped to the authenticated HOD department", async () => {
    const hod = {
      _id: hodId,
      role: "HOD",
      status: "active",
      tokenVersion: 0,
      department: departmentId,
      name: "Department Head",
    };
    const department = { _id: departmentId, name: "Computing", code: "COMP" };
    const created = {
      _id: announcementId,
      ...department,
      title: "Exam timetable",
      body: "The timetable is available.",
      audience: "all",
      publishedAt: new Date("2026-12-01T10:00:00.000Z"),
      expiresAt: null,
      createdBy: hodId,
      createdAt: new Date("2026-12-01T10:00:00.000Z"),
    };
    const auditRows = [];
    User.findById = () => mockQuery(hod);
    User.find = () => mockQuery([]);
    Department.findOne = () => mockQuery(department);
    DepartmentAnnouncement.create = async (value) => {
      assert.equal(value.department, departmentId);
      assert.equal(value.createdBy, hodId);
      assert.equal("departmentId" in value, false);
      return created;
    };
    AuditLog.create = async (value) => {
      auditRows.push(value);
      return value;
    };
    const csrf = await request(app).get("/api/auth/csrf");
    const csrfCookie = csrf.headers["set-cookie"][0].split(";")[0];
    const response = await request(app)
      .post("/api/department/announcements")
      .set("Cookie", `${csrfCookie}; ${authenticatedCookie(hod)}`)
      .set("X-CSRF-Token", csrf.body.csrfToken)
      .send({
        title: "Exam timetable",
        body: "The timetable is available.",
        audience: "all",
        departmentId: otherDepartmentId.toString(),
      });

    assert.equal(response.status, 400);
    assert.match(response.body.message, /Unsupported announcement field/);
    assert.equal(auditRows.length, 0);

    const validResponse = await request(app)
      .post("/api/department/announcements")
      .set("Cookie", `${csrfCookie}; ${authenticatedCookie(hod)}`)
      .set("X-CSRF-Token", csrf.body.csrfToken)
      .send({
        title: "Exam timetable",
        body: "The timetable is available.",
        audience: "all",
      });

    assert.equal(validResponse.status, 201);
    assert.equal(validResponse.body.announcement.title, "Exam timetable");
    assert.equal(auditRows.length, 1);
    assert.equal(auditRows[0].action, "department.announcement.create");
  });

  it("does not allow student accounts to publish announcements", async () => {
    const student = {
      _id: new mongoose.Types.ObjectId(),
      role: "Student",
      status: "active",
      tokenVersion: 0,
      department: departmentId,
    };
    User.findById = () => mockQuery(student);
    const response = await request(app)
      .post("/api/department/announcements")
      .set("Cookie", authenticatedCookie(student))
      .send({ title: "Not allowed", body: "Student cannot publish." });

    assert.equal(response.status, 403);
  });

  it("returns announcements for the signed-in department and audience only", async () => {
    const mentor = {
      _id: new mongoose.Types.ObjectId(),
      role: "Faculty/Mentor",
      status: "active",
      tokenVersion: 0,
      department: departmentId,
    };
    const department = { _id: departmentId, name: "Computing", code: "COMP" };
    const announcementFilter = [];
    User.findById = () => mockQuery(mentor);
    Faculty.findOne = () => mockQuery({ department: departmentId });
    Department.findOne = () => mockQuery(department);
    DepartmentAnnouncement.find = (filter) => {
      announcementFilter.push(filter);
      return mockQuery([{
        _id: announcementId,
        title: "Mentor meeting",
        body: "Please attend.",
        audience: "mentors",
        publishedAt: new Date(),
        createdBy: { name: "HOD" },
      }]);
    };
    const response = await request(app)
      .get("/api/department/announcements")
      .set("Cookie", authenticatedCookie(mentor));

    assert.equal(response.status, 200);
    assert.equal(response.body.department.code, "COMP");
    assert.equal(response.body.announcements[0].title, "Mentor meeting");
    assert.equal(announcementFilter[0].department, departmentId);
    assert.deepEqual(announcementFilter[0].audience, { $in: ["mentors", "all"] });
    assert.equal(await request(app)
      .get(`/api/department/announcements?departmentId=${otherDepartmentId}`)
      .set("Cookie", authenticatedCookie(mentor)).then((result) => result.status), 400);
  });

  it("records department observations for HODs only and writes an audit entry", async () => {
    const hod = {
      _id: hodId,
      role: "HOD",
      status: "active",
      tokenVersion: 0,
      department: departmentId,
    };
    const createdObservation = {
      _id: announcementId,
      title: "Lab scheduling",
      body: "Coordinate the updated lab timetable.",
      createdAt: new Date(),
      createdBy: { name: "Department Head" },
    };
    const auditRows = [];
    User.findById = () => mockQuery(hod);
    Department.findOne = () => mockQuery({ _id: departmentId, name: "Computing", code: "COMP" });
    DepartmentObservation.create = async (value) => {
      assert.equal(value.department, departmentId);
      assert.equal(value.createdBy, hodId);
      return createdObservation;
    };
    AuditLog.create = async (value) => {
      auditRows.push(value);
      return value;
    };
    const csrf = await request(app).get("/api/auth/csrf");
    const csrfCookie = csrf.headers["set-cookie"][0].split(";")[0];
    const response = await request(app)
      .post("/api/department/observations")
      .set("Cookie", `${csrfCookie}; ${authenticatedCookie(hod)}`)
      .set("X-CSRF-Token", csrf.body.csrfToken)
      .send({ title: "Lab scheduling", body: "Coordinate the updated lab timetable." });

    assert.equal(response.status, 201);
    assert.equal(response.body.observation.title, "Lab scheduling");
    assert.equal(auditRows[0].action, "department.observation.create");
  });

  it("deactivates only an active announcement in the HOD's own department", async () => {
    const hod = {
      _id: hodId,
      role: "HOD",
      status: "active",
      tokenVersion: 0,
      department: departmentId,
    };
    let updateFilter;
    User.findById = () => mockQuery(hod);
    Department.findOne = () => mockQuery({ _id: departmentId, name: "Computing", code: "COMP" });
    DepartmentAnnouncement.findOneAndUpdate = async (filter) => {
      updateFilter = filter;
      return { _id: announcementId, title: "Timetable" };
    };
    Notification.updateMany = async () => ({ modifiedCount: 0 });
    AuditLog.create = async (value) => value;
    const csrf = await request(app).get("/api/auth/csrf");
    const csrfCookie = csrf.headers["set-cookie"][0].split(";")[0];
    const response = await request(app)
      .post(`/api/department/announcements/${announcementId}/deactivate`)
      .set("Cookie", `${csrfCookie}; ${authenticatedCookie(hod)}`)
      .set("X-CSRF-Token", csrf.body.csrfToken)
      .send({});

    assert.equal(response.status, 200);
    assert.equal(updateFilter.department, departmentId);
    assert.equal(updateFilter.active, true);
  });

  it("lets a Principal publish an audited institutional announcement and notifies only eligible roles", async () => {
    const principal = {
      _id: new mongoose.Types.ObjectId(),
      role: "Principal",
      status: "active",
      tokenVersion: 0,
    };
    const recipient = new mongoose.Types.ObjectId();
    const announcement = {
      _id: announcementId,
      title: "Institution notice",
      body: "The campus will be closed on Friday.",
      audience: "students",
      publishedAt: new Date(),
      expiresAt: null,
      createdBy: principal._id,
      createdAt: new Date(),
    };
    const notificationEvents = [];
    User.findById = () => mockQuery(principal);
    User.find = (filter) => {
      assert.deepEqual(filter.role, { $in: ["Student"] });
      assert.equal(filter.status, "active");
      return mockQuery([{ _id: recipient }]);
    };
    InstitutionAnnouncement.create = async (value) => {
      assert.equal(value.createdBy, principal._id);
      return announcement;
    };
    AuditLog.create = async (event) => {
      assert.equal(event.actorRole, "Principal");
      return event;
    };
    Notification.updateOne = async (filter, update) => {
      notificationEvents.push({ filter, update });
      return { upsertedCount: 0 };
    };
    const csrf = await request(app).get("/api/auth/csrf");
    const csrfCookie = csrf.headers["set-cookie"][0].split(";")[0];
    const response = await request(app)
      .post("/api/institution/announcements")
      .set("Cookie", `${csrfCookie}; ${authenticatedCookie(principal)}`)
      .set("X-CSRF-Token", csrf.body.csrfToken)
      .send({
        title: announcement.title,
        body: announcement.body,
        audience: "students",
      });

    assert.equal(response.status, 201);
    assert.equal(response.body.announcement.title, announcement.title);
    assert.equal(notificationEvents.length, 1);
    assert.equal(notificationEvents[0].update.$setOnInsert.recipient, recipient);
    assert.equal(notificationEvents[0].update.$setOnInsert.type, "institution_announcement");
    const forbidden = await request(app)
      .post("/api/institution/announcements")
      .set("Cookie", authenticatedCookie({
        _id: hodId,
        role: "HOD",
        status: "active",
        tokenVersion: 0,
        department: departmentId,
      }))
      .send({ title: "Not allowed", body: "HODs cannot publish institution announcements." });
    assert.equal(forbidden.status, 403);
  });
});
