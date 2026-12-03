import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { managementRequest } from "../api.js";
import MentorAssignmentManagement from "./MentorAssignmentManagement.jsx";

vi.mock("../api.js", () => ({ managementRequest: vi.fn() }));
vi.mock("../auth/AuthContext.jsx", () => ({
  useAuth: () => ({ user: { role: "Admin", department: null } }),
}));

const assignedStudent = {
  id: "student-profile-1",
  fullName: "Sam Student",
  studentId: "S-101",
  institutionalEmail: "sam@college.edu",
  departmentId: "department-1",
  departmentInfo: { id: "department-1", name: "Computing" },
  academicYear: 2,
  semester: 3,
  section: "A",
  accountStatus: "active",
  assignedMentor: {
    id: "faculty-1",
    assignmentId: "assignment-1",
    facultyId: "F-101",
    name: "Morgan Mentor",
    email: "morgan@college.edu",
    designation: "Senior Lecturer",
    assignmentDate: "2026-01-02T00:00:00.000Z",
  },
};

const availableMentor = {
  id: "faculty-2",
  fullName: "Jordan Mentor",
  institutionalEmail: "jordan@college.edu",
  departmentId: "department-1",
  facultyId: "F-102",
  designation: "Lecturer",
  assignedMenteeCount: 1,
  maxMenteeCapacity: 10,
  status: "active",
  mentorAvailability: true,
};

const currentMentor = {
  id: "faculty-1",
  fullName: "Morgan Mentor",
  institutionalEmail: "morgan@college.edu",
  departmentId: "department-1",
  facultyId: "F-101",
  designation: "Senior Lecturer",
  assignedMenteeCount: 2,
  maxMenteeCapacity: 10,
  status: "active",
  mentorAvailability: true,
};

function setupApi() {
  managementRequest.mockImplementation((method, path) => {
    if (method === "get" && path === "/students") {
      return Promise.resolve({
        items: [assignedStudent],
        pagination: { page: 1, pages: 1, total: 1 },
        filterOptions: { sections: ["A"] },
      });
    }
    if (method === "get" && path === "/faculty") return Promise.resolve({ items: [currentMentor, availableMentor] });
    if (method === "get" && path === "/departments") {
      return Promise.resolve({ items: [{ id: "department-1", name: "Computing" }] });
    }
    if (method === "get" && path === "/assignments/assignment-1/history") {
      return Promise.resolve({
        data: {
          studentId: "S-101",
          mentorName: "Jordan Mentor",
          facultyCode: "F-102",
          designation: "Lecturer",
          assignmentDate: "2026-02-01T00:00:00.000Z",
          reassignmentHistory: [{
            mentorName: "Morgan Mentor",
            facultyCode: "F-101",
            designation: "Senior Lecturer",
            assignmentDate: "2026-01-02T00:00:00.000Z",
            endedAt: "2026-02-01T00:00:00.000Z",
          }],
        },
      });
    }
    return Promise.resolve({ data: [] });
  });
}

describe("MentorAssignmentManagement", () => {
  afterEach(cleanup);

  beforeEach(() => {
    vi.clearAllMocks();
    setupApi();
  });

  it("shows assigned mentor identity and loads full assignment history", async () => {
    const user = userEvent.setup();
    render(<MentorAssignmentManagement />);

    expect((await screen.findAllByText("Morgan Mentor")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("F-101 · Senior Lecturer").length).toBeGreaterThan(0);
    expect(screen.getAllByText("morgan@college.edu").length).toBeGreaterThan(0);
    expect(screen.getByRole("combobox", { name: "Filter by department" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Filter by year of study" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Filter by section" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Filter by mentor" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "View history" }));
    expect(await screen.findByRole("heading", { name: "Assignment history · S-101" })).toBeInTheDocument();
    expect(screen.getAllByText("Morgan Mentor", { selector: "strong" }).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Jordan Mentor", { selector: "strong" }).length).toBeGreaterThan(0);
  });

  it("submits a confirmed reassignment with the selected effective date", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<MentorAssignmentManagement />);

    await user.click(await screen.findByRole("button", { name: "Reassign" }));
    await user.selectOptions(screen.getByLabelText("New mentor"), "faculty-2");
    fireEvent.change(screen.getByLabelText("Assignment date"), { target: { value: "2026-02-01" } });
    await user.click(screen.getByRole("button", { name: "Confirm reassignment" }));

    await waitFor(() => {
      expect(managementRequest).toHaveBeenCalledWith(
        "post",
        "/assignments/assignment-1/reassign",
        { facultyId: "faculty-2", assignmentDate: "2026-02-01", confirmed: true },
      );
    });
    expect(await screen.findByRole("status")).toHaveTextContent("Sam Student was reassigned successfully.");
  });

  it("creates a mentor assignment for selected active students with the chosen date", async () => {
    const user = userEvent.setup();
    const assignmentDate = new Date().toISOString().slice(0, 10);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const unassignedStudent = {
      ...assignedStudent,
      id: "student-profile-2",
      fullName: "Taylor Student",
      studentId: "S-102",
      assignedMentor: null,
    };
    managementRequest.mockImplementation((method, path) => {
      if (method === "get" && path === "/students") {
        return Promise.resolve({
          items: [unassignedStudent],
          pagination: { page: 1, pages: 1, total: 1 },
          filterOptions: { sections: ["A"] },
        });
      }
      if (method === "get" && path === "/faculty") return Promise.resolve({ items: [currentMentor, availableMentor] });
      if (method === "get" && path === "/departments") {
        return Promise.resolve({ items: [{ id: "department-1", name: "Computing" }] });
      }
      if (method === "post" && path === "/assignments/bulk") return Promise.resolve({ data: [{}] });
      return Promise.resolve({});
    });
    render(<MentorAssignmentManagement />);

    await user.click(await screen.findByRole("checkbox", { name: "Select Taylor Student for mentor assignment" }));
    await user.selectOptions(screen.getByLabelText("Eligible mentor"), "faculty-2");
    fireEvent.change(screen.getByLabelText("Assignment date"), { target: { value: assignmentDate } });
    await user.click(screen.getByRole("button", { name: "Assign selected" }));

    await waitFor(() => {
      expect(managementRequest).toHaveBeenCalledWith("post", "/assignments/bulk", {
        assignments: [{
          studentId: "student-profile-2",
          facultyId: "faculty-2",
          assignmentDate,
        }],
      });
    });
    expect(await screen.findByRole("status")).toHaveTextContent("1 student(s) assigned successfully.");
  });

  it("submits department, year, section, mentor and status filters to the existing student endpoint", async () => {
    const user = userEvent.setup();
    render(<MentorAssignmentManagement />);
    await screen.findAllByText("Morgan Mentor");

    await user.selectOptions(screen.getByLabelText("Filter by year of study"), "2");
    await waitFor(() => {
      expect(managementRequest).toHaveBeenCalledWith("get", "/students", expect.objectContaining({ academicYear: "2" }));
    });
    await user.selectOptions(screen.getByLabelText("Filter by department"), "department-1");
    await user.selectOptions(screen.getByLabelText("Filter by section"), "A");
    await user.selectOptions(screen.getByLabelText("Filter by mentor"), "faculty-1");
    await user.selectOptions(screen.getByLabelText("Filter by account status"), "active");

    await waitFor(() => {
      expect(managementRequest).toHaveBeenCalledWith("get", "/students", expect.objectContaining({
        departmentId: "department-1",
        academicYear: "2",
        section: "A",
        mentorId: "faculty-1",
        status: "active",
      }));
    });
  });
});
