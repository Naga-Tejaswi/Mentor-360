import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { managementRequest } from "../api.js";
import { useAuth } from "../auth/AuthContext.jsx";
import StudentProfilePage from "./StudentProfilePage.jsx";

vi.mock("../api.js", () => ({ managementRequest: vi.fn() }));
vi.mock("../auth/AuthContext.jsx", () => ({ useAuth: vi.fn() }));

const originalStudent = {
  id: "student-profile-1",
  userId: "student-user-1",
  fullName: "Sam Student",
  studentId: "S-101",
  institutionalEmail: "sam@college.edu",
  departmentInfo: { id: "department-1", name: "Computing", code: "CS" },
  academicYear: 2,
  semester: 3,
  section: "A",
  enrollmentStatus: "enrolled",
  accountStatus: "active",
  accountCreatedAt: "2025-09-01T10:00:00.000Z",
  lastLoginAt: null,
  profileInfo: {
    dateOfBirth: "2005-04-03",
    gender: "Female",
    personalEmail: "sam.personal@example.com",
    phoneNumber: "+1 206 555 0142",
    address: "Main Street",
    course: "Computer Science",
    admissionYear: 2024,
    academicBatch: "2024-2028",
  },
  currentMentor: {
    name: "Morgan Mentor",
    email: "morgan@college.edu",
    facultyId: "F-101",
    designation: "Senior Lecturer",
    department: { name: "Computing" },
    assignmentDate: "2025-09-05T00:00:00.000Z",
  },
};

const academicSummary = {
  records: [{
    id: "academic-1",
    subject: { id: "subject-1", name: "Mathematics", code: "MATH101" },
    semester: 3,
    internalMarks: 34,
    maxMarks: 40,
    assignmentsCompleted: 4,
    assignmentsTotal: 5,
    backlog: false,
  }],
  semesterResults: [{
    academicYear: 2,
    semester: 2,
    result: "Pass",
    percentage: 78,
    sgpa: 8.1,
    cgpa: 7.9,
  }],
  backlogCount: 0,
};

function profileResponse(student) {
  return {
    data: {
      student,
      permissions: {
        canEditProfile: true,
        canEditAcademic: false,
        canRecordAttendance: false,
      },
      availableTabs: ["overview", "attendance", "academics", "mentoring", "risk"],
      attendanceSummary: { percentage: 85, attendedSessions: 17, conductedSessions: 20 },
      academicSummary,
      mentoringHistory: [],
      requests: [],
      feedback: [],
      riskAssessment: null,
    },
  };
}

describe("Student 360 profile management", () => {
  let currentStudent;

  beforeEach(() => {
    vi.clearAllMocks();
    currentStudent = { ...originalStudent };
    useAuth.mockReturnValue({ user: { id: "mentor-1", role: "Faculty/Mentor" } });
    managementRequest.mockImplementation((method, path, body) => {
      if (method === "get" && path === "/students/student-profile-1/360") {
        return Promise.resolve(profileResponse(currentStudent));
      }
      if (method === "get" && path === "/subjects") return Promise.resolve({ data: [] });
      if (method === "patch" && path === "/students/student-profile-1") {
        currentStudent = {
          ...currentStudent,
          fullName: body.fullName,
          academicYear: body.academicYear,
          semester: body.semester,
          section: body.section,
          profileInfo: { ...currentStudent.profileInfo, ...body.profileInfo },
        };
        return Promise.resolve({ data: currentStudent });
      }
      return Promise.resolve({});
    });
  });

  afterEach(cleanup);

  function renderProfile() {
    return render(
      <MemoryRouter initialEntries={["/students/student-profile-1"]}>
        <Routes>
          <Route path="/students/:id" element={<StudentProfilePage />} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it("shows personal, institutional, academic, mentor, and account data from the shared record", async () => {
    renderProfile();

    expect(await screen.findByRole("heading", { name: "Sam Student" })).toBeInTheDocument();
    expect(screen.getByText("sam.personal@example.com")).toBeInTheDocument();
    expect(screen.getByText("S-101")).toBeInTheDocument();
    expect(screen.getByText("Mathematics")).toBeInTheDocument();
    expect(screen.getByText("Morgan Mentor")).toBeInTheDocument();
    expect(screen.getByText("F-101")).toBeInTheDocument();
    expect(screen.getByText("Not available")).toBeInTheDocument();
    expect(screen.getByText("34 / 40")).toBeInTheDocument();
    expect(screen.getByText("8.1")).toBeInTheDocument();
  });

  it("saves only authorized profile/cohort fields and refreshes the student record", async () => {
    const user = userEvent.setup();
    renderProfile();
    await screen.findByRole("heading", { name: "Sam Student" });
    await user.click(screen.getByRole("button", { name: /edit permitted fields/i }));
    await user.clear(screen.getByLabelText("Full name"));
    await user.type(screen.getByLabelText("Full name"), "Samuel Student");
    await user.clear(screen.getByLabelText("Mobile number"));
    await user.type(screen.getByLabelText("Mobile number"), "+1 206 555 0100");
    await user.clear(screen.getByLabelText("Year of study"));
    await user.type(screen.getByLabelText("Year of study"), "3");
    await user.click(screen.getByRole("button", { name: /save profile/i }));

    await waitFor(() => expect(managementRequest).toHaveBeenCalledWith(
      "patch",
      "/students/student-profile-1",
      expect.objectContaining({
        fullName: "Samuel Student",
        academicYear: 3,
        semester: 3,
        section: "A",
        profileInfo: expect.objectContaining({
          personalEmail: "sam.personal@example.com",
          phoneNumber: "+1 206 555 0100",
          address: "Main Street",
        }),
      }),
    ));
    await waitFor(() => expect(
      managementRequest.mock.calls.filter(([, path]) => path === "/students/student-profile-1/360"),
    ).toHaveLength(2));
    expect(await screen.findByRole("heading", { name: "Samuel Student" })).toBeInTheDocument();
    expect(screen.getByText("+1 206 555 0100")).toBeInTheDocument();
    expect(screen.getByText("Student profile updated. The student portal will display the saved details.")).toBeInTheDocument();
  }, 15000);
});
