import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { managementRequest } from "../api.js";
import MentorDashboardPage from "./MentorDashboardPage.jsx";

vi.mock("../api.js", () => ({ managementRequest: vi.fn() }));

const assignedStudent = {
  id: "student-profile-1",
  fullName: "Sam Student",
  studentId: "S-101",
  institutionalEmail: "sam@college.edu",
  departmentInfo: { id: "department-1", name: "Computing" },
  academicYear: 2,
  semester: 3,
  section: "A",
  course: "Computer Science",
  attendancePercentage: 72.5,
  academicPerformance: { percentage: 80, sgpa: 8.2 },
  accountStatus: "active",
  assignedMentor: { name: "Morgan Mentor", facultyId: "F-101" },
  profileInfo: { phoneNumber: "1234567890", personalEmail: "sam.personal@example.com", address: "Main Street" },
};

function setupApi() {
  managementRequest.mockImplementation((method, path) => {
    if (method === "get" && path === "/mentor/dashboard") {
      return Promise.resolve({
        counts: {
          totalAssignedStudents: 1,
          activeStudents: 1,
          supportNeedStudents: 0,
          lowAttendanceStudents: 1,
          minimumAttendancePercentage: 75,
          pendingSupportRequests: 2,
          upcomingSessions: 3,
          completedSessions: 4,
        },
      });
    }
    if (method === "get" && path === "/students") {
      return Promise.resolve({
        items: [assignedStudent],
        pagination: { page: 1, pages: 1, total: 1 },
        filterOptions: { sections: ["A"], semesters: [3] },
      });
    }
    if (method === "post" && path === "/students") {
      return Promise.resolve({
        data: { id: "student-profile-2" },
        provisionedAccount: {
          user: { email: "new@college.edu" },
          passwordSetupToken: "one-time-setup-token",
        },
      });
    }
    return Promise.resolve({});
  });
}

function renderPage() {
  return render(<MemoryRouter><MentorDashboardPage /></MemoryRouter>);
}

describe("mentor dashboard", () => {
  afterEach(cleanup);

  beforeEach(() => {
    vi.clearAllMocks();
    setupApi();
  });

  it("shows assigned-only student data and database-derived metrics", async () => {
    renderPage();

    expect(await screen.findByRole("heading", { name: "Mentor dashboard" })).toBeInTheDocument();
    expect(await screen.findByText("Sam Student")).toBeInTheDocument();
    expect(screen.getByText("72.5%")).toBeInTheDocument();
    expect(screen.getByText("80%")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View Sam Student profile" })).toHaveAttribute(
      "href",
      "/students/student-profile-1",
    );
    expect(managementRequest).toHaveBeenCalledWith("get", "/mentor/dashboard");
    expect(managementRequest).toHaveBeenCalledWith("get", "/students", expect.objectContaining({ limit: 20 }));
  });

  it("creates a student through the linked account flow without accepting client scope IDs", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Sam Student");
    await user.click(screen.getByRole("button", { name: /add student/i }));
    await user.type(screen.getByLabelText("Full name"), "New Student");
    await user.type(screen.getByLabelText("Registration number"), "S-202");
    await user.type(screen.getByLabelText("Institutional email"), "new@college.edu");
    await user.clear(screen.getByLabelText("Year of study"));
    await user.type(screen.getByLabelText("Year of study"), "2");
    await user.clear(screen.getByLabelText("Current semester"));
    await user.type(screen.getByLabelText("Current semester"), "3");
    await user.type(screen.getByRole("textbox", { name: "Section" }), "B");
    await user.click(screen.getByRole("button", { name: "Create and assign" }));

    await waitFor(() => expect(managementRequest).toHaveBeenCalledWith("post", "/students", {
      studentId: "S-202",
      fullName: "New Student",
      institutionalEmail: "new@college.edu",
      academicYear: 2,
      semester: 3,
      section: "B",
    }));
    expect(await screen.findByRole("link", { name: "Open one-time password setup" })).toHaveAttribute(
      "href",
      "/set-password#token=one-time-setup-token",
    );
    expect(managementRequest).toHaveBeenCalledWith("get", "/students", expect.objectContaining({ page: 1 }));
  }, 15000);

  it("limits edits to the selected assigned student's permitted profile fields", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Sam Student");
    await user.click(screen.getByRole("button", { name: "Edit Sam Student" }));
    await user.clear(screen.getByLabelText("Full name"));
    await user.type(screen.getByLabelText("Full name"), "Samuel Student");
    await user.clear(screen.getByLabelText("Year of study"));
    await user.type(screen.getByLabelText("Year of study"), "3");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(managementRequest).toHaveBeenCalledWith(
      "patch",
      "/students/student-profile-1",
      expect.objectContaining({
        fullName: "Samuel Student",
        academicYear: 3,
        semester: 3,
        section: "A",
      }),
    ));
  });
});
