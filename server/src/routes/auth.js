import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import Department from "../models/Department.js";
import Faculty from "../models/Faculty.js";
import MentorAssignment from "../models/MentorAssignment.js";
import Student from "../models/Student.js";
import User from "../models/User.js";
import { getSessionCookieOptions, requireAuth, signAccessToken } from "../middleware/auth.js";
import { issueCsrfToken, requireCsrf } from "../middleware/csrf.js";

const router = Router();
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    status: "error",
    message: "Too many sign-in attempts. Please wait 15 minutes and try again.",
  },
});
const dummyPasswordHash = bcrypt.hashSync("not-a-real-password", 12);
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function findRoleLoginUser(identifier, role) {
  const normalized = identifier.trim();
  if (role === "Admin") {
    if (!emailPattern.test(normalized) || normalized.length > 254) return null;
    return User.findOne({ email: normalized.toLowerCase(), role })
      .select("+passwordHash +tokenVersion");
  }

  if (role !== "Student" || !normalized || normalized.length > 254) return null;
  if (emailPattern.test(normalized)) {
    const user = await User.findOne({ email: normalized.toLowerCase(), role })
      .select("+passwordHash +tokenVersion");
    if (!user) return null;
    const profile = await Student.findOne({ user: user._id, status: "active" }).select("_id");
    return profile ? user : null;
  }

  const profile = await Student.findOne({
    studentId: normalized.toUpperCase(),
    status: "active",
  }).select("user");
  if (!profile) return null;
  return User.findOne({ _id: profile.user, role }).select("+passwordHash +tokenVersion");
}

async function authenticate(request, response, { role, expectedRole, identifier }) {
  const password =
    typeof request.body?.password === "string" ? request.body.password : "";
  if (typeof identifier !== "string" || identifier.trim().length === 0) {
    response.status(400).json({
      status: "error",
      message: role === "Student"
        ? "Enter your student ID or institutional email."
        : "Enter a valid institutional email address.",
    });
    return;
  }
  if (role !== "Student" && !emailPattern.test(identifier.trim())) {
    response.status(400).json({ status: "error", message: "Enter a valid institutional email address." });
    return;
  }
  if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
    response.status(400).json({ status: "error", message: "Password must contain at least 8 characters and no more than 72 bytes." });
    return;
  }

  const user = role
    ? await findRoleLoginUser(identifier, role)
    : await User.findOne({ email: identifier.trim().toLowerCase() })
      .select("+passwordHash +tokenVersion");
  const passwordMatches = await bcrypt.compare(password, user?.passwordHash ?? dummyPasswordHash);
  if (!user || !passwordMatches) {
    response.status(401).json({ status: "error", message: "Email or password is incorrect." });
    return;
  }
  if (expectedRole && user.role !== expectedRole) {
    response.status(403).json({
      status: "error",
      message: user.role === "Student"
        ? "Student accounts must use Student Login."
        : "The selected role does not match your account. Select the role assigned by your institution.",
    });
    return;
  }
  if (user.status !== "active") {
    response.status(403).json({ status: "error", message: "This account is inactive. Contact your institution administrator." });
    return;
  }

  response.cookie("mentor_session", signAccessToken(user), getSessionCookieOptions());
  response.json({ user: user.toSafeJSON() });
}

router.get("/csrf", issueCsrfToken);

router.post("/login", loginLimiter, requireCsrf, (request, response) =>
  authenticate(request, response, {
    identifier: typeof request.body?.email === "string" ? request.body.email : "",
  }));
router.post("/student-login", loginLimiter, requireCsrf, (request, response) =>
  authenticate(request, response, {
    role: "Student",
    identifier: typeof request.body?.identifier === "string" ? request.body.identifier : "",
  }));
router.post("/admin-login", loginLimiter, requireCsrf, (request, response) =>
  authenticate(request, response, {
    role: "Admin",
    identifier: typeof request.body?.email === "string" ? request.body.email : "",
  }));
router.post("/institution-login", loginLimiter, requireCsrf, (request, response) => {
  const allowedRoles = ["Faculty/Mentor", "HOD", "Principal"];
  if (!allowedRoles.includes(request.body?.role)) {
    response.status(400).json({
      status: "error",
      message: "Select Mentor, HOD, or Principal to continue.",
    });
    return;
  }
  return authenticate(request, response, {
    expectedRole: request.body.role,
    identifier: typeof request.body?.email === "string" ? request.body.email : "",
  });
});

router.get("/me", requireAuth, (request, response) => {
  response.json({ user: request.authUser.toSafeJSON() });
});

router.post("/logout", requireCsrf, requireAuth, async (request, response) => {
  await User.updateOne({ _id: request.authUser._id }, { $inc: { tokenVersion: 1 } });
  response.clearCookie("mentor_session", getSessionCookieOptions());
  response.status(204).end();
});

router.post("/password-reset", requireCsrf, async (request, response) => {
  const token = typeof request.body?.token === "string" ? request.body.token : "";
  const password = typeof request.body?.password === "string" ? request.body.password : "";
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) {
    response.status(400).json({ status: "error", message: "Password setup token is invalid or expired." });
    return;
  }
  if (password.length < 12 || Buffer.byteLength(password, "utf8") > 72) {
    response.status(400).json({ status: "error", message: "Choose a password of at least 12 characters and no more than 72 bytes." });
    return;
  }
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const passwordHash = await bcrypt.hash(password, 12);
  const user = await User.findOneAndUpdate(
    {
      passwordResetTokenHash: tokenHash,
      passwordResetExpiresAt: { $gt: new Date() },
    },
    {
      $set: { passwordHash },
      $unset: { passwordResetTokenHash: 1, passwordResetExpiresAt: 1 },
      $inc: { tokenVersion: 1 },
    },
    { new: true, runValidators: true },
  );
  if (!user) {
    response.status(400).json({ status: "error", message: "Password setup token is invalid or expired." });
    return;
  }
  response.json({ message: "Password set. Sign in with your institutional email once your account is active." });
});

router.post("/demo-accounts", requireCsrf, async (request, response) => {
  const remoteAddress = request.socket.remoteAddress ?? "";
  const isLoopback =
    remoteAddress === "::1" ||
    remoteAddress === "127.0.0.1" ||
    remoteAddress.startsWith("::ffff:127.");
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.ENABLE_DEMO_ACCOUNTS !== "true" ||
    !isLoopback
  ) {
    response.status(404).json({ status: "error", message: "Route not found." });
    return;
  }

  const accounts = [
    { name: "Demo Administrator", email: "admin@demo.local", role: "Admin" },
    { name: "Demo Principal", email: "principal@demo.local", role: "Principal" },
    { name: "Demo HOD", email: "hod@demo.local", role: "HOD" },
    { name: "Demo Mentor", email: "mentor@demo.local", role: "Faculty/Mentor" },
    { name: "Demo Student", email: "student@demo.local", role: "Student" },
  ];
  const department = await Department.findOneAndUpdate(
    { code: "DEMO" },
    { $setOnInsert: { name: "Demo Department", code: "DEMO" } },
    { upsert: true, new: true },
  );
  const credentials = [];
  const demoUsers = new Map();
  for (const account of accounts) {
    let user = await User.findOne({ email: account.email })
      .select("+passwordResetTokenHash +passwordResetExpiresAt");
    let passwordSetupToken;
    if (!user) {
      passwordSetupToken = randomBytes(32).toString("base64url");
      [user] = await User.create([{
        ...account,
        ...(account.role === "HOD" ||
          account.role === "Faculty/Mentor" ||
          account.role === "Student"
          ? { department: department._id }
          : {}),
        passwordHash: randomBytes(48).toString("base64url"),
        passwordResetTokenHash: createHash("sha256").update(passwordSetupToken).digest("hex"),
        passwordResetExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        status: "active",
      }]);
    }
    if (user.role !== account.role) {
      response.status(409).json({ status: "error", message: `The existing ${account.email} account has an unexpected role.` });
      return;
    }
    demoUsers.set(account.role, user);
    credentials.push({ ...account, ...(passwordSetupToken ? { passwordSetupToken } : {}) });
  }

  const demoMentor = demoUsers.get("Faculty/Mentor");
  const demoStudent = demoUsers.get("Student");
  const faculty = await Faculty.findOneAndUpdate(
    { user: demoMentor._id },
    {
      $setOnInsert: {
        department: department._id,
        facultyId: "DEMO-FACULTY-001",
        designation: "Mentor",
        mentorAvailability: true,
        maxMenteeCapacity: 10,
        assignedMenteeCount: 0,
        status: "active",
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  const student = await Student.findOneAndUpdate(
    { user: demoStudent._id },
    {
      $setOnInsert: {
        department: department._id,
        studentId: "DEMO-STUDENT-001",
        fullName: demoStudent.name,
        institutionalEmail: demoStudent.email,
        academicYear: 1,
        semester: 1,
        section: "A",
        enrollmentStatus: "enrolled",
        status: "active",
        hasActiveMentor: false,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  let assignment = await MentorAssignment.findOne({ student: demoStudent._id, active: true });
  if (!assignment) {
    assignment = await MentorAssignment.create({
      mentor: demoMentor._id,
      student: demoStudent._id,
      department: department._id,
      facultyProfile: faculty._id,
      studentProfile: student._id,
      active: true,
    });
  } else if (!assignment.facultyProfile || !assignment.studentProfile || !assignment.department) {
    await MentorAssignment.updateOne(
      { _id: assignment._id },
      { $set: { facultyProfile: faculty._id, studentProfile: student._id, department: department._id } },
    );
  }
  const activeAssignments = await MentorAssignment.countDocuments({
    facultyProfile: faculty._id,
    active: true,
  });
  await Promise.all([
    Faculty.updateOne({ _id: faculty._id }, { $set: { assignedMenteeCount: activeAssignments } }),
    Student.updateOne({ _id: student._id }, { $set: { hasActiveMentor: true } }),
  ]);

  response.status(201).json({
    message: "Demo accounts and linked student/faculty profiles are ready. Save any new one-time password setup tokens; they are shown only once.",
    accounts: credentials.map(({ name, email, role, passwordSetupToken }) => ({
      name,
      email,
      role,
      ...(passwordSetupToken ? { passwordSetupToken } : {}),
    })),
  });
});

export default router;
