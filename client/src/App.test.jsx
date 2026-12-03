import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.jsx";
import { landingPathForRole } from "./auth/AuthContext.jsx";
import { navigationItems } from "./navigation.js";

const api = vi.hoisted(() => ({
  getCsrfToken: vi.fn(),
  getCurrentUser: vi.fn(),
  getHealth: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  managementRequest: vi.fn(),
}));

vi.mock("./api.js", () => api);

const adminUser = {
  id: "admin-id",
  name: "Ada Admin",
  email: "ada@institution.edu",
  role: "Admin",
  department: null,
  status: "active",
};

const mentorUser = {
  id: "mentor-id",
  name: "Morgan Mentor",
  email: "morgan@institution.edu",
  role: "Faculty/Mentor",
  department: "department-id",
  status: "active",
};

describe("authentication and protected application routes", () => {
  beforeEach(() => {
    window.history.pushState({}, "", "/");
    api.getCsrfToken.mockResolvedValue("csrf-token");
    api.getCurrentUser.mockRejectedValue({ response: { status: 401 } });
    api.getHealth.mockResolvedValue({
      api: { status: "ok" },
      database: { connected: true, status: "connected" },
    });
    api.login.mockResolvedValue(adminUser);
    api.logout.mockResolvedValue();
    api.managementRequest.mockResolvedValue({
      counts: {
        students: 0,
        faculty: 0,
        departments: 0,
        activeAccounts: 0,
        activeMentorAssignments: 0,
      },
      recentActivity: [],
    });
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    vi.clearAllMocks();
  });

  it("redirects unauthenticated visitors to sign in", async () => {
    render(<App />);

    expect(await screen.findByRole("heading", { name: /the right support starts/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /student login/i })).toHaveAttribute("href", "/student-login");
    expect(screen.getByRole("link", { name: /institutional login/i })).toHaveAttribute("href", "/admin-login");
    expect(screen.getByRole("link", { name: /admin sign in/i })).toHaveAttribute("href", "/administrator-login");
    const brandLink = screen.getByRole("link", { name: "Mentor 360 home" });
    expect(brandLink).toHaveTextContent("Mentor 360");
    expect(brandLink.querySelector("img")).toHaveAttribute("src", "/images/mictech-logo.png");
  });

  it("maps each account role to its own workspace route", () => {
    expect(landingPathForRole("Admin")).toBe("/admin/dashboard");
    expect(landingPathForRole("Principal")).toBe("/principal/dashboard");
    expect(landingPathForRole("HOD")).toBe("/hod/dashboard");
    expect(landingPathForRole("Faculty/Mentor")).toBe("/mentor/dashboard");
    expect(landingPathForRole("Student")).toBe("/student/dashboard");
  });

  it("requires an institutional role and redirects to the selected account's role home", async () => {
    window.history.pushState({}, "", "/admin-login");
    const principalUser = {
      id: "principal-id",
      name: "Pat Principal",
      email: "pat@institution.edu",
      role: "Principal",
      department: null,
      status: "active",
    };
    api.login.mockResolvedValue(principalUser);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "Institutional Portal" });
    expect(screen.getByText("Manage assigned students and mentoring activities.")).toBeInTheDocument();
    expect(screen.getByText("Monitor department mentors and student performance.")).toBeInTheDocument();
    expect(screen.getByText("Monitor institution-wide academic and mentoring activities.")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Institutional email"), "bad-email");
    await user.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/valid institutional email/i);
    expect(api.login).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText("Institutional email"));
    await user.type(
      screen.getByLabelText("Institutional email"),
      "ADA@INSTITUTION.EDU",
    );
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/select mentor, hod, or principal/i);
    await user.click(screen.getByRole("radio", { name: /principal/i }));
    await user.click(screen.getByRole("button", { name: "Sign in as Principal" }));

    await waitFor(() => expect(window.location.pathname).toBe("/principal/dashboard"));
    expect(api.login).toHaveBeenCalledWith({
      email: "ada@institution.edu",
      password: "correct-horse-battery",
      role: "Principal",
    }, "institutional");
  });

  it("keeps the legacy login URL on the selected-role institutional sign-in flow", async () => {
    window.history.pushState({}, "", "/login");
    const principalUser = {
      id: "principal-id",
      name: "Pat Principal",
      email: "pat@institution.edu",
      role: "Principal",
      department: null,
      status: "active",
    };
    api.login.mockResolvedValue(principalUser);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "Institutional Portal" });
    await user.type(screen.getByLabelText("Institutional email"), "pat@institution.edu");
    await user.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await user.click(screen.getByRole("radio", { name: /principal/i }));
    await user.click(screen.getByRole("button", { name: "Sign in as Principal" }));

    await waitFor(() => expect(window.location.pathname).toBe("/principal/dashboard"));
    expect(api.login).toHaveBeenCalledWith({
      email: "pat@institution.edu",
      password: "correct-horse-battery",
      role: "Principal",
    }, "institutional");
  });

  it("returns to the public landing page after logout", async () => {
    window.history.pushState({}, "", "/admin/dashboard");
    api.getCurrentUser.mockResolvedValue(adminUser);
    const user = userEvent.setup();
    render(<App />);

    await screen.findByRole("heading", { name: "Institution overview" });
    await user.click(screen.getByRole("button", { name: /account/i }));
    await user.click(screen.getByRole("button", { name: "Sign out" }));

    expect(await screen.findByRole("heading", { name: /the right support starts/i })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/");
    expect(api.logout).toHaveBeenCalledOnce();
  });

  it("edits a student profile through the shared student management API", async () => {
    window.history.pushState({}, "", "/students");
    api.getCurrentUser.mockResolvedValue(adminUser);
    api.managementRequest.mockImplementation((method, path) => {
      if (method === "post" && path === "/attendance/management") return Promise.resolve({ created: 1 });
      if (method === "get" && path === "/students") {
        return Promise.resolve({
          items: [{
            id: "student-profile-id",
            studentId: "STU-101",
            fullName: "Sam Student",
            institutionalEmail: "sam@institution.edu",
            departmentId: "department-id",
            departmentInfo: { id: "department-id", name: "Computing", code: "CS" },
            academicYear: 2,
            semester: 3,
            section: "A",
            course: "Computer Science",
            enrollmentStatus: "enrolled",
            profileInfo: {
              personalEmail: "sam.personal@example.com",
              phoneNumber: "+1 206 555 0142",
              course: "Computer Science",
              admissionYear: 2024,
              academicBatch: "2024-2028",
            },
            status: "active",
            accountStatus: "active",
            assignedMentor: null,
          }],
          pagination: { page: 1, limit: 20, total: 1, pages: 1 },
          counts: { total: 1, active: 1, inactive: 0 },
          filterOptions: { sections: ["A"] },
        });
      }
      if (method === "get" && path === "/faculty") return Promise.resolve({ items: [] });
      if (method === "get" && path === "/departments") {
        return Promise.resolve({ items: [{ id: "department-id", name: "Computing", code: "CS" }] });
      }
      return Promise.resolve({});
    });

    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Students" })).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Edit Sam Student" }));
    const fullName = screen.getByLabelText("Full name");
    await user.clear(fullName);
    await user.type(fullName, "Sam Updated");
    await user.clear(screen.getByLabelText(/Mobile number/));
    await user.type(screen.getByLabelText(/Mobile number/), "+1 206 555 0100");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => {
      expect(api.managementRequest).toHaveBeenCalledWith(
        "patch",
        "/students/student-profile-id",
        expect.objectContaining({
          fullName: "Sam Updated",
          institutionalEmail: "sam@institution.edu",
          departmentId: "department-id",
          academicYear: 2,
          semester: 3,
          profileInfo: expect.objectContaining({
            phoneNumber: "+1 206 555 0100",
            course: "Computer Science",
          }),
          status: "active",
        }),
      );
    });
    expect(await screen.findByText("Student profile updated.")).toBeInTheDocument();
  }, 15000);

  it("uses the separate student email login flow", async () => {
    const studentUser = {
      id: "student-user-id",
      name: "Sam Student",
      email: "sam@institution.edu",
      role: "Student",
      department: "department-id",
      status: "active",
    };
    api.login.mockResolvedValue(studentUser);
    api.managementRequest.mockImplementation((_method, path) => Promise.resolve(
      path === "/student/dashboard"
        ? {
            dashboard: {
              profile: {
                fullName: "Sam Student",
                studentId: "STU-001",
                institutionalEmail: "sam@institution.edu",
                department: { name: "Computing" },
                academicYear: 2,
                semester: 3,
                section: "B",
              },
              attendanceSummary: { percentage: null, conductedSessions: 0 },
              latestAcademic: null,
              mentor: null,
              pendingRequestCount: 0,
              upcomingSessions: [],
              recentAttendance: [],
              recentNotifications: [],
              unreadNotificationCount: 0,
            },
          }
        : { notifications: [], unreadCount: 0 },
    ));
    window.history.pushState({}, "", "/student-login");
    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Student Portal" })).toBeInTheDocument();
    expect(screen.getByText("Welcome back! Login to continue.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Mentor 360 home" })).toHaveTextContent("Mentor 360");
    expect(screen.getByRole("link", { name: /back to home/i })).toHaveAttribute("href", "/");
    await user.type(screen.getByLabelText("Student email"), "sam@institution.edu");
    await user.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await user.click(screen.getByRole("button", { name: /show password/i }));
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
    await user.click(screen.getByRole("button", { name: /hide password/i }));
    await user.click(screen.getByRole("button", { name: "Login as Student" }));

    expect(await screen.findByRole("heading", { name: /welcome back, sam student/i })).toBeInTheDocument();
    expect(api.login).toHaveBeenCalledWith({
      identifier: "sam@institution.edu",
      password: "correct-horse-battery",
    }, "student");
  });

  it("provides a separate administrator login without institutional role switching", async () => {
    window.history.pushState({}, "", "/administrator-login");
    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Admin Portal" })).toBeInTheDocument();
    expect(screen.getByText("Secure administrator access.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /institutional login/i })).toHaveAttribute("href", "/admin-login");
    await user.type(screen.getByLabelText("Institutional email"), "ada@institution.edu");
    await user.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await user.click(screen.getByRole("button", { name: "Login as Admin" }));

    expect(await screen.findByRole("heading", { name: "Institution overview" })).toBeInTheDocument();
    expect(api.login).toHaveBeenCalledWith({
      email: "ada@institution.edu",
      password: "correct-horse-battery",
    }, "admin");
  });

  it("renders a compact student dashboard with clear empty academic-data states", async () => {
    const studentUser = {
      id: "student-user-id",
      name: "Sam Student",
      email: "sam@institution.edu",
      role: "Student",
      department: "department-id",
      status: "active",
    };
    window.history.pushState({}, "", "/student/dashboard");
    api.getCurrentUser.mockResolvedValue(studentUser);
    api.managementRequest.mockImplementation((_method, path) => Promise.resolve(
      path === "/student/dashboard"
        ? {
            dashboard: {
              profile: {
                fullName: "Sam Student",
                studentId: "STU-001",
                institutionalEmail: "sam@institution.edu",
                department: { name: "Computing" },
                academicYear: 2,
                semester: 3,
                section: "B",
              },
              attendanceSummary: { percentage: null, conductedSessions: 0 },
              latestAcademic: null,
              pendingRequestCount: 0,
              unreadNotificationCount: 0,
            },
          }
        : { notifications: [], unreadCount: 0 },
    ));
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Welcome back, Sam Student" })).toBeInTheDocument();
    expect(screen.getByText("STU-001")).toBeInTheDocument();
    expect(screen.getByText("sam@institution.edu")).toBeInTheDocument();
    expect(screen.getByText("Academic year")).toBeInTheDocument();
    expect(screen.getByText("Section")).toBeInTheDocument();
    expect(screen.getByText("No semester result entered")).toBeInTheDocument();
    expect(screen.getByText("No attendance records available")).toBeInTheDocument();
    expect(screen.getAllByText("Not available", { selector: "strong" }).length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveClass("nav-link--active");
    expect(screen.getByRole("link", { name: "My Attendance" })).toHaveAttribute("href", "/student/attendance");
    expect(screen.getByRole("link", { name: "My requests" })).toHaveAttribute("href", "/student/requests");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Recent notifications" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "My mentor" })).not.toBeInTheDocument();
  });

  it("renders attendance-only data and sends student filters to the self-service API", async () => {
    const student = {
      id: "student-attendance-id",
      name: "Sam Student",
      email: "sam@institution.edu",
      role: "Student",
      department: "department-id",
      status: "active",
    };
    window.history.pushState({}, "", "/student/attendance");
    api.getCurrentUser.mockResolvedValue(student);
    api.managementRequest.mockImplementation((method, path) => {
      if (path === "/student/attendance" && method === "get") {
        return Promise.resolve({
          thresholdPercentage: null,
          summary: {
            totalClasses: 2,
            attendedClasses: 1,
            absentClasses: 1,
            percentage: 50,
            thresholdPercentage: null,
            eligibilityStatus: "unconfigured",
            additionalClassesRequired: null,
          },
          subjectSummary: [{
            subjectId: "subject-attendance-id",
            subjectCode: "CS101",
            subjectName: "Programming",
            totalClasses: 2,
            attendedClasses: 1,
            absentClasses: 1,
            percentage: 50,
            eligibilityStatus: "unconfigured",
          }],
          monthlyTrend: [
            { month: "2026-09", totalClasses: 1, attendedClasses: 1, percentage: 100 },
            { month: "2026-10", totalClasses: 1, attendedClasses: 0, percentage: 0 },
          ],
          calendar: [{
            date: "2026-10-12",
            totalClasses: 1,
            attendedClasses: 0,
            absentClasses: 1,
            percentage: 0,
          }],
          subjects: [{
            id: "subject-attendance-id",
            code: "CS101",
            name: "Programming",
          }],
          records: [{
            id: "attendance-record-id",
            sessionDate: "2026-10-12",
            sessionCode: "LECTURE 1",
            status: "Absent",
            attended: false,
            subject: { code: "CS101", name: "Programming" },
            recorder: { name: "Morgan Mentor" },
            recordedAt: "2026-10-12T08:00:00.000Z",
          }],
          pagination: { page: 1, pageSize: 20, totalRecords: 1, totalPages: 1 },
        });
      }
      return Promise.resolve({});
    });

    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByRole("heading", { name: "My Attendance" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Subject-wise attendance" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Attendance records" })).toBeInTheDocument();
    expect(screen.getByText("Attendance requirement not configured")).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Morgan Mentor" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "LECTURE 1" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Academic records" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "My Attendance" })).toHaveClass("nav-link--active");

    await user.selectOptions(screen.getByLabelText("Filter by subject"), "subject-attendance-id");
    expect(await screen.findByRole("heading", { name: "Attendance records" })).toBeInTheDocument();
    expect(api.managementRequest).toHaveBeenCalledWith(
      "get",
      "/student/attendance",
      expect.objectContaining({ subjectId: "subject-attendance-id", page: 1, pageSize: 20 }),
    );
    await user.selectOptions(screen.getByLabelText("Filter by attendance status"), "absent");
    expect(api.managementRequest).toHaveBeenCalledWith(
      "get",
      "/student/attendance",
      expect.objectContaining({ subjectId: "subject-attendance-id", status: "absent" }),
    );
    await user.type(screen.getByLabelText("Filter by class session"), "Lecture 1");
    expect(api.managementRequest).toHaveBeenCalledWith(
      "get",
      "/student/attendance",
      expect.objectContaining({ sessionCode: "Lecture 1" }),
    );
    await user.click(screen.getByRole("button", { name: /reset filters/i }));
    expect(api.managementRequest.mock.calls.some(([, path, params]) =>
      path === "/student/attendance" &&
      params.page === 1 &&
      params.subjectId === undefined &&
      params.status === undefined)).toBe(true);
  });

  it("shows assigned mentor details, creates a meeting request, and submits completed-session feedback", async () => {
    const student = {
      id: "student-mentor-id",
      name: "Sam Student",
      email: "sam@institution.edu",
      role: "Student",
      department: "department-id",
      status: "active",
    };
    const completedSession = {
      id: "completed-session",
      sessionDate: "2026-10-20T10:00:00.000Z",
      type: "Academic Guidance",
      status: "Completed",
      studentVisibleSummary: "We reviewed the study plan.",
      actionPlan: "Read chapter two.",
      privateMentorNotes: "This must never be shown.",
      followUpDate: null,
      followUpCompleted: false,
      studentFeedback: null,
    };
    let currentMentorName = "Morgan Mentor";
    window.history.pushState({}, "", "/student/mentor");
    api.getCurrentUser.mockResolvedValue(student);
    api.managementRequest.mockImplementation((method, path, data) => {
      if (path === "/student/mentor") {
        return Promise.resolve({
          mentor: {
            id: "mentor-account-id",
            name: currentMentorName,
            email: "morgan@institution.edu",
            facultyId: "FAC-014",
            designation: "Senior Lecturer",
            department: { name: "Computing" },
          },
          assignment: { status: "active", assignmentDate: "2026-01-02T00:00:00.000Z" },
        });
      }
      if (path === "/student/mentoring-history") {
        return Promise.resolve({
          sessions: [completedSession],
          pagination: { page: 1, pageSize: 8, total: 1, pages: 1 },
        });
      }
      if (path === "/student-requests" && method === "get") {
        return Promise.resolve({
          requests: [{
            id: "meeting-request-1",
            category: "Meeting Request",
            subject: "Course planning",
            description: "Help with semester planning.",
            status: "Open",
            createdAt: "2026-10-29T00:00:00.000Z",
            meetingPreferences: {
              sessionType: "Academic Guidance",
              preferredAt: "2026-11-02T10:00:00.000Z",
              meetingMode: "Online",
            },
            statusHistory: [],
            responseHistory: [],
          }],
        });
      }
      if (path === "/notifications") {
        return Promise.resolve({
          notifications: [{
            id: "session-notification",
            type: "session_created",
            title: "Mentoring session scheduled",
            message: "Your mentor scheduled a mentoring session.",
            createdAt: "2026-10-30T00:00:00.000Z",
            readAt: null,
          }],
        });
      }
      if (path === "/student-requests" && method === "post") {
        return Promise.resolve({
          request: {
            id: "new-meeting-request",
            category: "Meeting Request",
            subject: data.subject,
            description: data.description,
            status: "Open",
            createdAt: new Date().toISOString(),
            meetingPreferences: data.meetingPreferences,
            statusHistory: [],
            responseHistory: [],
          },
        });
      }
      if (path === "/student/mentoring-sessions/completed-session/feedback") {
        return Promise.resolve({
          feedback: { rating: data.rating, comment: data.comment, submittedAt: new Date().toISOString() },
        });
      }
      return Promise.resolve({});
    });

    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<App />);

    expect(await screen.findByRole("heading", { name: "My Mentor" })).toBeInTheDocument();
    expect(await screen.findByText("Morgan Mentor")).toBeInTheDocument();
    expect(screen.getByText(/FAC-014/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /morgan@institution.edu/i })).toHaveAttribute("href", "mailto:morgan@institution.edu");
    expect(screen.getByText("We reviewed the study plan.")).toBeInTheDocument();
    expect(screen.queryByText("This must never be shown.")).not.toBeInTheDocument();
    expect(screen.getByText("Awaiting mentor response")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "My Mentor" })).toHaveClass("nav-link--active");

    currentMentorName = "Jordan Mentor";
    fireEvent.focus(window);
    expect(await screen.findByText("Jordan Mentor")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Request a session" }));
    await user.type(screen.getByLabelText("Short title"), "Course planning");
    await user.type(screen.getByLabelText("What would you like support with?"), "Please review my course plan.");
    const futureLocalDate = new Date(Date.now() + 2 * 86400000 - new Date().getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
    fireEvent.change(screen.getByLabelText("Preferred date and time"), { target: { value: futureLocalDate } });
    await user.selectOptions(screen.getByLabelText("Preferred meeting mode"), "Online");
    await user.click(screen.getByRole("button", { name: "Send session request" }));

    expect(await screen.findByText(/awaiting a mentor response/i)).toBeInTheDocument();
    expect(api.managementRequest).toHaveBeenCalledWith("post", "/student-requests", expect.objectContaining({
      category: "Meeting Request",
      subject: "Course planning",
      description: "Please review my course plan.",
      meetingPreferences: expect.objectContaining({
        sessionType: "Academic Guidance",
        meetingMode: "Online",
        preferredAt: expect.any(String),
      }),
    }));
    expect(confirm).toHaveBeenCalledOnce();

    await user.click(screen.getByRole("button", { name: /leave feedback/i }));
    await user.selectOptions(screen.getByLabelText("Session rating"), "4");
    await user.type(screen.getByLabelText(/comments/i), "Very helpful.");
    await user.click(screen.getByRole("button", { name: "Submit session feedback" }));
    expect(await screen.findByText(/feedback submitted · 4\/5/i)).toBeInTheDocument();
    expect(api.managementRequest).toHaveBeenCalledWith(
      "post",
      "/student/mentoring-sessions/completed-session/feedback",
      { rating: 4, comment: "Very helpful." },
    );
    confirm.mockRestore();
  }, 15000);

  it("shows read-only academic records and filters subject results by semester", async () => {
    const student = {
      id: "student-academic-id",
      name: "Sam Student",
      email: "sam@institution.edu",
      role: "Student",
      department: "department-id",
      status: "active",
    };
    window.history.pushState({}, "", "/student/academic-records");
    api.getCurrentUser.mockResolvedValue(student);
    api.managementRequest.mockImplementation((method, path) => {
      if (path === "/student/academic-records" && method === "get") {
        return Promise.resolve({
          data: {
            records: [
              {
                id: "record-semester-two",
                semester: 2,
                subject: { id: "subject-two", code: "CS202", name: "Data Structures" },
                internalMarks: 24,
                maxMarks: 30,
                backlog: null,
              },
              {
                id: "record-semester-one",
                semester: 1,
                subject: { id: "subject-one", code: "CS101", name: "Programming" },
                internalMarks: 26,
                maxMarks: 30,
                backlog: false,
              },
            ],
            semesterResults: [
              { id: "result-one", semester: 1, academicYear: 1, percentage: 82, result: "Pass" },
              { id: "result-two", semester: 2, academicYear: 1, percentage: null, result: null, sgpa: 8.45, cgpa: 8.1, remarks: "Verified by the examination office." },
            ],
            backlogCount: null,
          },
        });
      }
      return Promise.resolve({});
    });

    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Academic Performance" })).toBeInTheDocument();
    expect(screen.getByText("8.45", { selector: ".academic-summary-card strong" })).toBeInTheDocument();
    expect(screen.getByText("8.10", { selector: ".academic-summary-card strong" })).toBeInTheDocument();
    expect(screen.getByText("Backlog information has not been entered.")).toBeInTheDocument();
    expect(screen.getByText("CS202")).toBeInTheDocument();
    expect(screen.getByText("24 / 30")).toBeInTheDocument();
    expect(screen.getAllByText("Not recorded").length).toBeGreaterThan(0);
    expect(screen.getByText("Awaiting result")).toBeInTheDocument();
    expect(screen.getByText("Verified by the examination office.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Semester examination history" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Academic performance trend" })).toBeInTheDocument();
    expect(api.managementRequest).toHaveBeenCalledWith("get", "/student/academic-records");
    expect(screen.getByRole("link", { name: "Academic records" })).toHaveClass("nav-link--active");

    await user.selectOptions(screen.getByLabelText("Select semester"), "1");
    expect(screen.getByText("CS101")).toBeInTheDocument();
    expect(screen.queryByText("CS202")).not.toBeInTheDocument();
    expect(screen.getByText("26 / 30")).toBeInTheDocument();
    expect(screen.getByText("82.0%")).toBeInTheDocument();
    expect(screen.getByText("Pass")).toBeInTheDocument();
  });

  it("records attendance for selected students from the academic management workspace", async () => {
    const department = { id: "department-id", name: "Computing", code: "COMP" };
    const student = {
      id: "student-profile-id",
      studentId: "REG-100",
      name: "Alex Student",
      academicYear: 2,
      semester: 3,
      section: "B",
    };
    window.history.pushState({}, "", "/academic-management");
    api.getCurrentUser.mockResolvedValue(adminUser);
    api.managementRequest.mockImplementation((method, path) => {
      if (path === "/departments") return Promise.resolve({ items: [department] });
      if (method === "post" && path === "/attendance/management") return Promise.resolve({ created: 1 });
      if (path === "/subjects") {
        return Promise.resolve({ data: [{ id: "subject-id", code: "CS201", name: "Data Structures" }] });
      }
      if (path === "/attendance/management/students") {
        return Promise.resolve({
          data: [student],
          options: { academicYears: [2], sections: ["B"] },
          pagination: { page: 1, totalPages: 1, total: 1 },
        });
      }
      if (path === "/attendance/management") {
        return Promise.resolve({
          data: [],
          summary: { totalClasses: 0, attendedClasses: 0, percentage: null, eligibilityStatus: "no_records" },
          subjectSummary: [{
            subjectId: "subject-id",
            subject: { id: "subject-id", code: "CS201", name: "Data Structures" },
            totalClasses: 2,
            attendedClasses: 1,
            absentClasses: 1,
            percentage: 50,
            eligibilityStatus: "unconfigured",
          }],
          pagination: { page: 1, totalPages: 0, total: 0 },
        });
      }
      if (method === "get" && path === "/students/student-profile-id/academics") {
        return Promise.resolve({ data: { records: [], semesterResults: [], backlogCount: null } });
      }
      if (method === "put" && path === "/students/student-profile-id/academics") {
        return Promise.resolve({
          data: {
            records: [],
            semesterResults: [{ id: "result-id", semester: 3, academicYear: 2, sgpa: 8.2, cgpa: 8, remarks: "Verified" }],
            backlogCount: null,
          },
        });
      }
      return Promise.resolve({});
    });

    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Attendance & academic records" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Subject-wise attendance" })).toBeInTheDocument();
    await screen.findByRole("option", { name: "COMP · Computing" });
    await user.selectOptions(screen.getByLabelText("Department"), "department-id");
    expect(await screen.findByRole("cell", { name: /Data Structures/ })).toHaveTextContent("CS201");
    await user.selectOptions(screen.getByLabelText("Year of study"), "2");
    await user.selectOptions(screen.getByLabelText("Section"), "B");
    await user.selectOptions(screen.getByLabelText("Subject"), "subject-id");
    await user.type(screen.getByLabelText("Class session"), "Lecture 1");
    await user.click(await screen.findByRole("checkbox", { name: "Include Alex Student in this attendance session" }));
    await user.selectOptions(screen.getByLabelText("Alex Student attendance status"), "absent");
    await user.click(screen.getByRole("button", { name: "Save attendance" }));

    await waitFor(() => {
      expect(api.managementRequest).toHaveBeenCalledWith("post", "/attendance/management", {
        departmentId: "department-id",
        academicYear: 2,
        section: "B",
        subjectId: "subject-id",
        sessionDate: expect.any(String),
        sessionCode: "Lecture 1",
        records: [{ studentId: "student-profile-id", attended: false }],
      });
    });
    expect(await screen.findByText("Attendance saved for 1 student.")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Academic records" }));
    await user.selectOptions(screen.getByLabelText("Student"), "student-profile-id");
    await screen.findByText("No subject records have been entered.");
    await user.click(screen.getByRole("button", { name: "Add result" }));
    await user.type(screen.getByLabelText("Academic year"), "2");
    await user.type(screen.getByLabelText("Semester"), "3");
    await user.type(screen.getByLabelText("SGPA"), "8.2");
    await user.type(screen.getByLabelText("CGPA"), "8");
    await user.type(screen.getByLabelText("Academic remarks"), "Verified");
    await user.click(screen.getByRole("button", { name: "Save academic records" }));

    await waitFor(() => {
      expect(api.managementRequest).toHaveBeenCalledWith("put", "/students/student-profile-id/academics", {
        records: [],
        semesterResults: [{
          semester: 3,
          academicYear: 2,
          percentage: null,
          result: null,
          sgpa: 8.2,
          cgpa: 8,
          remarks: "Verified",
        }],
        backlogCount: null,
      });
    });
    expect(await screen.findByText("Academic records saved and synchronized with the student portal.")).toBeInTheDocument();
  }, 15000);

  it("loads the authenticated student's profile and saves only permitted account changes", async () => {
    const studentUser = {
      id: "student-user-id",
      name: "Sam Student",
      email: "sam@institution.edu",
      role: "Student",
      department: "department-id",
      status: "active",
    };
    const profile = {
      fullName: "Sam Student",
      institutionalEmail: "sam@institution.edu",
      studentId: "STU-001",
      phoneNumber: null,
      personalEmail: null,
      address: null,
      department: { name: "Computing" },
      academicYear: 2,
      semester: 3,
      section: "B",
      course: "Computer Science",
      accountCreatedAt: "2025-08-15T00:00:00.000Z",
    };
    window.history.pushState({}, "", "/student/profile");
    api.getCurrentUser.mockResolvedValue(studentUser);
    api.managementRequest.mockImplementation((method, path, data) => {
      if (path === "/student/profile" && method === "get") {
        return Promise.resolve({ profile });
      }
      if (path === "/student/profile" && method === "patch") {
        return Promise.resolve({
          message: "Profile updated successfully.",
          profile: { ...profile, ...data },
          user: {
            ...studentUser,
            name: data.fullName,
          },
        });
      }
      if (path === "/student/change-password" && method === "post") {
        return Promise.resolve({ message: "Password changed successfully." });
      }
      return Promise.resolve({});
    });
    const user = userEvent.setup();
    const { container } = render(<App />);

    expect(await screen.findByRole("heading", { name: "Sam Student" })).toBeInTheDocument();
    expect(screen.getAllByText("STU-001")).toHaveLength(2);
    expect(screen.getAllByText("Computing")).toHaveLength(2);
    expect(screen.getAllByText("Computer Science")).toHaveLength(2);
    expect(screen.getByText("Institution-Controlled")).toBeInTheDocument();
    expect(screen.getByText("Official academic details are managed by your institution.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Personal Information" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Academic Information" })).toBeInTheDocument();
    expect(container.querySelector(".account-profile-created strong")).not.toHaveTextContent("Not available");
    expect(screen.getByRole("link", { name: "My Profile" })).toHaveClass("nav-link--active");
    expect(screen.getByText("My Profile", { selector: ".topbar strong" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Edit Profile", exact: true }));
    await user.clear(screen.getByLabelText(/Full name/));
    await user.type(screen.getByLabelText(/Full name/), "Unsaved Name");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("heading", { name: "Sam Student" })).toBeInTheDocument();
    expect(api.managementRequest).not.toHaveBeenCalledWith(
      "patch",
      "/student/profile",
      expect.anything(),
    );

    await user.click(screen.getByRole("button", { name: "Edit Profile", exact: true }));
    await user.clear(screen.getByLabelText(/Full name/));
    await user.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(await screen.findByText("Full name is required.")).toBeInTheDocument();
    expect(api.managementRequest).not.toHaveBeenCalledWith(
      "patch",
      "/student/profile",
      expect.anything(),
    );
    await user.type(screen.getByLabelText(/Full name/), "Sam Updated");
    await user.type(screen.getByLabelText("Mobile number"), "+1 206 555 0142");
    await user.type(screen.getByLabelText("Personal email"), "invalid-email");
    await user.type(screen.getByLabelText("Address"), "123 Campus Way");
    await user.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(await screen.findByText("Enter a valid personal email address.")).toBeInTheDocument();
    expect(api.managementRequest).not.toHaveBeenCalledWith(
      "patch",
      "/student/profile",
      expect.anything(),
    );
    await user.clear(screen.getByLabelText(/Personal email/));
    await user.type(screen.getByLabelText(/Personal email/), "sam.personal@example.com");
    await user.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(await screen.findByText("Profile updated successfully.")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Sam Updated" })).toBeInTheDocument();
    expect(api.managementRequest).toHaveBeenCalledWith(
      "patch",
      "/student/profile",
      {
        fullName: "Sam Updated",
        phoneNumber: "+1 206 555 0142",
        personalEmail: "sam.personal@example.com",
        address: "123 Campus Way",
      },
    );

    await user.click(screen.getByRole("button", { name: "Change Password" }));
    await user.type(screen.getByLabelText("Current password"), "current-password");
    await user.type(screen.getByLabelText("New password"), "new-secure-password");
    await user.type(screen.getByLabelText("Confirm new password"), "different-password");
    await user.click(screen.getByRole("button", { name: "Update password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("do not match");
    expect(api.managementRequest).not.toHaveBeenCalledWith(
      "post",
      "/student/change-password",
      expect.anything(),
    );

    await user.clear(screen.getByLabelText("Confirm new password"));
    await user.type(screen.getByLabelText("Confirm new password"), "new-secure-password");
    await user.click(screen.getByRole("button", { name: "Update password" }));
    expect(await screen.findByText("Password changed successfully.")).toBeInTheDocument();
    expect(api.managementRequest).toHaveBeenCalledWith("post", "/student/change-password", {
      currentPassword: "current-password",
      newPassword: "new-secure-password",
    });
  }, 20000);

  it("shows database-backed dashboard counts and meaningful activity empty state", async () => {
    window.history.pushState({}, "", "/admin");
    api.getCurrentUser.mockResolvedValue(adminUser);
    api.managementRequest.mockResolvedValue({
      counts: {
        students: 12,
        faculty: 3,
        departments: 2,
        activeAccounts: 15,
        activeMentorAssignments: 7,
      },
      recentActivity: [],
    });
    render(<App />);

    expect(await screen.findByText("12")).toBeInTheDocument();
    expect(screen.getByText("15")).toBeInTheDocument();
    expect(screen.getByText("No administrative activity yet")).toBeInTheDocument();
  });

  it("shows scoped rule-based support assessments on the mentor dashboard", async () => {
    window.history.pushState({}, "", "/mentor");
    api.getCurrentUser.mockResolvedValue(mentorUser);
    api.managementRequest.mockImplementation((_method, path) => Promise.resolve(
      path === "/support/risk-assessments"
        ? {
            data: [{
              student: { id: "student-1", fullName: "Sam Student", studentId: "S-101" },
              assessment: {
                score: 40,
                maximumScore: 95,
                category: "Moderate Support Need",
                status: "available",
                contributingFactors: [{
                  component: "attendance",
                  points: 25,
                  suggestions: ["Review attendance records with the student."],
                }],
              },
            }],
          }
        : { counts: {}, upcomingSessions: [], pendingRequests: [], overdueFollowups: [], recentActivity: [], notifications: [] },
    ));

    render(<App />);

    expect(await screen.findByText("Student support needs")).toBeInTheDocument();
    expect(screen.getByText("Sam Student")).toBeInTheDocument();
    expect(screen.getByText("40/95")).toBeInTheDocument();
    expect(screen.getByText("Review attendance records with the student.")).toBeInTheDocument();
  });

  it("submits student feedback only after explicit confirmation", async () => {
    const studentUser = {
      id: "student-user-id",
      name: "Sam Student",
      email: "sam@institution.edu",
      role: "Student",
      department: "department-id",
      status: "active",
    };
    window.history.pushState({}, "", "/feedback");
    api.getCurrentUser.mockResolvedValue(studentUser);
    api.managementRequest.mockImplementation((method, path) => {
      if (path === "/feedback/policy") {
        return Promise.resolve({ anonymousFeedbackEnabled: true, minimumResponses: 5 });
      }
      if (path === "/feedback" && method === "post") return Promise.resolve({ feedback: { confirmed: true } });
      return Promise.resolve({});
    });
    const user = userEvent.setup();

    render(<App />);

    expect(await screen.findByText(/Anonymous submission is enabled/i)).toBeInTheDocument();
    expect(api.managementRequest).toHaveBeenCalledWith("get", "/feedback/policy");
    const submitButton = screen.getByRole("button", { name: "Submit feedback" });
    expect(submitButton).toBeDisabled();
    await user.type(screen.getByLabelText("Academic year"), "2026-2027");
    await user.type(screen.getByLabelText("Semester"), "Semester 1");
    await user.click(screen.getByRole("checkbox", { name: /I confirm that this feedback/i }));
    expect(submitButton).toBeEnabled();
    await user.click(submitButton);

    expect(await screen.findByText(/Feedback submitted\. Thank you/i)).toBeInTheDocument();
    expect(api.managementRequest).toHaveBeenCalledWith("post", "/feedback", expect.objectContaining({
      category: "Academic Support",
      academicYear: "2026-2027",
      semester: "Semester 1",
      confirmed: true,
      ratings: {
        communication: 5,
        mentorAvailability: 5,
        academicGuidance: 5,
        concernResolution: 5,
      },
    }));
  });

  it("loads the student's private feedback history through the own-feedback endpoint", async () => {
    const studentUser = {
      id: "student-user-id",
      name: "Sam Student",
      email: "sam@institution.edu",
      role: "Student",
      department: "department-id",
      status: "active",
    };
    window.history.pushState({}, "", "/student/feedback");
    api.getCurrentUser.mockResolvedValue(studentUser);
    api.managementRequest.mockImplementation((_method, path) => Promise.resolve(
      path === "/feedback/policy"
        ? { anonymousFeedbackEnabled: true, minimumResponses: 5 }
        : path === "/feedback/mine"
          ? {
              data: [{
                id: "feedback-1",
                category: "Academic Support",
                academicYear: "2026-2027",
                semester: "Fall",
                submittedAt: "2026-10-30T00:00:00.000Z",
                status: "Submitted",
                confidentialComment: "This must never be shown in student history.",
              }],
            }
          : {},
    ));

    render(<App />);

    expect(await screen.findByText("Feedback history")).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Academic Support" })).toBeInTheDocument();
    expect(api.managementRequest).toHaveBeenCalledWith("get", "/feedback/mine");
    expect(screen.queryByText(/must never be shown/i)).not.toBeInTheDocument();
  });

  it("shows score explanations and missing-data behavior in the student profile", async () => {
    const studentUser = {
      id: "student-user-id",
      name: "Sam Student",
      email: "sam@institution.edu",
      role: "Student",
      department: "department-id",
      status: "active",
    };
    window.history.pushState({}, "", "/student");
    api.getCurrentUser.mockResolvedValue(studentUser);
    api.managementRequest.mockImplementation((_method, path) => Promise.resolve(
      path === "/students/student-user-id/360"
        ? {
            data: {
              student: {
                id: "profile-id",
                userId: "student-user-id",
                fullName: "Sam Student",
                studentId: "S-101",
                departmentId: "department-id",
              },
              availableTabs: ["overview", "risk"],
              permissions: { canEditAcademic: false, canRecordAttendance: false },
              attendanceSummary: { percentage: null, attendedSessions: 0, conductedSessions: 0, missingData: true },
              academicSummary: { records: [], semesterResults: [], backlogCount: null },
              riskAssessment: {
                score: null,
                category: "Insufficient Data",
                status: "insufficient",
                missingComponents: ["attendance", "internalAssessment", "assignment", "backlog"],
                contributingFactors: [{
                  component: "attendance",
                  label: "Attendance",
                  value: null,
                  unit: "%",
                  points: null,
                  explanation: "Required source data is not available; this factor has not been scored.",
                  suggestions: ["Review attendance records with the student."],
                }],
                ruleVersion: "phase8-v1",
                calculatedAt: "2026-01-01T00:00:00.000Z",
              },
            },
          }
        : { data: [] },
    ));
    const user = userEvent.setup();

    render(<App />);

    await user.click(await screen.findByRole("tab", { name: "Risk Explanation" }));
    expect(await screen.findByText("Insufficient Data")).toBeInTheDocument();
    expect(screen.getByText(/Missing information is not treated as zero risk/i)).toBeInTheDocument();
    expect(screen.getByText(/must not be used to punish students/i)).toBeInTheDocument();
  });

  it("opens the department form only after the user requests it", async () => {
    window.history.pushState({}, "", "/admin/departments");
    api.getCurrentUser.mockResolvedValue(adminUser);
    api.managementRequest.mockResolvedValue({
      items: [],
      pagination: { page: 1, limit: 20, total: 0, pages: 0 },
    });
    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Departments" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /new department/i }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("opens the account form only after the user requests it", async () => {
    window.history.pushState({}, "", "/admin/users");
    api.getCurrentUser.mockResolvedValue(adminUser);
    api.managementRequest.mockResolvedValue({
      items: [],
      pagination: { page: 1, limit: 20, total: 0, pages: 0 },
    });
    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Accounts" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /new account/i }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("renders the student management workspace with a meaningful empty state", async () => {
    window.history.pushState({}, "", "/students");
    api.getCurrentUser.mockResolvedValue(adminUser);
    api.managementRequest.mockImplementation((_method, path) => Promise.resolve(
      path === "/departments"
        ? { items: [] }
        : { items: [], pagination: { page: 1, limit: 20, total: 0, pages: 0 } },
    ));
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Students" })).toBeInTheDocument();
    expect(await screen.findByText("No students found")).toBeInTheDocument();
  });

  it("shows database-backed student details and applies account-status filters", async () => {
    window.history.pushState({}, "", "/students");
    api.getCurrentUser.mockResolvedValue(adminUser);
    api.managementRequest.mockImplementation((method, path) => {
      if (path === "/departments") return Promise.resolve({ items: [{ id: "dept-1", name: "Computing" }] });
      if (path === "/faculty") return Promise.resolve({
        items: [{ id: "faculty-1", facultyId: "F-12", fullName: "Morgan Mentor" }],
      });
      if (path === "/students" && method === "get") return Promise.resolve({
        items: [{
          id: "student-1",
          studentId: "S-101",
          fullName: "Sam Student",
          institutionalEmail: "sam@institution.edu",
          departmentInfo: { id: "dept-1", name: "Computing" },
          academicYear: 2,
          semester: 3,
          section: "A",
          course: "Computer Science",
          accountStatus: "active",
          status: "active",
          assignedMentor: { id: "faculty-1", facultyId: "F-12", name: "Morgan Mentor" },
        }],
        pagination: { page: 1, limit: 20, total: 1, pages: 1 },
        counts: { total: 1, active: 1, inactive: 0 },
        filterOptions: { sections: ["A"] },
      });
      return Promise.resolve({});
    });
    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByText("S-101 · sam@institution.edu")).toBeInTheDocument();
    expect(screen.getByText("Computer Science")).toBeInTheDocument();
    expect(screen.getByText("Morgan Mentor")).toBeInTheDocument();
    expect(screen.getByText("Active accounts")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Filter students by account status"), "inactive");
    await waitFor(() => expect(api.managementRequest).toHaveBeenCalledWith(
      "get",
      "/students",
      expect.objectContaining({ status: "inactive" }),
    ));
  });

  it("renders the faculty management workspace with a meaningful empty state", async () => {
    window.history.pushState({}, "", "/faculty");
    api.getCurrentUser.mockResolvedValue(adminUser);
    api.managementRequest.mockImplementation((_method, path) => Promise.resolve(
      path === "/departments"
        ? { items: [] }
        : { items: [], pagination: { page: 1, limit: 20, total: 0, pages: 0 } },
    ));
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Faculty & mentors" })).toBeInTheDocument();
    expect(await screen.findByText("No faculty found")).toBeInTheDocument();
  });

  it("creates a student profile through the provisioned-account endpoint", async () => {
    window.history.pushState({}, "", "/students");
    api.getCurrentUser.mockResolvedValue(adminUser);
    api.managementRequest.mockImplementation((method, path) => {
      if (path === "/departments") return Promise.resolve({ items: [{ id: "dept-1", name: "Computing", code: "CS" }] });
      if (path === "/students" && method === "get") {
        return Promise.resolve({ data: [], pagination: { page: 1, limit: 20, total: 0, pages: 0 } });
      }
      if (path === "/students" && method === "post") {
        return Promise.resolve({
          data: { id: "student-1" },
          provisionedAccount: {
            user: { email: "student@institution.edu" },
            passwordSetupToken: "one-time-token",
          },
        });
      }
      return Promise.resolve({});
    });
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole("button", { name: /add student/i }));
    await user.type(screen.getByLabelText("Registration number"), "S-101");
    await user.type(screen.getByLabelText("Full name"), "Sam Student");
    await user.type(screen.getByLabelText("Institutional email"), "student@institution.edu");
    await user.selectOptions(screen.getByLabelText("Department"), "dept-1");
    await user.type(screen.getByLabelText("Course / degree"), "Computer Science");
    await user.clear(screen.getByLabelText("Admission year"));
    await user.type(screen.getByLabelText("Admission year"), "2024");
    await user.clear(screen.getByLabelText("Year of study"));
    await user.type(screen.getByLabelText("Year of study"), "2");
    await user.clear(screen.getByLabelText("Current semester"));
    await user.type(screen.getByLabelText("Current semester"), "3");
    await user.type(screen.getByLabelText("Section"), "A");
    await user.type(screen.getByLabelText("Academic batch"), "2024-2028");
    await user.type(screen.getByLabelText(/date of birth/i), "2005-04-03");
    await user.type(screen.getByLabelText(/mobile number/i), "+1 206 555 0142");
    await user.click(screen.getByRole("button", { name: /create student/i }));

    expect(await screen.findByText("one-time-token")).toBeInTheDocument();
    expect(api.managementRequest).toHaveBeenCalledWith("post", "/students", expect.objectContaining({
      studentId: "S-101",
      fullName: "Sam Student",
      institutionalEmail: "student@institution.edu",
      departmentId: "dept-1",
      academicYear: 2,
      semester: 3,
      section: "A",
      status: "active",
      profileInfo: expect.objectContaining({
        dateOfBirth: "2005-04-03",
        phoneNumber: "+1 206 555 0142",
        course: "Computer Science",
        admissionYear: 2024,
        academicBatch: "2024-2028",
      }),
    }));
  }, 15000);

  it("redirects a signed-in user with the wrong role to the forbidden page", async () => {
    window.history.pushState({}, "", "/admin");
    api.getCurrentUser.mockResolvedValue({
      ...adminUser,
      role: "Student",
      department: "department-id",
    });
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Access denied" })).toBeInTheDocument();
    expect(screen.getByText(/does not have permission/i)).toBeInTheDocument();
  });

  it("keeps workspace navigation limited to implemented modules", () => {
    expect(navigationItems.map(({ path }) => path)).not.toEqual(
      expect.arrayContaining(["/mentors", "/mentees", "/check-ins", "/support-plans"]),
    );
  });

  it("redirects removed Phase 1 placeholder routes to the user's workspace", async () => {
    window.history.pushState({}, "", "/mentees");
    api.getCurrentUser.mockResolvedValue(adminUser);
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Institution overview" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/admin/dashboard");
    expect(screen.queryByText(/has not been implemented yet/i)).not.toBeInTheDocument();
  });

  it("shows a not-found page for an unknown route", async () => {
    window.history.pushState({}, "", "/not-a-real-page");
    render(<App />);

    expect(await screen.findByRole("heading", { name: "This page is not available" })).toBeInTheDocument();
  });

  it("shows a student's authorized 360 tabs and handles zero attendance sessions", async () => {
    window.history.pushState({}, "", "/student");
    api.getCurrentUser.mockResolvedValue({
      id: "student-user-id",
      name: "Sam Student",
      email: "sam@institution.edu",
      role: "Student",
      department: "department-id",
      status: "active",
    });
    api.managementRequest.mockImplementation((method, path) => {
      if (path === "/students/student-user-id/360") {
        return Promise.resolve({
          data: {
            student: {
              id: "student-user-id",
              studentId: "S-101",
              fullName: "Sam Student",
              institutionalEmail: "sam@institution.edu",
              department: { id: "department-id", name: "Computing" },
              academicYear: 2,
              semester: 3,
              section: "A",
              enrollmentStatus: "enrolled",
              status: "active",
            },
            permissions: { canEditAcademic: false, canRecordAttendance: false },
            availableTabs: ["overview", "attendance", "academics"],
            attendanceSummary: {
              conductedSessions: 0,
              attendedSessions: 0,
              percentage: null,
              missingData: true,
            },
            academicSummary: { records: [], semesterResults: [], backlogCount: null },
            mentoringHistory: [],
            requests: [],
            feedback: [],
            riskExplanation: { factors: [], insufficientData: true },
          },
        });
      }
      if (path === "/subjects") return Promise.resolve({ data: [] });
      if (path === "/students/student-user-id/attendance") {
        return Promise.resolve({
          data: [],
          summary: { conductedSessions: 0, attendedSessions: 0, percentage: null, lowAttendance: false },
        });
      }
      return Promise.resolve({});
    });
    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Sam Student" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Overview" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Attendance" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Requests" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record attendance" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Attendance" }));
    expect(await screen.findByText("Not available")).toBeInTheDocument();
    expect(screen.getByText("No attendance records")).toBeInTheDocument();
  });

  it("allows a student to submit a support request and view their request history", async () => {
    window.history.pushState({}, "", "/student/requests");
    api.getCurrentUser.mockResolvedValue({
      id: "student-user-id",
      name: "Sam Student",
      email: "sam@institution.edu",
      role: "Student",
      department: "department-id",
      status: "active",
    });
    api.managementRequest.mockImplementation((method, path, body) => {
      if (path === "/student-requests" && method === "get") {
        return Promise.resolve({
          requests: [],
          pagination: { page: 1, pageSize: 10, total: 0, pages: 0 },
        });
      }
      if (path === "/student-requests" && method === "post") {
        return Promise.resolve({
          request: { id: "request-1", requestId: "REQ-TEST", ...body },
        });
      }
      return Promise.resolve({});
    });
    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByRole("heading", { name: "My Support Requests" })).toBeInTheDocument();
    expect(screen.queryByText("Need a hand?")).not.toBeInTheDocument();
    expect(screen.queryByText("Help center")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Feedback" })).toHaveAttribute("href", "/student/feedback");
    expect(screen.getByRole("link", { name: "Notifications" })).toHaveAttribute("href", "/student/notifications");
    await user.selectOptions(screen.getByLabelText("Category"), "Academic Difficulty");
    await user.type(screen.getByLabelText(/Subject/), "Help with calculus");
    await user.type(screen.getByLabelText(/Detailed description/), "I need support before the next exam.");
    await user.click(screen.getByRole("button", { name: "Submit request" }));

    expect((await screen.findAllByText(/Request REQ-TEST was submitted successfully/)).length).toBeGreaterThan(0);
    expect(api.managementRequest).toHaveBeenCalledWith("post", "/student-requests", {
      category: "Academic Difficulty",
      subject: "Help with calculus",
      description: "I need support before the next exam.",
      priority: "Medium",
    });
  });

  it("never renders private mentor notes on student session views", async () => {
    window.history.pushState({}, "", "/mentoring-sessions");
    api.getCurrentUser.mockResolvedValue({
      id: "student-user-id",
      name: "Sam Student",
      email: "sam@institution.edu",
      role: "Student",
      department: "department-id",
      status: "active",
    });
    api.managementRequest.mockResolvedValue({
      sessions: [{
        id: "session-1",
        sessionType: "General Mentoring",
        sessionDate: "2026-10-30T10:00:00.000Z",
        studentVisibleSummary: "We discussed study strategies.",
        privateMentorNotes: "Sensitive staff-only note",
      }],
    });
    render(<App />);

    expect(await screen.findByText("We discussed study strategies.")).toBeInTheDocument();
    expect(screen.queryByText("Sensitive staff-only note")).not.toBeInTheDocument();
  });

  it("lets a mentor create a session only after selecting an assigned student", async () => {
    window.history.pushState({}, "", "/mentoring-sessions");
    api.getCurrentUser.mockResolvedValue({
      id: "mentor-user-id",
      name: "Morgan Mentor",
      email: "mentor@institution.edu",
      role: "Faculty/Mentor",
      department: "department-id",
      status: "active",
    });
    api.managementRequest.mockImplementation((method, path) => {
      if (path === "/mentoring-sessions/students") {
        return Promise.resolve({ students: [{ id: "student-user-id", name: "Sam Student" }] });
      }
      if (path === "/mentoring-sessions") {
        if (method === "post") return Promise.resolve({ session: { id: "session-1" } });
        return Promise.resolve({ sessions: [] });
      }
      return Promise.resolve({});
    });
    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Mentoring sessions" })).toBeInTheDocument();
    await screen.findByRole("option", { name: "Sam Student" });
    await user.selectOptions(await screen.findByLabelText("Assigned student"), "student-user-id");
    await user.type(screen.getByLabelText("Session date and time"), "2026-10-30T10:00");
    await user.selectOptions(screen.getByLabelText("Session type"), "Academic Guidance");
    await user.type(screen.getByLabelText("Discussion summary"), "Reviewed the study plan.");
    await user.type(screen.getByLabelText("Student-visible summary"), "We planned weekly study blocks.");
    await user.type(screen.getByLabelText("Private mentor notes"), "Follow up with faculty if needed.");
    await user.click(screen.getByRole("button", { name: "Record session" }));

    expect(await screen.findByText("Mentoring session recorded.")).toBeInTheDocument();
    expect(api.managementRequest).toHaveBeenCalledWith("post", "/mentoring-sessions", expect.objectContaining({
      studentId: "student-user-id",
      type: "Academic Guidance",
      discussionSummary: "Reviewed the study plan.",
      studentVisibleSummary: "We planned weekly study blocks.",
      privateMentorNotes: "Follow up with faculty if needed.",
    }));
  });

  it("shows the read-only principal aggregate dashboard and supports department filtering", async () => {
    window.history.pushState({}, "", "/principal");
    api.getCurrentUser.mockResolvedValue({
      id: "principal-id",
      name: "Pat Principal",
      email: "principal@institution.edu",
      role: "Principal",
      department: null,
      status: "active",
    });
    api.managementRequest.mockResolvedValue({
      role: "Principal",
      filters: { from: "2026-10-01", to: "2026-10-30" },
      overall: {
        totals: { students: 120, faculty: 18, departments: 2, activeMentorAssignments: 110 },
        support: { requiringAcademicSupport: 12, insufficientRiskData: 3 },
        requests: { open: 4, unresolved: 6 },
        mentoring: { total: 29, completed: 21, completionRate: 72.41 },
        attendance: { conductedSessions: 100, attendedSessions: 86, percentage: 86 },
        feedback: { minimumResponses: 5, responseCount: 9, averageRating: 4.2 },
      },
      departmentSummaries: [{
        departmentId: "department-one",
        departmentName: "Computing",
        totals: { students: 70, faculty: 10, activeMentorAssignments: 65 },
        support: { requiringAcademicSupport: 7, insufficientRiskData: 1 },
        requests: { open: 2, unresolved: 3 },
        mentoring: { total: 15, completed: 11, completionRate: 73.33, trends: [] },
        attendance: { conductedSessions: 60, attendedSessions: 52, percentage: 86.67, trends: [] },
        feedback: {
          responseCount: 5,
          minimumResponses: 5,
          insufficientResponses: false,
          averageRating: 4.2,
          trends: [{ academicYear: "2026-2027", semester: "Fall", responseCount: 5, averageRating: 4.2 }],
        },
      }],
    });
    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Principal dashboard" })).toBeInTheDocument();
    expect(await screen.findByText("120")).toBeInTheDocument();
    expect(screen.getByText(/individual student records and confidential notes are not shown/i)).toBeInTheDocument();
    expect(screen.getByText(/feedback analytics are withheld until at least 5 responses/i)).toBeInTheDocument();
    expect(api.managementRequest).toHaveBeenCalledTimes(1);
    expect(api.managementRequest).toHaveBeenCalledWith("get", "/dashboard/principal", expect.objectContaining({
      from: expect.any(String),
      to: expect.any(String),
    }));

    await user.selectOptions(screen.getByLabelText("Department filter"), "department-one");
    expect(api.managementRequest).toHaveBeenLastCalledWith("get", "/dashboard/principal", expect.objectContaining({
      departmentId: "department-one",
    }));
  });
});
